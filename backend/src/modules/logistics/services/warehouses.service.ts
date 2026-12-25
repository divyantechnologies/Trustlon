import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import {
  BinKind,
  InboundStatus,
  OrgType,
  PickStatus,
  PurchaseOrderStatus,
  StockLotStatus,
  SubOrderStatus,
} from '@prisma/client';
import { PrismaService } from '../../../infrastructure/database/prisma.service';
import { Actor, AuditService } from '../../../common/admin/audit.service';
import { istDayStart, istToday } from '../../../common/dto/admin-shared.dto';
import { CreateWarehouseDto, GenerateBinsDto } from '../dto/warehouse.dto';
import { warehouseOrThrow } from '../helpers/stock';

const DAY = 86_400_000;

/**
 * Warehouses, bins and the Overview of the Warehouse and Logistics panel (Module 5).
 */
@Injectable()
export class WarehousesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list() {
    const [warehouses, units, bins] = await Promise.all([
      this.prisma.warehouse.findMany({ orderBy: { code: 'asc' } }),
      this.prisma.stockLot.groupBy({ by: ['warehouseId'], _sum: { quantity: true } }),
      this.prisma.bin.groupBy({ by: ['warehouseId'], _count: { _all: true } }),
    ]);
    const orgIds = warehouses.map((w) => w.organizationId).filter((x): x is string => Boolean(x));
    const orgs = await this.prisma.organization.findMany({
      where: { id: { in: orgIds } },
      select: { id: true, name: true, trustlonId: true },
    });
    return warehouses.map((w) => ({
      ...w,
      brand: orgs.find((o) => o.id === w.organizationId) ?? null,
      units: units.find((u) => u.warehouseId === w.id)?._sum.quantity ?? 0,
      bins: bins.find((b) => b.warehouseId === w.id)?._count._all ?? 0,
    }));
  }

  /** Brands a warehouse can belong to. */
  brands() {
    return this.prisma.organization.findMany({
      where: { orgType: OrgType.BRAND },
      select: { id: true, name: true, trustlonId: true },
      orderBy: { name: 'asc' },
      take: 500,
    });
  }

  async create(dto: CreateWarehouseDto, actor: Actor) {
    if (await this.prisma.warehouse.findUnique({ where: { code: dto.code } }))
      throw new ConflictException({ message: 'A warehouse with this code exists', field: 'code' });
    const w = await this.prisma.warehouse.create({
      data: {
        code: dto.code,
        name: dto.name,
        organizationId: dto.organizationId ?? null,
        address: dto.address || null,
        city: dto.city || null,
        pincode: dto.pincode ?? null,
        // Every warehouse starts with a receiving dock and a quarantine cage.
        bins: {
          create: [
            { code: 'RCV-01', zone: 'RCV', kind: BinKind.RECEIVING },
            { code: 'QRN-01', zone: 'QRN', kind: BinKind.QUARANTINE },
            { code: 'DSP-01', zone: 'DSP', kind: BinKind.DISPATCH },
          ],
        },
      },
    });
    await this.audit.log(actor, {
      action: 'warehouse.create',
      entity: 'warehouse',
      entityId: w.id,
      summary: `${w.code} ${w.name}`,
    });
    return w;
  }

  bins(warehouseId: string) {
    return this.prisma.bin.findMany({
      where: { warehouseId },
      orderBy: [{ zone: 'asc' }, { code: 'asc' }],
      select: { id: true, code: true, zone: true, kind: true, capacity: true },
    });
  }

  async generateBins(warehouseId: string, dto: GenerateBinsDto, actor: Actor) {
    await warehouseOrThrow(this.prisma, warehouseId);
    const codes: string[] = [];
    for (let r = 1; r <= dto.racks; r++)
      for (let l = 1; l <= dto.levels; l++) codes.push(`${dto.zone}-${String(r).padStart(2, '0')}-${l}`);
    if (codes.length > 500) throw new BadRequestException('Make up to 500 bins at a time');
    const { count } = await this.prisma.bin.createMany({
      data: codes.map((code) => ({
        warehouseId,
        code,
        zone: dto.zone,
        kind: dto.kind,
        capacity: dto.capacity ?? null,
      })),
      skipDuplicates: true,
    });
    await this.audit.log(actor, {
      action: 'warehouse.bins',
      entity: 'warehouse',
      entityId: warehouseId,
      summary: `${count} bins added in zone ${dto.zone}`,
    });
    return { added: count, skipped: codes.length - count };
  }

  /* Overview */

  async overview(warehouseId?: string) {
    const scope = warehouseId ? { warehouseId } : {};
    const today = istToday();
    const todayStart = istDayStart(today);
    const since = new Date(Date.now() - 30 * DAY);
    const warehouses = await this.prisma.warehouse.findMany({
      where: warehouseId ? { id: warehouseId } : { active: true },
      select: { id: true, organizationId: true },
    });
    const orgIds = warehouses.map((w) => w.organizationId).filter((x): x is string => Boolean(x));
    const vendorIds = (
      await this.prisma.organization.findMany({
        where: { id: { in: orgIds }, vendorId: { not: null } },
        select: { vendorId: true },
      })
    ).map((o) => o.vendorId!);
    const [
      openPicks,
      waitingOrders,
      waitingPos,
      packed,
      dispatchedToday,
      dispatched30,
      backlog,
      expectedToday,
      units,
      holds,
      expiring,
      adjustments,
      counts,
    ] = await Promise.all([
      this.prisma.pickList.count({ where: { ...scope, status: { in: [PickStatus.OPEN, PickStatus.PICKING] } } }),
      vendorIds.length
        ? this.prisma.subOrder.count({
            where: { vendorId: { in: vendorIds }, status: SubOrderStatus.CONFIRMED },
          })
        : 0,
      orgIds.length
        ? this.prisma.purchaseOrder.count({
            where: { brandId: { in: orgIds }, status: PurchaseOrderStatus.ACCEPTED },
          })
        : 0,
      this.prisma.pickList.count({ where: { ...scope, status: { in: [PickStatus.PICKED, PickStatus.PACKED] } } }),
      this.prisma.pickList.count({ where: { ...scope, dispatchedAt: { gte: todayStart } } }),
      this.prisma.pickList.findMany({
        where: { ...scope, dispatchedAt: { gte: since } },
        select: { createdAt: true, dispatchedAt: true },
      }),
      this.prisma.inboundReceipt.count({
        where: {
          ...scope,
          OR: [
            { status: InboundStatus.EXPECTED, expectedOn: { lt: new Date(`${today}T00:00:00.000Z`) } },
            { status: InboundStatus.RECEIVING },
            { status: InboundStatus.RECEIVED },
          ],
        },
      }),
      this.prisma.inboundReceipt.count({
        where: { ...scope, status: InboundStatus.EXPECTED, expectedOn: new Date(`${today}T00:00:00.000Z`) },
      }),
      this.prisma.stockLot.aggregate({ where: { ...scope, quantity: { gt: 0 } }, _sum: { quantity: true } }),
      this.prisma.stockLot.count({
        where: { ...scope, quantity: { gt: 0 }, status: { not: StockLotStatus.AVAILABLE } },
      }),
      this.prisma.stockLot.count({
        where: {
          ...scope,
          quantity: { gt: 0 },
          expiryOn: { lte: new Date(Date.now() + 30 * DAY) },
        },
      }),
      this.prisma.stockAdjustment.count({ where: { ...scope, status: 'PENDING_APPROVAL' } }),
      this.prisma.cycleCount.findMany({
        where: { ...scope, createdAt: { gte: since } },
        select: { variance: true, lines: true },
      }),
    ]);
    // Dispatched within 24 hours of the pick list being made.
    const onTime = dispatched30.filter(
      (p) => p.dispatchedAt && p.dispatchedAt.getTime() - p.createdAt.getTime() <= DAY,
    ).length;
    const counted = counts.reduce(
      (t, c) =>
        t + (Array.isArray(c.lines) ? (c.lines as Array<{ expected?: number }>).reduce((s, l) => s + (l.expected ?? 0), 0) : 0),
      0,
    );
    const variance = counts.reduce((t, c) => t + Math.abs(c.variance), 0);
    return {
      ordersToPick: openPicks + waitingOrders + waitingPos,
      pickListsOpen: openPicks,
      sourcesWaiting: waitingOrders + waitingPos,
      packedWaitingDispatch: packed,
      dispatchedToday,
      dispatchSlaPercent: dispatched30.length ? Math.round((onTime / dispatched30.length) * 100) : null,
      receivingBacklog: backlog,
      expectedToday,
      unitsInStock: units._sum.quantity ?? 0,
      lotsOnHold: holds,
      lotsExpiringIn30Days: expiring,
      adjustmentsWaiting: adjustments,
      cycleCountVariancePercent: counted ? Math.round((variance / counted) * 1000) / 10 : null,
      cycleCounts30Days: counts.length,
    };
  }
}
