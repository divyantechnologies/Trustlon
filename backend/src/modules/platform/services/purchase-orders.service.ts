import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, PurchaseOrderStatus } from '@prisma/client';
import { PrismaService } from '../../../infrastructure/database/prisma.service';
import { Actor, AuditService } from '../../../common/admin/audit.service';
import { toCsv } from '../../../utils/csv';
import { toPage } from '../../../utils/pagination';
import { CancelPurchaseOrderDto, PurchaseOrderQuery } from '../dto/operations.dto';

const ORG = {
  select: { id: true, name: true, trustlonId: true, orgType: true, partnerType: true },
};

/** B2B purchase orders between brands and partners (Commerce monitor). */
@Injectable()
export class PurchaseOrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(query: PurchaseOrderQuery) {
    const q = query.q?.trim();
    const id = q?.replace(/[\s-]/g, '').toUpperCase();
    const where: Prisma.PurchaseOrderWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      ...(query.organizationId
        ? { OR: [{ brandId: query.organizationId }, { partnerId: query.organizationId }] }
        : {}),
      ...(q
        ? {
            AND: [
              {
                OR: [
                  { poNumber: { contains: q.toUpperCase() } },
                  { brand: { trustlonId: id } },
                  { partner: { trustlonId: id } },
                  { brand: { name: { contains: q, mode: 'insensitive' } } },
                  { partner: { name: { contains: q, mode: 'insensitive' } } },
                ],
              },
            ],
          }
        : {}),
    };
    const csv = query.format === 'csv';
    const [rows, total, byStatus] = await Promise.all([
      this.prisma.purchaseOrder.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: csv ? 0 : (query.page - 1) * query.pageSize,
        take: csv ? 10_000 : query.pageSize,
        include: { brand: ORG, partner: ORG },
      }),
      this.prisma.purchaseOrder.count({ where }),
      this.prisma.purchaseOrder.groupBy({
        by: ['status'],
        _count: { _all: true },
        _sum: { totalPaise: true },
      }),
    ]);
    if (csv)
      return toCsv(
        [
          'PO',
          'Brand',
          'Brand ID',
          'Partner',
          'Partner ID',
          'Status',
          'Units',
          'Total (Rs)',
          'Expected',
          'Placed',
        ],
        rows.map((r) => [
          r.poNumber,
          r.brand.name,
          r.brand.trustlonId,
          r.partner.name,
          r.partner.trustlonId,
          r.status,
          r.units,
          (r.totalPaise / 100).toFixed(2),
          r.expectedOn?.toISOString().slice(0, 10) ?? '',
          r.createdAt.toISOString(),
        ]),
      );
    return {
      ...toPage(rows, total, query.page, query.pageSize),
      totals: Object.fromEntries(
        byStatus.map((s) => [
          s.status,
          { count: s._count._all, totalPaise: s._sum.totalPaise ?? 0 },
        ]),
      ),
    };
  }

  async detail(id: string) {
    const po = await this.prisma.purchaseOrder.findUnique({
      where: { id },
      include: { brand: ORG, partner: ORG, items: { orderBy: { name: 'asc' } } },
    });
    if (!po) throw new NotFoundException('Purchase order not found');
    return po;
  }

  /** Platform cancellation, e.g. for a dispute or a suspended organization. */
  async cancel(id: string, dto: CancelPurchaseOrderDto, actor: Actor) {
    const po = await this.prisma.purchaseOrder.findUnique({ where: { id } });
    if (!po) throw new NotFoundException('Purchase order not found');
    const open: PurchaseOrderStatus[] = [PurchaseOrderStatus.PLACED, PurchaseOrderStatus.ACCEPTED];
    if (!open.includes(po.status))
      throw new ConflictException('Only orders that haven’t been dispatched can be cancelled');
    await this.prisma.$transaction(async (tx) => {
      await tx.purchaseOrder.update({
        where: { id },
        data: {
          status: PurchaseOrderStatus.CANCELLED,
          cancelReason: dto.reason,
          cancelledAt: new Date(),
        },
      });
      await this.audit.log(
        actor,
        {
          action: 'purchase_order.cancel',
          entity: 'purchase_order',
          entityId: id,
          summary: po.poNumber,
          reason: dto.reason,
          before: { status: po.status },
          after: { status: PurchaseOrderStatus.CANCELLED },
        },
        tx,
      );
    });
    return this.detail(id);
  }
}
