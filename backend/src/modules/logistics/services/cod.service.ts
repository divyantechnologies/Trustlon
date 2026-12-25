import { BadRequestException, Injectable } from '@nestjs/common';
import { CodStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../../../infrastructure/database/prisma.service';
import { Actor, AuditService } from '../../../common/admin/audit.service';
import { CodQuery, RemitDto } from '../dto/fulfilment.dto';

const DAY = 86_400_000;

/**
 * Cash on delivery (SRS Module 5): every COD shipment from booking until the cash reaches
 * Trustlon's bank. Prepaid (paid online) shipments carry no cash. Delivered COD is "collected";
 * finance marks it "remitted" with the courier's remittance or bank UTR.
 */
@Injectable()
export class CodService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(query: CodQuery) {
    const scope: Prisma.ShipmentWhereInput = {
      paymentMode: 'COD',
      direction: 'FORWARD',
      ...(query.warehouseId ? { warehouseId: query.warehouseId } : {}),
      ...(query.courierId ? { courierId: query.courierId } : {}),
    };
    const status = query.status ?? CodStatus.COLLECTED;
    const q = query.q?.trim();
    const where: Prisma.ShipmentWhereInput = {
      ...scope,
      codStatus: status,
      ...(q
        ? {
            OR: [
              { awb: { contains: q.toUpperCase() } },
              { sourceNumber: { contains: q.toUpperCase() } },
              { codRemittanceRef: { contains: q } },
            ],
          }
        : {}),
    };
    const [rows, total, groups, prepaid, carriers] = await Promise.all([
      this.prisma.shipment.findMany({
        where,
        orderBy: [{ codCollectedAt: 'asc' }, { createdAt: 'asc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        select: {
          id: true,
          shipmentNumber: true,
          awb: true,
          sourceType: true,
          sourceNumber: true,
          shipTo: true,
          status: true,
          mode: true,
          codPaise: true,
          codStatus: true,
          codCollectedAt: true,
          codRemittedAt: true,
          codRemittanceRef: true,
          deliveredAt: true,
          courier: { select: { id: true, name: true } },
          rider: { select: { name: true } },
        },
      }),
      this.prisma.shipment.count({ where }),
      this.prisma.shipment.groupBy({
        by: ['codStatus', 'courierId'],
        where: scope,
        _sum: { codPaise: true },
        _count: { _all: true },
        _min: { codCollectedAt: true },
      }),
      this.prisma.shipment.aggregate({
        where: { ...scope, paymentMode: 'PREPAID', createdAt: { gte: new Date(Date.now() - 30 * DAY) } },
        _count: { _all: true },
        _sum: { valuePaise: true },
      }),
      this.prisma.courierPartner.findMany({ select: { id: true, name: true } }),
    ]);
    const sum = (s: CodStatus) =>
      groups.filter((g) => g.codStatus === s).reduce(
        (t, g) => ({ count: t.count + g._count._all, paise: t.paise + (g._sum.codPaise ?? 0) }),
        { count: 0, paise: 0 },
      );
    const byCarrier = carriers
      .map((c) => {
        const mine = groups.filter((g) => g.courierId === c.id);
        const collected = mine.find((g) => g.codStatus === CodStatus.COLLECTED);
        const pending = mine.find((g) => g.codStatus === CodStatus.PENDING);
        const oldest = collected?._min.codCollectedAt ?? null;
        return {
          courierId: c.id,
          name: c.name,
          toCollectCount: pending?._count._all ?? 0,
          toCollectPaise: pending?._sum.codPaise ?? 0,
          withCarrierCount: collected?._count._all ?? 0,
          withCarrierPaise: collected?._sum.codPaise ?? 0,
          oldestDays: oldest ? Math.floor((Date.now() - oldest.getTime()) / DAY) : null,
        };
      })
      .filter((c) => c.toCollectCount || c.withCarrierCount);
    const now = Date.now();
    return {
      items: rows.map((r) => ({
        ...r,
        carrier: r.mode === 'HYPERLOCAL' ? `Rider ${r.rider?.name ?? ''}`.trim() : (r.courier?.name ?? '—'),
        ageDays: r.codCollectedAt ? Math.floor((now - r.codCollectedAt.getTime()) / DAY) : null,
      })),
      total,
      page: query.page,
      pageSize: query.pageSize,
      totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
      summary: {
        toCollect: sum(CodStatus.PENDING),
        withCarrier: sum(CodStatus.COLLECTED),
        remitted: sum(CodStatus.REMITTED),
        prepaid30: { count: prepaid._count._all, paise: prepaid._sum.valuePaise ?? 0 },
      },
      byCarrier,
    };
  }

  /** The courier paid the cash to Trustlon (or a rider deposited it): mark it remitted. */
  async remit(dto: RemitDto, actor: Actor) {
    const rows = await this.prisma.shipment.findMany({
      where: { id: { in: dto.shipmentIds } },
      select: { id: true, codStatus: true, codPaise: true, shipmentNumber: true },
    });
    const bad = rows.filter((r) => r.codStatus !== CodStatus.COLLECTED);
    if (rows.length !== dto.shipmentIds.length || bad.length)
      throw new BadRequestException(
        bad.length ? `${bad[0].shipmentNumber} has no collected cash waiting` : 'A shipment was not found',
      );
    const now = new Date();
    await this.prisma.shipment.updateMany({
      where: { id: { in: dto.shipmentIds }, codStatus: CodStatus.COLLECTED },
      data: { codStatus: CodStatus.REMITTED, codRemittedAt: now, codRemittanceRef: dto.reference },
    });
    const total = rows.reduce((t, r) => t + r.codPaise, 0);
    await this.audit.log(actor, {
      action: 'cod.remit',
      entity: 'shipment',
      entityId: dto.shipmentIds[0],
      summary: `${rows.length} COD shipments, ₹${(total / 100).toLocaleString('en-IN')}, ref ${dto.reference}`,
    });
    return { remitted: rows.length, totalPaise: total };
  }
}
