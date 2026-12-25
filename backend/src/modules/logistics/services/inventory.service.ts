import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AdjustmentStatus, ApprovalStatus, BinKind, Prisma, StockLotStatus } from '@prisma/client';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { PrismaService } from '../../../infrastructure/database/prisma.service';
import { Actor, AuditService } from '../../../common/admin/audit.service';
import { PermissionsService } from '../../../common/admin/permissions.service';
import { toPage } from '../../../utils/pagination';
import { ApprovalsService } from '../../platform/services/approvals.service';
import { AdjustmentQuery, CreateAdjustmentDto, CycleCountDto, HoldDto, LotQuery, MoveLotDto } from '../dto/warehouse.dto';
import { movement, shortCode, staffName, warehouseOrThrow } from '../helpers/stock';
import { STOCK_CHANGED } from '../helpers/stock-math';

const ACTION = 'stock.adjustment';
const DAY = 86_400_000;

/**
 * Inventory (panel design section 6): bin map, lots with batch and expiry (FEFO), quarantine and
 * recall holds, cycle counts, and stock adjustments a warehouse manager approves.
 */
@Injectable()
export class InventoryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly approvals: ApprovalsService,
    private readonly permissions: PermissionsService,
    private readonly events: EventEmitter2,
  ) {
    this.approvals.register(ACTION, async ({ entityId }, checker) => {
      await this.applyAdjustment(entityId, checker);
    });
  }

  /** Every bin with what it holds, for the bin map. */
  async binMap(warehouseId: string) {
    await warehouseOrThrow(this.prisma, warehouseId);
    const [bins, lots] = await Promise.all([
      this.prisma.bin.findMany({ where: { warehouseId }, orderBy: [{ zone: 'asc' }, { code: 'asc' }] }),
      this.prisma.stockLot.findMany({
        where: { warehouseId, quantity: { gt: 0 } },
        select: { binId: true, quantity: true, status: true, expiryOn: true },
      }),
    ]);
    const soon = Date.now() + 30 * DAY;
    return bins.map((b) => {
      const mine = lots.filter((l) => l.binId === b.id);
      return {
        id: b.id,
        code: b.code,
        zone: b.zone,
        kind: b.kind,
        capacity: b.capacity,
        units: mine.reduce((t, l) => t + l.quantity, 0),
        lots: mine.length,
        onHold: mine.some((l) => l.status !== StockLotStatus.AVAILABLE),
        expiringSoon: mine.some((l) => l.expiryOn && l.expiryOn.getTime() <= soon),
      };
    });
  }

  async lots(query: LotQuery) {
    const q = query.q?.trim();
    const where: Prisma.StockLotWhereInput = {
      quantity: { gt: 0 },
      ...(query.warehouseId ? { warehouseId: query.warehouseId } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.binId ? { binId: query.binId } : {}),
      ...(query.expiringDays ? { expiryOn: { lte: new Date(Date.now() + query.expiringDays * DAY) } } : {}),
      ...(q
        ? {
            OR: [
              { lotCode: { contains: q.toUpperCase() } },
              { productName: { contains: q, mode: 'insensitive' } },
              { batch: { contains: q, mode: 'insensitive' } },
              { bin: { code: { contains: q.toUpperCase() } } },
            ],
          }
        : {}),
    };
    const [rows, total, totals] = await Promise.all([
      this.prisma.stockLot.findMany({
        where,
        // First expiry first out: soonest expiry at the top.
        orderBy: [{ expiryOn: { sort: 'asc', nulls: 'last' } }, { createdAt: 'asc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        include: { bin: { select: { code: true, kind: true } }, warehouse: { select: { code: true } } },
      }),
      this.prisma.stockLot.count({ where }),
      this.prisma.stockLot.groupBy({
        by: ['status'],
        where: { quantity: { gt: 0 }, ...(query.warehouseId ? { warehouseId: query.warehouseId } : {}) },
        _sum: { quantity: true },
        _count: { _all: true },
      }),
    ]);
    return {
      ...toPage(rows, total, query.page, query.pageSize),
      totals: Object.fromEntries(
        totals.map((t) => [t.status, { lots: t._count._all, units: t._sum.quantity ?? 0 }]),
      ),
    };
  }

  async lot(id: string) {
    const lot = await this.prisma.stockLot.findUnique({
      where: { id },
      include: { bin: { select: { id: true, code: true, kind: true } }, warehouse: { select: { id: true, code: true } } },
    });
    if (!lot) throw new NotFoundException('Lot not found');
    const movements = await this.prisma.stockMovement.findMany({
      where: { lotId: id },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    return { ...lot, movements };
  }

  /** Quarantine, recall hold or quality hold, and release back to available stock. */
  async hold(id: string, dto: HoldDto, actor: Actor) {
    const lot = await this.prisma.stockLot.findUnique({ where: { id } });
    if (!lot) throw new NotFoundException('Lot not found');
    if (lot.status === dto.status) throw new ConflictException('The lot already has this status');
    if (lot.status === StockLotStatus.RECALL_HOLD && dto.status === StockLotStatus.AVAILABLE)
      await this.permissions.assert(actor, 'logistics:approve').catch(() => {
        throw new ForbiddenException('Only a warehouse manager can release a recall hold');
      });
    const name = await staffName(this.prisma, actor);
    const release = dto.status === StockLotStatus.AVAILABLE;
    await this.prisma.$transaction(async (tx) => {
      await tx.stockLot.update({
        where: { id },
        data: { status: dto.status, holdReason: release ? null : dto.reason },
      });
      await movement(tx, {
        warehouseId: lot.warehouseId,
        lotId: id,
        kind: release ? 'RELEASE' : 'HOLD',
        quantity: 0,
        note: `${lot.status} → ${dto.status}: ${dto.reason}`,
        actor,
        actorName: name,
      });
      await this.audit.log(
        actor,
        {
          action: release ? 'stock.release' : 'stock.hold',
          entity: 'stock_lot',
          entityId: id,
          summary: `${lot.lotCode} ${lot.productName}`,
          reason: dto.reason,
          before: { status: lot.status },
          after: { status: dto.status },
        },
        tx,
      );
    });
    this.events.emit(STOCK_CHANGED, { productIds: lot.productId ? [lot.productId] : [] });
    return this.lot(id);
  }

  /** Moves a whole lot, or part of it as a new lot, to another bin. */
  async move(id: string, dto: MoveLotDto, actor: Actor) {
    const lot = await this.prisma.stockLot.findUnique({ where: { id }, include: { bin: true } });
    if (!lot) throw new NotFoundException('Lot not found');
    const to = await this.prisma.bin.findFirst({ where: { id: dto.binId, warehouseId: lot.warehouseId } });
    if (!to) throw new BadRequestException('Choose a bin in this warehouse');
    if (to.id === lot.binId) throw new BadRequestException('The lot is already in that bin');
    const qty = dto.quantity ?? lot.quantity;
    if (qty > lot.quantity) throw new BadRequestException(`The lot has only ${lot.quantity} units`);
    if (lot.status !== StockLotStatus.AVAILABLE && to.kind !== BinKind.QUARANTINE)
      throw new BadRequestException('A held lot can only go to a quarantine bin');
    const name = await staffName(this.prisma, actor);
    const targetId = await this.prisma.$transaction(async (tx) => {
      let movedId = lot.id;
      if (qty === lot.quantity) await tx.stockLot.update({ where: { id }, data: { binId: to.id } });
      else {
        await tx.stockLot.update({ where: { id }, data: { quantity: { decrement: qty } } });
        const split = await tx.stockLot.create({
          data: {
            lotCode: shortCode('LOT'),
            warehouseId: lot.warehouseId,
            binId: to.id,
            productId: lot.productId,
            productName: lot.productName,
            batch: lot.batch,
            expiryOn: lot.expiryOn,
            quantity: qty,
            status: lot.status,
            holdReason: lot.holdReason,
          },
        });
        movedId = split.id;
      }
      await movement(tx, {
        warehouseId: lot.warehouseId,
        lotId: movedId,
        kind: 'MOVE',
        quantity: qty,
        fromBin: lot.bin.code,
        toBin: to.code,
        reference: lot.lotCode,
        actor,
        actorName: name,
      });
      return movedId;
    });
    this.events.emit(STOCK_CHANGED, { productIds: lot.productId ? [lot.productId] : [] });
    return this.lot(targetId);
  }

  /* Cycle counts */

  async cycleCounts(warehouseId?: string) {
    return this.prisma.cycleCount.findMany({
      where: warehouseId ? { warehouseId } : {},
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
  }

  /** Records a bin count; each difference becomes an adjustment waiting for approval. */
  async count(dto: CycleCountDto, actor: Actor) {
    const bin = await this.prisma.bin.findUnique({ where: { id: dto.binId } });
    if (!bin) throw new NotFoundException('Bin not found');
    const lots = await this.prisma.stockLot.findMany({ where: { binId: bin.id, quantity: { gt: 0 } } });
    const counted = new Map(dto.lines.map((l) => [l.lotId, l.counted]));
    for (const id of counted.keys())
      if (!lots.some((l) => l.id === id)) throw new BadRequestException('A counted lot is not in this bin');
    const lines = lots.map((l) => ({
      lotId: l.id,
      lotCode: l.lotCode,
      productName: l.productName,
      expected: l.quantity,
      counted: counted.get(l.id) ?? l.quantity,
    }));
    const variance = lines.reduce((t, l) => t + (l.counted - l.expected), 0);
    const name = await staffName(this.prisma, actor);
    const record = await this.prisma.cycleCount.create({
      data: {
        warehouseId: bin.warehouseId,
        binId: bin.id,
        binCode: bin.code,
        lines,
        variance,
        countedBy: name,
      },
    });
    let requested = 0;
    for (const l of lines.filter((x) => x.counted !== x.expected)) {
      await this.requestAdjustment(
        { lotId: l.lotId, delta: l.counted - l.expected, reason: `Cycle count of ${bin.code}` },
        actor,
        'COUNT',
      );
      requested++;
    }
    return { ...record, adjustmentsRequested: requested };
  }

  /* Adjustments */

  async adjustments(query: AdjustmentQuery) {
    await this.syncRejected();
    const where: Prisma.StockAdjustmentWhereInput = {
      ...(query.warehouseId ? { warehouseId: query.warehouseId } : {}),
      ...(query.status ? { status: query.status } : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.stockAdjustment.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.prisma.stockAdjustment.count({ where }),
    ]);
    const approvals = await this.prisma.approvalRequest.findMany({
      where: { action: ACTION, entityId: { in: rows.map((r) => r.id) } },
      select: { id: true, entityId: true, checkerName: true, decisionNote: true },
    });
    return toPage(
      rows.map((r) => {
        const a = approvals.find((x) => x.entityId === r.id);
        return { ...r, approvalRequestId: a?.id ?? null, checkerName: a?.checkerName ?? null, decisionNote: a?.decisionNote ?? null };
      }),
      total,
      query.page,
      query.pageSize,
    );
  }

  async requestAdjustment(dto: CreateAdjustmentDto, actor: Actor, source: 'MANUAL' | 'COUNT' = 'MANUAL') {
    if (dto.delta === 0) throw new BadRequestException('The change can’t be zero');
    const lot = await this.prisma.stockLot.findUnique({ where: { id: dto.lotId } });
    if (!lot) throw new NotFoundException('Lot not found');
    if (lot.quantity + dto.delta < 0)
      throw new BadRequestException(`The lot has only ${lot.quantity} units`);
    const open = await this.prisma.stockAdjustment.findFirst({
      where: { lotId: lot.id, status: AdjustmentStatus.PENDING_APPROVAL },
    });
    if (open) throw new ConflictException(`${lot.lotCode} already has an adjustment waiting for approval`);
    const adj = await this.prisma.stockAdjustment.create({
      data: {
        warehouseId: lot.warehouseId,
        lotId: lot.id,
        lotCode: lot.lotCode,
        productName: lot.productName,
        delta: dto.delta,
        reason: dto.reason,
        source,
        requestedById: actor.id,
        requestedByName: await staffName(this.prisma, actor),
      },
    });
    const summary = `${dto.delta > 0 ? '+' : ''}${dto.delta} units on ${lot.lotCode} (${lot.productName})`.slice(0, 300);
    const policy = await this.approvals.policyFor(ACTION, Math.abs(dto.delta));
    if (policy)
      await this.approvals.request(
        { action: ACTION, entity: 'stock_adjustment', entityId: adj.id, summary, newValue: { delta: dto.delta }, proof: dto.reason },
        actor,
      );
    else await this.applyAdjustment(adj.id, actor);
    return this.prisma.stockAdjustment.findUniqueOrThrow({ where: { id: adj.id } });
  }

  private async applyAdjustment(id: string, actor: Actor) {
    const adj = await this.prisma.stockAdjustment.findUnique({ where: { id } });
    if (!adj) throw new NotFoundException('Adjustment not found');
    if (adj.status !== AdjustmentStatus.PENDING_APPROVAL) throw new ConflictException('Already decided');
    const lot = await this.prisma.stockLot.findUnique({ where: { id: adj.lotId }, include: { bin: true } });
    if (!lot) throw new NotFoundException('Lot not found');
    if (lot.quantity + adj.delta < 0)
      throw new BadRequestException(`The lot now has only ${lot.quantity} units; ask for a new count`);
    const name = await staffName(this.prisma, actor);
    await this.prisma.$transaction(async (tx) => {
      await tx.stockLot.update({ where: { id: lot.id }, data: { quantity: { increment: adj.delta } } });
      await tx.stockAdjustment.update({
        where: { id },
        data: { status: AdjustmentStatus.APPROVED, decidedAt: new Date() },
      });
      await movement(tx, {
        warehouseId: lot.warehouseId,
        lotId: lot.id,
        kind: 'ADJUST',
        quantity: adj.delta,
        fromBin: lot.bin.code,
        reference: lot.lotCode,
        note: adj.reason,
        actor,
        actorName: name,
      });
      await this.audit.log(
        actor,
        { action: 'stock.adjust', entity: 'stock_lot', entityId: lot.id, summary: `${adj.delta} units, ${lot.lotCode}`, reason: adj.reason },
        tx,
      );
    });
    this.events.emit(STOCK_CHANGED, { productIds: lot.productId ? [lot.productId] : [] });
  }

  /** Adjustments whose approval was turned down. */
  private async syncRejected() {
    const pending = await this.prisma.stockAdjustment.findMany({
      where: { status: AdjustmentStatus.PENDING_APPROVAL },
      select: { id: true },
    });
    if (!pending.length) return;
    const rejected = await this.prisma.approvalRequest.findMany({
      where: { action: ACTION, entityId: { in: pending.map((p) => p.id) }, status: ApprovalStatus.REJECTED },
      select: { entityId: true, decidedAt: true },
    });
    for (const r of rejected)
      await this.prisma.stockAdjustment.update({
        where: { id: r.entityId },
        data: { status: AdjustmentStatus.REJECTED, decidedAt: r.decidedAt },
      });
  }
}
