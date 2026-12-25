import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  BinKind,
  CourierKind,
  ReturnStatus,
  ShipmentDirection,
  ShipmentMode,
  ShipmentStatus,
  StockLotStatus,
} from '@prisma/client';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { PrismaService } from '../../../infrastructure/database/prisma.service';
import { Actor, AuditService } from '../../../common/admin/audit.service';
import { RETURN_REASON_LABELS } from '../../orders/helpers/return-rules';
import { ReturnsService } from '../../orders/services/returns.service';
import { InspectDto, ReturnsQuery, ReversePickupDto } from '../dto/shipping.dto';
import { HYPERLOCAL_CODE, ShipmentsService } from './shipments.service';
import { docNumber, shortCode, staffName, warehouseOrThrow } from '../helpers/stock';
import { STOCK_CHANGED } from '../helpers/stock-math';

const S = ShipmentStatus;
type Stage = 'pickup' | 'in_transit' | 'inspect' | 'done';

/**
 * Returns (SRS Module 5): reverse pickups for approved customer returns, by courier or rider, then
 * inspection at the warehouse: each unit is restocked, held for refurbishing or scrapped, and the
 * stock ledger shows it. The return then shows as received, so Support and Finance can refund it.
 */
@Injectable()
export class ReturnsOpsService {
  private readonly logger = new Logger(ReturnsOpsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly shipments: ShipmentsService,
    private readonly returns: ReturnsService,
    private readonly events: EventEmitter2,
  ) {}

  /** The brand vendor accounts whose returns come to these warehouses. */
  private async vendorScope(warehouseId?: string) {
    const warehouses = await this.prisma.warehouse.findMany({
      where: warehouseId ? { id: warehouseId } : { active: true },
      select: { organizationId: true },
    });
    const orgs = await this.prisma.organization.findMany({
      where: {
        id: { in: warehouses.map((w) => w.organizationId).filter((x): x is string => Boolean(x)) },
        vendorId: { not: null },
      },
      select: { vendorId: true },
    });
    return orgs.map((o) => o.vendorId!);
  }

  private stageOf(
    status: ReturnStatus,
    shipment: { status: ShipmentStatus } | null,
    inspected: boolean,
  ): Stage | null {
    if (inspected) return 'done';
    if (status === ReturnStatus.APPROVED) return shipment ? 'in_transit' : 'pickup';
    if (status === ReturnStatus.PICKED_UP)
      return !shipment || shipment.status === S.DELIVERED ? 'inspect' : 'in_transit';
    return null;
  }

  async list(query: ReturnsQuery) {
    const vendorIds = await this.vendorScope(query.warehouseId);
    if (!vendorIds.length)
      return {
        items: [],
        total: 0,
        page: 1,
        pageSize: query.pageSize,
        totalPages: 1,
        totals: { pickup: 0, in_transit: 0, inspect: 0, done: 0 },
      };
    const q = query.q?.trim();
    const rows = await this.prisma.returnRequest.findMany({
      where: {
        subOrder: { vendorId: { in: vendorIds } },
        status: { in: [ReturnStatus.APPROVED, ReturnStatus.PICKED_UP, ReturnStatus.RECEIVED, ReturnStatus.REFUNDED] },
        ...(q ? { OR: [{ returnNumber: { contains: q.toUpperCase() } }, { subOrder: { subOrderNumber: { contains: q.toUpperCase() } } }] } : {}),
      },
      orderBy: { requestedAt: 'asc' },
      take: 500,
      include: {
        user: { select: { fullName: true } },
        subOrder: { select: { subOrderNumber: true } },
        items: { select: { quantity: true } },
      },
    });
    const ids = rows.map((r) => r.id);
    const [ships, inspections] = await Promise.all([
      this.prisma.shipment.findMany({
        where: { returnId: { in: ids }, status: { not: S.CANCELLED } },
        orderBy: { createdAt: 'desc' },
        include: { courier: { select: { name: true } }, rider: { select: { name: true } } },
      }),
      this.prisma.returnInspection.findMany({
        where: { returnId: { in: ids } },
        select: { returnId: true, restocked: true, refurbish: true, scrapped: true, createdAt: true },
      }),
    ]);
    const all = rows
      .map((r) => {
        const s = ships.find((x) => x.returnId === r.id) ?? null;
        const insp = inspections.find((x) => x.returnId === r.id) ?? null;
        const a = (r.pickupAddress ?? {}) as Record<string, string | undefined>;
        return {
          id: r.id,
          returnNumber: r.returnNumber,
          status: r.status,
          stage: this.stageOf(r.status, s, Boolean(insp)),
          reason: RETURN_REASON_LABELS[r.reason] ?? r.reason,
          requestedAt: r.requestedAt,
          pickupScheduledFor: r.pickupScheduledFor,
          customer: r.user.fullName,
          place: [a.city, a.pincode].filter(Boolean).join(' '),
          subOrderNumber: r.subOrder.subOrderNumber,
          units: r.items.reduce((t, i) => t + i.quantity, 0),
          refundAmountPaise: r.refundAmountPaise,
          shipment: s
            ? {
                id: s.id,
                shipmentNumber: s.shipmentNumber,
                status: s.status,
                mode: s.mode,
                awb: s.awb,
                carrier: s.rider?.name ?? s.courier?.name ?? null,
              }
            : null,
          inspection: insp,
        };
      })
      .filter((r) => r.stage);
    const totals = { pickup: 0, in_transit: 0, inspect: 0, done: 0 };
    for (const r of all) totals[r.stage as Stage]++;
    const stage = query.stage ?? 'pickup';
    const mine = all.filter((r) => r.stage === stage);
    const start = (query.page - 1) * query.pageSize;
    return {
      items: mine.slice(start, start + query.pageSize),
      total: mine.length,
      page: query.page,
      pageSize: query.pageSize,
      totalPages: Math.max(1, Math.ceil(mine.length / query.pageSize)),
      totals,
    };
  }

  async detail(id: string) {
    const r = await this.prisma.returnRequest.findUnique({
      where: { id },
      include: {
        user: { select: { fullName: true } },
        subOrder: { select: { id: true, subOrderNumber: true, vendorId: true } },
        items: {
          include: { orderItem: { select: { id: true, productId: true, productName: true, imageUrl: true } } },
        },
        events: { orderBy: { occurredAt: 'asc' } },
        _count: { select: { photos: true } },
      },
    });
    if (!r) throw new NotFoundException('Return not found');
    const [shipments, inspection, org] = await Promise.all([
      this.prisma.shipment.findMany({
        where: { returnId: id },
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          shipmentNumber: true,
          status: true,
          mode: true,
          awb: true,
          courier: { select: { name: true } },
          rider: { select: { name: true } },
          createdAt: true,
        },
      }),
      this.prisma.returnInspection.findUnique({ where: { returnId: id } }),
      this.prisma.organization.findFirst({ where: { vendorId: r.subOrder.vendorId }, select: { id: true } }),
    ]);
    const warehouses = org
      ? await this.prisma.warehouse.findMany({
          where: { organizationId: org.id, active: true },
          select: { id: true, code: true, name: true },
        })
      : [];
    const active = shipments.find((s) => s.status !== S.CANCELLED) ?? null;
    const { _count, ...rest } = r;
    return {
      ...rest,
      reasonLabel: RETURN_REASON_LABELS[r.reason] ?? r.reason,
      photos: _count.photos,
      shipments,
      stage: this.stageOf(r.status, active, Boolean(inspection)),
      inspection,
      warehouses,
    };
  }

  /** Books the reverse pickup: a courier with its AWB, or a Trustlon rider. */
  async schedulePickup(id: string, dto: ReversePickupDto, actor: Actor) {
    const r = await this.prisma.returnRequest.findUnique({
      where: { id },
      include: { subOrder: { select: { vendorId: true } }, items: { select: { quantity: true, unitPricePaise: true } } },
    });
    if (!r) throw new NotFoundException('Return not found');
    if (r.status !== ReturnStatus.APPROVED) throw new ConflictException('Only an approved return can be picked up');
    if (await this.prisma.shipment.findFirst({ where: { returnId: id, status: { not: S.CANCELLED } } }))
      throw new ConflictException('A pickup is already booked');
    const w = await warehouseOrThrow(this.prisma, dto.warehouseId);
    const org = w.organizationId
      ? await this.prisma.organization.findUnique({ where: { id: w.organizationId }, select: { vendorId: true } })
      : null;
    if (org?.vendorId !== r.subOrder.vendorId)
      throw new BadRequestException("Send the return to the brand's own warehouse");
    const courier =
      dto.mode === 'HYPERLOCAL'
        ? await this.prisma.courierPartner.findUnique({ where: { code: HYPERLOCAL_CODE } })
        : await this.prisma.courierPartner.findUnique({ where: { id: dto.courierId! } });
    if (!courier?.active) throw new BadRequestException('Choose an active courier');
    if (dto.mode === 'COURIER' && courier.kind !== CourierKind.COURIER)
      throw new BadRequestException('Choose a courier company');
    const rider =
      dto.mode === 'HYPERLOCAL' ? await this.prisma.rider.findUnique({ where: { id: dto.riderId! } }) : null;
    if (dto.mode === 'HYPERLOCAL' && !rider?.active) throw new BadRequestException('Choose an active rider');
    if (dto.mode === 'COURIER' && (await this.prisma.shipment.findFirst({ where: { courierId: courier.id, awb: dto.awb } })))
      throw new ConflictException({ message: 'This AWB is already used', field: 'awb' });

    const a = (r.pickupAddress ?? {}) as Record<string, string | undefined>;
    const number = docNumber('SH');
    const units = r.items.reduce((t, i) => t + i.quantity, 0);
    const name = await staffName(this.prisma, actor);
    const status = dto.mode === 'HYPERLOCAL' ? S.ASSIGNED : S.BOOKED;
    const tat = dto.mode === 'HYPERLOCAL' ? 1 : await this.shipments.tatDays(this.prisma, courier.id, a.pincode ?? null);
    const shipment = await this.prisma.$transaction(async (tx) => {
      const s = await tx.shipment.create({
        data: {
          shipmentNumber: number,
          direction: ShipmentDirection.REVERSE,
          mode: dto.mode === 'HYPERLOCAL' ? ShipmentMode.HYPERLOCAL : ShipmentMode.COURIER,
          status,
          warehouseId: w.id,
          courierId: courier.id,
          awb: dto.mode === 'HYPERLOCAL' ? number : dto.awb!,
          returnId: id,
          sourceType: 'RETURN',
          sourceId: id,
          sourceNumber: r.returnNumber,
          shipTo: [a.name, a.line1, a.city, a.pincode].filter(Boolean).join(', ').slice(0, 200) || null,
          toPincode: a.pincode && /^\d{6}$/.test(a.pincode) ? a.pincode : null,
          toCity: a.city?.slice(0, 80) ?? null,
          contactPhone: a.mobile?.slice(0, 20) ?? null,
          packages: 1,
          weightGrams: Math.max(500, units * 500),
          valuePaise: r.items.reduce((t, i) => t + i.quantity * i.unitPricePaise, 0),
          riderId: rider?.id ?? null,
          expectedBy: new Date(Date.now() + Math.max(tat, 1) * 86_400_000),
          lastEventAt: new Date(),
        },
      });
      await tx.shipmentTracking.create({
        data: {
          shipmentId: s.id,
          status,
          note: rider ? `Reverse pickup assigned to ${rider.name}` : `Reverse pickup booked with ${courier.name}, AWB ${dto.awb}`,
          source: 'STAFF',
          actorName: name,
          occurredAt: new Date(),
        },
      });
      await this.audit.log(
        actor,
        { action: 'return.pickup', entity: 'return', entityId: id, summary: `${r.returnNumber}: pickup ${number}` },
        tx,
      );
      return s;
    });
    return { shipmentId: shipment.id, detail: await this.detail(id) };
  }

  /** What came back and where each unit went; the return then shows as received. */
  async inspect(id: string, dto: InspectDto, actor: Actor) {
    const r = await this.prisma.returnRequest.findUnique({
      where: { id },
      include: {
        subOrder: { select: { vendorId: true } },
        items: { include: { orderItem: { select: { id: true, productId: true, productName: true } } } },
      },
    });
    if (!r) throw new NotFoundException('Return not found');
    if (r.status !== ReturnStatus.PICKED_UP && r.status !== ReturnStatus.APPROVED)
      throw new ConflictException('This return is not waiting for inspection');
    if (await this.prisma.returnInspection.findUnique({ where: { returnId: id } }))
      throw new ConflictException('Already inspected');
    const w = await warehouseOrThrow(this.prisma, dto.warehouseId);
    const org = w.organizationId
      ? await this.prisma.organization.findUnique({ where: { id: w.organizationId }, select: { vendorId: true } })
      : null;
    if (org?.vendorId !== r.subOrder.vendorId) throw new BadRequestException("Inspect at the brand's own warehouse");

    // Every returned unit must be accounted for, once.
    for (const item of r.items) {
      const counted = dto.lines.filter((l) => l.orderItemId === item.orderItemId).reduce((t, l) => t + l.quantity, 0);
      if (counted !== item.quantity)
        throw new BadRequestException(`${item.orderItem.productName}: say what happened to all ${item.quantity} units`);
    }
    if (dto.lines.some((l) => !r.items.some((i) => i.orderItemId === l.orderItemId)))
      throw new BadRequestException('A line is not part of this return');
    const binIds = [...new Set(dto.lines.map((l) => l.binId).filter((x): x is string => Boolean(x)))];
    const bins = await this.prisma.bin.findMany({ where: { id: { in: binIds }, warehouseId: w.id } });
    for (const l of dto.lines) {
      if (l.outcome === 'SCRAP') continue;
      const bin = bins.find((b) => b.id === l.binId);
      if (!bin) throw new BadRequestException('Choose a bin in this warehouse');
      if (l.outcome === 'REFURBISH' && bin.kind !== BinKind.QUARANTINE)
        throw new BadRequestException('Units for refurbishing go to a quarantine bin');
      if (l.outcome === 'RESTOCK' && bin.kind !== BinKind.STORAGE && bin.kind !== BinKind.PICK)
        throw new BadRequestException('Restocked units go to a storage or pick bin');
    }

    // A reverse shipment still on its way is closed as received here.
    const active = await this.prisma.shipment.findFirst({
      where: { returnId: id, status: { notIn: [S.CANCELLED, S.DELIVERED] } },
    });
    const name = await staffName(this.prisma, actor);
    if (active)
      await this.shipments.advance(active.id, S.DELIVERED, {
        source: 'STAFF',
        note: `Received at ${w.code}`,
        actorName: name,
      });
    if (r.status === ReturnStatus.APPROVED)
      await this.returns.transition(id, ReturnStatus.PICKED_UP, { note: 'Received at the warehouse' });

    const counts = { RESTOCK: 0, REFURBISH: 0, SCRAP: 0 };
    const lines: Array<Record<string, unknown>> = [];
    await this.prisma.$transaction(async (tx) => {
      for (const l of dto.lines) {
        const item = r.items.find((i) => i.orderItemId === l.orderItemId)!.orderItem;
        counts[l.outcome] += l.quantity;
        let lotId: string | null = null;
        const bin = bins.find((b) => b.id === l.binId);
        if (l.outcome !== 'SCRAP' && bin) {
          const lot = await tx.stockLot.create({
            data: {
              lotCode: shortCode('LOT'),
              warehouseId: w.id,
              binId: bin.id,
              productId: item.productId,
              productName: item.productName.slice(0, 200),
              quantity: l.quantity,
              status: l.outcome === 'RESTOCK' ? StockLotStatus.AVAILABLE : StockLotStatus.QUALITY_HOLD,
              holdReason: l.outcome === 'REFURBISH' ? `Returned for refurbishing (${r.returnNumber})` : null,
            },
          });
          lotId = lot.id;
        }
        await tx.stockMovement.create({
          data: {
            warehouseId: w.id,
            lotId,
            kind: l.outcome === 'SCRAP' ? 'SCRAP' : 'RETURN',
            quantity: l.outcome === 'SCRAP' ? 0 : l.quantity,
            toBin: bin?.code ?? null,
            reference: r.returnNumber,
            note: `${l.quantity} × ${item.productName}: ${l.outcome.toLowerCase()}${l.note ? ` (${l.note})` : ''}`.slice(0, 300),
            actorId: actor.id,
            actorName: name,
          },
        });
        lines.push({
          orderItemId: l.orderItemId,
          productName: item.productName,
          quantity: l.quantity,
          outcome: l.outcome,
          binCode: bin?.code ?? null,
          lotId,
          note: l.note ?? null,
        });
      }
      await tx.returnInspection.create({
        data: {
          returnId: id,
          warehouseId: w.id,
          lines: lines as object[],
          restocked: counts.RESTOCK,
          refurbish: counts.REFURBISH,
          scrapped: counts.SCRAP,
          note: dto.note ?? null,
          inspectedBy: name,
        },
      });
      await this.audit.log(
        actor,
        {
          action: 'return.inspect',
          entity: 'return',
          entityId: id,
          summary: `${r.returnNumber}: ${counts.RESTOCK} restocked, ${counts.REFURBISH} refurbish, ${counts.SCRAP} scrapped`,
          reason: dto.note ?? null,
        },
        tx,
      );
    });
    await this.returns
      .transition(id, ReturnStatus.RECEIVED, {
        note: `Inspected at ${w.code}: ${counts.RESTOCK} restocked, ${counts.REFURBISH} for refurbishing, ${counts.SCRAP} scrapped`,
      })
      .catch((err) => this.logger.warn(`Return ${id} not moved to received: ${err}`));
    this.events.emit(STOCK_CHANGED, {
      productIds: r.items.map((i) => i.orderItem.productId).filter((x): x is string => Boolean(x)),
    });
    return this.detail(id);
  }
}
