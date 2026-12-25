import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { BinKind, InboundStatus, Prisma, QcStatus, StockLotStatus } from '@prisma/client';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { PrismaService } from '../../../infrastructure/database/prisma.service';
import { Actor, AuditService } from '../../../common/admin/audit.service';
import { toPage } from '../../../utils/pagination';
import { istToday } from '../../../common/dto/admin-shared.dto';
import { CreateInboundDto, InboundQuery, PutawayDto, ReceiveDto } from '../dto/warehouse.dto';
import { docNumber, movement, shortCode, staffName, warehouseOrThrow } from '../helpers/stock';
import { STOCK_CHANGED } from '../helpers/stock-math';

const asDate = (d?: string) => (d ? new Date(`${d}T00:00:00.000Z`) : null);

/**
 * Inbound (panel design section 6): expected receipts from a factory or supplier, the goods
 * receipt (GRN) with quality check, quality hold and putaway to storage bins.
 */
@Injectable()
export class InboundService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly events: EventEmitter2,
  ) {}

  private changed(productIds: Array<string | null>) {
    this.events.emit(STOCK_CHANGED, { productIds: productIds.filter((x): x is string => Boolean(x)) });
  }

  async list(query: InboundQuery) {
    const q = query.q?.trim();
    const where: Prisma.InboundReceiptWhereInput = {
      ...(query.warehouseId ? { warehouseId: query.warehouseId } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(q
        ? {
            OR: [
              { receiptNumber: { contains: q.toUpperCase() } },
              { supplierName: { contains: q, mode: 'insensitive' } },
              { reference: { contains: q, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [rows, total, byStatus] = await Promise.all([
      this.prisma.inboundReceipt.findMany({
        where,
        orderBy: [{ expectedOn: 'asc' }, { createdAt: 'desc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        include: {
          warehouse: { select: { code: true } },
          lines: { select: { expectedQty: true, receivedQty: true, damagedQty: true } },
        },
      }),
      this.prisma.inboundReceipt.count({ where }),
      this.prisma.inboundReceipt.groupBy({
        by: ['status'],
        where: query.warehouseId ? { warehouseId: query.warehouseId } : {},
        _count: { _all: true },
      }),
    ]);
    const today = istToday();
    return {
      ...toPage(
        rows.map(({ lines, warehouse, ...r }) => ({
          ...r,
          warehouseCode: warehouse.code,
          lines: lines.length,
          expectedUnits: lines.reduce((t, l) => t + l.expectedQty, 0),
          receivedUnits: lines.reduce((t, l) => t + l.receivedQty, 0),
          damagedUnits: lines.reduce((t, l) => t + l.damagedQty, 0),
          late: r.status === InboundStatus.EXPECTED && r.expectedOn.toISOString().slice(0, 10) < today,
        })),
        total,
        query.page,
        query.pageSize,
      ),
      totals: Object.fromEntries(byStatus.map((s) => [s.status, s._count._all])),
    };
  }

  async detail(id: string) {
    const r = await this.prisma.inboundReceipt.findUnique({
      where: { id },
      include: { warehouse: { select: { id: true, code: true, name: true } }, lines: { orderBy: { productName: 'asc' } } },
    });
    if (!r) throw new NotFoundException('Receipt not found');
    const lotIds = r.lines.map((l) => l.lotId).filter((x): x is string => Boolean(x));
    const lots = await this.prisma.stockLot.findMany({
      where: { id: { in: lotIds } },
      select: { id: true, lotCode: true, quantity: true, status: true, bin: { select: { id: true, code: true, kind: true } } },
    });
    return {
      ...r,
      lines: r.lines.map((l) => ({ ...l, lot: lots.find((x) => x.id === l.lotId) ?? null })),
    };
  }

  /** Products to pick from when a line is typed in. */
  products(q: string) {
    const term = q.trim();
    if (term.length < 2) return [];
    return this.prisma.product.findMany({
      where: { name: { contains: term, mode: 'insensitive' } },
      select: { id: true, name: true },
      take: 20,
      orderBy: { name: 'asc' },
    });
  }

  async create(dto: CreateInboundDto, actor: Actor) {
    await warehouseOrThrow(this.prisma, dto.warehouseId);
    const r = await this.prisma.inboundReceipt.create({
      data: {
        receiptNumber: docNumber('GRN'),
        warehouseId: dto.warehouseId,
        source: dto.source,
        supplierName: dto.supplierName,
        reference: dto.reference ?? null,
        expectedOn: asDate(dto.expectedOn)!,
        note: dto.note || null,
        createdByName: await staffName(this.prisma, actor),
        lines: {
          create: dto.lines.map((l) => ({
            productId: l.productId ?? null,
            productName: l.productName,
            batch: l.batch ?? null,
            expiryOn: asDate(l.expiryOn),
            expectedQty: l.expectedQty,
          })),
        },
      },
    });
    await this.audit.log(actor, {
      action: 'inbound.create',
      entity: 'inbound_receipt',
      entityId: r.id,
      summary: `${r.receiptNumber} from ${r.supplierName}`,
    });
    return this.detail(r.id);
  }

  /** Goods receipt: counts, damage and the quality check; good units become lots in the receiving bin. */
  async receive(id: string, dto: ReceiveDto, actor: Actor) {
    const r = await this.prisma.inboundReceipt.findUnique({ where: { id }, include: { lines: true } });
    if (!r) throw new NotFoundException('Receipt not found');
    if (r.status !== InboundStatus.EXPECTED && r.status !== InboundStatus.RECEIVING)
      throw new ConflictException('This receipt was already received');
    const bin = dto.binId
      ? await this.prisma.bin.findFirst({ where: { id: dto.binId, warehouseId: r.warehouseId } })
      : await this.prisma.bin.findFirst({
          where: { warehouseId: r.warehouseId, kind: BinKind.RECEIVING },
          orderBy: { code: 'asc' },
        });
    if (!bin) throw new BadRequestException('Add a receiving bin to this warehouse first');
    const name = await staffName(this.prisma, actor);
    for (const l of dto.lines) {
      if (!r.lines.some((x) => x.id === l.lineId)) throw new BadRequestException('A line is not on this receipt');
      if (l.damagedQty > l.receivedQty)
        throw new BadRequestException('Damaged units can’t be more than units received');
    }
    await this.prisma.$transaction(async (tx) => {
      for (const l of dto.lines) {
        const line = r.lines.find((x) => x.id === l.lineId)!;
        const good = l.receivedQty - l.damagedQty;
        let lotId: string | null = null;
        if (good > 0 && l.qcStatus !== 'REJECTED') {
          const lot = await tx.stockLot.create({
            data: {
              lotCode: shortCode('LOT'),
              warehouseId: r.warehouseId,
              binId: bin.id,
              productId: line.productId,
              productName: line.productName,
              batch: line.batch,
              expiryOn: line.expiryOn,
              quantity: good,
              status: l.qcStatus === 'HELD' ? StockLotStatus.QUALITY_HOLD : StockLotStatus.AVAILABLE,
              holdReason: l.qcStatus === 'HELD' ? (l.qcNote || 'Quality check pending').slice(0, 300) : null,
            },
          });
          lotId = lot.id;
          await movement(tx, {
            warehouseId: r.warehouseId,
            lotId,
            kind: 'RECEIVE',
            quantity: good,
            toBin: bin.code,
            reference: r.receiptNumber,
            note: l.damagedQty ? `${l.damagedQty} damaged` : null,
            actor,
            actorName: name,
          });
        }
        await tx.inboundLine.update({
          where: { id: line.id },
          data: {
            receivedQty: l.receivedQty,
            damagedQty: l.damagedQty,
            qcStatus: l.qcStatus as QcStatus,
            qcNote: l.qcNote || null,
            lotId,
          },
        });
      }
      const pending = await tx.inboundLine.count({ where: { receiptId: id, receivedQty: 0, qcStatus: QcStatus.PENDING } });
      await tx.inboundReceipt.update({
        where: { id },
        data: {
          status: pending ? InboundStatus.RECEIVING : InboundStatus.RECEIVED,
          ...(pending ? {} : { receivedAt: new Date(), receivedBy: name }),
        },
      });
      await this.audit.log(
        actor,
        {
          action: 'inbound.receive',
          entity: 'inbound_receipt',
          entityId: id,
          summary: `${r.receiptNumber}: ${dto.lines.reduce((t, l) => t + l.receivedQty, 0)} units received`,
        },
        tx,
      );
    });
    this.changed(r.lines.map((l) => l.productId));
    return this.detail(id);
  }

  /** Moves received lots from the receiving bin to storage. */
  async putaway(id: string, dto: PutawayDto, actor: Actor) {
    const r = await this.prisma.inboundReceipt.findUnique({ where: { id }, include: { lines: true } });
    if (!r) throw new NotFoundException('Receipt not found');
    const lotIds = new Set(r.lines.map((l) => l.lotId).filter(Boolean));
    const name = await staffName(this.prisma, actor);
    await this.prisma.$transaction(async (tx) => {
      for (const m of dto.moves) {
        if (!lotIds.has(m.lotId)) throw new BadRequestException('A lot is not from this receipt');
        const lot = await tx.stockLot.findUnique({ where: { id: m.lotId }, include: { bin: true } });
        const to = await tx.bin.findFirst({ where: { id: m.binId, warehouseId: r.warehouseId } });
        if (!lot || !to) throw new BadRequestException('Choose a bin in this warehouse');
        if (lot.status === StockLotStatus.QUALITY_HOLD && to.kind !== BinKind.QUARANTINE)
          throw new BadRequestException(`${lot.lotCode} is on quality hold; release it or put it in quarantine`);
        if (to.capacity) {
          const used = await tx.stockLot.aggregate({ where: { binId: to.id }, _sum: { quantity: true } });
          if ((used._sum.quantity ?? 0) + lot.quantity > to.capacity)
            throw new BadRequestException(`Bin ${to.code} has room for ${to.capacity - (used._sum.quantity ?? 0)} more units`);
        }
        await tx.stockLot.update({ where: { id: lot.id }, data: { binId: to.id } });
        await movement(tx, {
          warehouseId: r.warehouseId,
          lotId: lot.id,
          kind: 'PUTAWAY',
          quantity: lot.quantity,
          fromBin: lot.bin.code,
          toBin: to.code,
          reference: r.receiptNumber,
          actor,
          actorName: name,
        });
      }
      const stillReceiving = await tx.stockLot.count({
        where: { id: { in: [...lotIds] as string[] }, quantity: { gt: 0 }, bin: { kind: BinKind.RECEIVING } },
      });
      if (!stillReceiving && r.status === InboundStatus.RECEIVED)
        await tx.inboundReceipt.update({ where: { id }, data: { status: InboundStatus.PUT_AWAY, putAwayAt: new Date() } });
    });
    this.changed(r.lines.map((l) => l.productId));
    return this.detail(id);
  }

  async cancel(id: string, reason: string, actor: Actor) {
    const r = await this.prisma.inboundReceipt.findUnique({ where: { id } });
    if (!r) throw new NotFoundException('Receipt not found');
    if (r.status !== InboundStatus.EXPECTED) throw new ConflictException('Only an expected receipt can be cancelled');
    await this.prisma.inboundReceipt.update({ where: { id }, data: { status: InboundStatus.CANCELLED } });
    await this.audit.log(actor, {
      action: 'inbound.cancel',
      entity: 'inbound_receipt',
      entityId: id,
      summary: r.receiptNumber,
      reason,
    });
    return this.detail(id);
  }
}
