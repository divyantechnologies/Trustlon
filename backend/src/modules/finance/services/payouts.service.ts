import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ApprovalStatus, CodRemittanceMethod, PayoutRunStatus, Prisma } from '@prisma/client';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { randomBytes } from 'crypto';
import { PrismaService } from '../../../infrastructure/database/prisma.service';
import { Actor, AuditService } from '../../../common/admin/audit.service';
import { toPage } from '../../../utils/pagination';
import { AdminFinanceService, LedgerRow } from './admin-finance.service';
import { ApprovalsService } from '../../platform/services/approvals.service';
import { addDays, istDayStart, istToday } from '../../../common/dto/admin-shared.dto';
import { CodBankService } from './cod-bank.service';
import { PAYOUT_RUN_APPROVED, SYSTEM_ACTOR, SYSTEM_NAME } from '../../support/helpers/system-actor';
import {
  CancelPayoutRunDto,
  CreatePayoutRunDto,
  PayoutLinePaidDto,
  PayoutPreviewQuery,
  PayoutRunQuery,
} from '../../support/dto/admin-support-ops.dto';

/** How far back a payout run looks for orders. */
const LOOKBACK_DAYS = 365;

interface PartnerTotals {
  vendorId: string;
  vendorName: string;
  rows: LedgerRow[];
  grossPaise: number;
  commissionPaise: number;
  gatewayFeePaise: number;
  gstOnFeesPaise: number;
  tcsPaise: number;
  tdsPaise: number;
  netPaise: number;
  /** COD commission the partner owes, taken out of this payout. */
  codNettedPaise: number;
}

/**
 * Settlements and payouts (panel design page 7): partner payouts are paid in runs. A run
 * collects sub-orders whose return window and escrow have passed, a second person approves
 * it (maker-checker, policy "payout.run"), and each partner line is closed with its bank UTR.
 */
@Injectable()
export class PayoutsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly finance: AdminFinanceService,
    private readonly approvals: ApprovalsService,
    private readonly codBank: CodBankService,
    private readonly events: EventEmitter2,
  ) {
    this.approvals.register('payout.run', async ({ entityId }, checker) => {
      await this.approve(entityId, checker);
    });
  }

  /** Online-paid sub-orders of partners that are eligible and not in any run yet. */
  private async eligible(cutoff: string): Promise<PartnerTotals[]> {
    const end = istDayStart(addDays(cutoff, 1));
    const start = istDayStart(addDays(cutoff, -LOOKBACK_DAYS));
    const rows = (await this.finance.ledgerRows(start, end, 'ONLINE')).filter(
      (r) =>
        !r.dealer.officialBrand && r.status === 'ELIGIBLE' && (!r.releaseOn || r.releaseOn < end),
    );
    const taken = new Set(
      (
        await this.prisma.payoutItem.findMany({
          where: { subOrderId: { in: rows.map((r) => r.subOrderId) } },
          select: { subOrderId: true },
        })
      ).map((i) => i.subOrderId),
    );
    const byVendor = new Map<string, PartnerTotals>();
    for (const row of rows) {
      if (taken.has(row.subOrderId) || row.netPayoutPaise <= 0) continue;
      const t = byVendor.get(row.dealer.id) ?? {
        vendorId: row.dealer.id,
        vendorName: row.dealer.name,
        rows: [],
        grossPaise: 0,
        commissionPaise: 0,
        gatewayFeePaise: 0,
        gstOnFeesPaise: 0,
        tcsPaise: 0,
        tdsPaise: 0,
        netPaise: 0,
        codNettedPaise: 0,
      };
      t.rows.push(row);
      t.grossPaise += row.customerPaidPaise;
      t.commissionPaise += row.commissionPaise;
      t.gatewayFeePaise += row.gatewayFeePaise;
      t.gstOnFeesPaise += row.gstOnFeesPaise;
      t.tcsPaise += row.tcsPaise;
      t.tdsPaise += row.tdsPaise;
      t.netPaise += row.netPayoutPaise;
      byVendor.set(row.dealer.id, t);
    }
    // Netting (panel design page 7, COD remittance): unpaid COD commission comes out of the payout.
    const owed = await this.codBank.outstandingByVendor([...byVendor.keys()]);
    for (const t of byVendor.values()) {
      t.codNettedPaise = Math.min(owed.get(t.vendorId) ?? 0, t.netPaise);
      t.netPaise -= t.codNettedPaise;
    }
    return [...byVendor.values()].sort((a, b) => b.netPaise - a.netPaise);
  }

  /** What a run made today would pay, per partner. */
  async preview(query: PayoutPreviewQuery) {
    const cutoff = query.cutoff ?? istToday();
    const partners = await this.eligible(cutoff);
    const onHold = await this.prisma.vendor.findMany({
      where: { id: { in: partners.map((p) => p.vendorId) }, payoutsOnHold: true },
      select: { id: true, payoutHoldReason: true },
    });
    const holdBy = new Map(onHold.map((v) => [v.id, v.payoutHoldReason ?? 'Payouts on hold']));
    return {
      cutoff,
      partners: partners.map(({ rows, ...p }) => ({
        ...p,
        subOrders: rows.length,
        onHold: holdBy.get(p.vendorId) ?? null,
      })),
      totals: {
        partners: partners.filter((p) => !holdBy.has(p.vendorId)).length,
        subOrders: partners
          .filter((p) => !holdBy.has(p.vendorId))
          .reduce((t, p) => t + p.rows.length, 0),
        netPaise: partners
          .filter((p) => !holdBy.has(p.vendorId))
          .reduce((t, p) => t + p.netPaise, 0),
      },
    };
  }

  async createRun(dto: CreatePayoutRunDto, actor: Actor) {
    if (dto.cutoff > istToday())
      throw new BadRequestException('The cut-off date can’t be in the future');
    let partners = await this.eligible(dto.cutoff);
    const held = new Set(
      (
        await this.prisma.vendor.findMany({
          where: { id: { in: partners.map((p) => p.vendorId) }, payoutsOnHold: true },
          select: { id: true },
        })
      ).map((v) => v.id),
    );
    partners = partners.filter((p) => !held.has(p.vendorId));
    if (dto.vendorIds?.length)
      partners = partners.filter((p) => dto.vendorIds!.includes(p.vendorId));
    if (!partners.length)
      throw new BadRequestException('Nothing is due for payout up to that date');
    const staff = await this.prisma.user.findUnique({
      where: { id: actor.id },
      select: { fullName: true },
    });
    const runNumber = `PR${istToday().replace(/-/g, '').slice(2)}-${randomBytes(2).toString('hex').toUpperCase()}`;
    const sum = (key: keyof Omit<PartnerTotals, 'vendorId' | 'vendorName' | 'rows'>) =>
      partners.reduce((t, p) => t + p[key], 0);
    const run = await this.prisma.$transaction(
      async (tx) => {
        const created = await tx.payoutRun.create({
          data: {
            runNumber,
            cutoffOn: new Date(`${dto.cutoff}T00:00:00.000Z`),
            partners: partners.length,
            subOrders: partners.reduce((t, p) => t + p.rows.length, 0),
            grossPaise: sum('grossPaise'),
            deductionsPaise: sum('grossPaise') - sum('netPaise'),
            netPaise: sum('netPaise'),
            note: dto.note,
            createdById: actor.id === SYSTEM_ACTOR.id ? null : actor.id,
            createdByName: staff?.fullName ?? (actor.id === SYSTEM_ACTOR.id ? SYSTEM_NAME : null),
          },
        });
        for (const p of partners) {
          const line = await tx.payoutLine.create({
            data: {
              runId: created.id,
              vendorId: p.vendorId,
              vendorName: p.vendorName.slice(0, 120),
              subOrders: p.rows.length,
              grossPaise: p.grossPaise,
              commissionPaise: p.commissionPaise,
              gatewayFeePaise: p.gatewayFeePaise,
              gstOnFeesPaise: p.gstOnFeesPaise,
              tcsPaise: p.tcsPaise,
              tdsPaise: p.tdsPaise,
              codNettedPaise: p.codNettedPaise,
              netPaise: p.netPaise,
            },
          });
          if (p.codNettedPaise > 0)
            await tx.codRemittance.create({
              data: {
                vendorId: p.vendorId,
                vendorName: p.vendorName.slice(0, 120),
                amountPaise: p.codNettedPaise,
                method: CodRemittanceMethod.NETTED_FROM_PAYOUT,
                receivedOn: new Date(`${istToday()}T00:00:00.000Z`),
                payoutRunId: created.id,
                note: `Netted from payout run ${runNumber}`,
                recordedById: actor.id,
                recordedByName: staff?.fullName ?? null,
              },
            });
          // The unique sub-order index stops the same order being paid twice.
          await tx.payoutItem.createMany({
            data: p.rows.map((r) => ({
              runId: created.id,
              lineId: line.id,
              subOrderId: r.subOrderId,
              netPaise: r.netPayoutPaise,
            })),
          });
        }
        await this.audit.log(
          actor,
          {
            action: 'payout_run.create',
            entity: 'payout_run',
            entityId: created.id,
            summary: `${runNumber}: ${partners.length} partners`,
            after: { netPaise: created.netPaise, cutoff: dto.cutoff },
          },
          tx,
        );
        return created;
      },
      { timeout: 60_000 },
    );
    const policy = await this.approvals.policyFor('payout.run', run.netPaise);
    if (policy) {
      await this.approvals.request(
        {
          action: 'payout.run',
          entity: 'payout_run',
          entityId: run.id,
          summary: `Payout run ${runNumber}: ₹${(run.netPaise / 100).toLocaleString('en-IN')} to ${run.partners} partners`,
          newValue: { runId: run.id },
          proof: dto.note,
        },
        actor,
      );
    } else await this.approve(run.id, actor);
    return this.run(run.id);
  }

  private async approve(id: string, actor: Actor) {
    const run = await this.prisma.payoutRun.findUnique({ where: { id } });
    if (!run) throw new NotFoundException('Payout run not found');
    if (run.status !== PayoutRunStatus.PENDING_APPROVAL)
      throw new ConflictException('This run isn’t waiting for approval');
    await this.prisma.payoutRun.update({
      where: { id },
      data: { status: PayoutRunStatus.APPROVED, approvedAt: new Date() },
    });
    await this.audit.log(actor, {
      action: 'payout_run.approve',
      entity: 'payout_run',
      entityId: id,
      summary: run.runNumber,
    });
    this.events.emit(PAYOUT_RUN_APPROVED, { runId: id });
  }

  /** Marks a line's bank transfer as sent through the payout provider. */
  async setTransfer(
    lineId: string,
    data: { providerPayoutId?: string; transferStatus: string; transferError?: string | null },
  ) {
    await this.prisma.payoutLine.update({
      where: { id: lineId },
      data: {
        ...(data.providerPayoutId ? { providerPayoutId: data.providerPayoutId } : {}),
        transferStatus: data.transferStatus,
        transferError: data.transferError ?? null,
      },
    });
  }

  async runs(query: PayoutRunQuery) {
    const where: Prisma.PayoutRunWhereInput = {
      ...(query.status ? { status: query.status as PayoutRunStatus } : {}),
      ...(query.q ? { runNumber: { contains: query.q.trim().toUpperCase() } } : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.payoutRun.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        include: { _count: { select: { lines: { where: { utr: { not: null } } } } } },
      }),
      this.prisma.payoutRun.count({ where }),
    ]);
    return toPage(
      rows.map(({ _count, ...r }) => ({ ...r, paidLines: _count.lines })),
      total,
      query.page,
      query.pageSize,
    );
  }

  async run(id: string) {
    const run = await this.prisma.payoutRun.findUnique({
      where: { id },
      include: { lines: { orderBy: { netPaise: 'desc' } } },
    });
    if (!run) throw new NotFoundException('Payout run not found');
    const approval = await this.prisma.approvalRequest.findFirst({
      where: { action: 'payout.run', entityId: id },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        status: true,
        makerName: true,
        checkerName: true,
        decisionNote: true,
        decidedAt: true,
      },
    });
    return { ...run, approval };
  }

  /** Records the bank transfer of one partner line; the run is paid when every line is. */
  async markLinePaid(runId: string, lineId: string, dto: PayoutLinePaidDto, actor: Actor) {
    const run = await this.prisma.payoutRun.findUnique({ where: { id: runId } });
    if (!run) throw new NotFoundException('Payout run not found');
    if (run.status !== PayoutRunStatus.APPROVED)
      throw new ConflictException('Only approved runs can be paid out');
    const line = await this.prisma.payoutLine.findFirst({ where: { id: lineId, runId } });
    if (!line) throw new NotFoundException('Payout line not found');
    if (line.utr) throw new ConflictException('This payout already has a UTR');
    await this.prisma.$transaction(async (tx) => {
      await tx.payoutLine.update({
        where: { id: lineId },
        data: { utr: dto.utr, paidAt: new Date() },
      });
      const left = await tx.payoutLine.count({ where: { runId, utr: null } });
      if (left === 0)
        await tx.payoutRun.update({
          where: { id: runId },
          data: { status: PayoutRunStatus.PAID, paidAt: new Date() },
        });
      await this.audit.log(
        actor,
        {
          action: 'payout_line.paid',
          entity: 'payout_run',
          entityId: runId,
          summary: `${run.runNumber}: ${line.vendorName}`,
          after: { utr: dto.utr, netPaise: line.netPaise },
        },
        tx,
      );
    });
    return this.run(runId);
  }

  /** Cancels a run nothing has been paid from; its orders become due again. */
  async cancelRun(id: string, dto: CancelPayoutRunDto, actor: Actor) {
    const run = await this.prisma.payoutRun.findUnique({ where: { id } });
    if (!run) throw new NotFoundException('Payout run not found');
    if (run.status === PayoutRunStatus.PAID || run.status === PayoutRunStatus.CANCELLED)
      throw new ConflictException('This run can’t be cancelled');
    if (await this.prisma.payoutLine.count({ where: { runId: id, utr: { not: null } } }))
      throw new ConflictException('Some partners in this run have already been paid');
    await this.prisma.$transaction(async (tx) => {
      await tx.payoutItem.deleteMany({ where: { runId: id } });
      // COD netted in this run is owed again.
      await tx.codRemittance.deleteMany({ where: { payoutRunId: id } });
      await tx.payoutRun.update({
        where: { id },
        data: { status: PayoutRunStatus.CANCELLED, cancelledAt: new Date(), note: dto.reason },
      });
      await tx.approvalRequest.updateMany({
        where: { action: 'payout.run', entityId: id, status: ApprovalStatus.PENDING },
        data: { status: ApprovalStatus.CANCELLED, decidedAt: new Date(), decisionNote: dto.reason },
      });
      await this.audit.log(
        actor,
        {
          action: 'payout_run.cancel',
          entity: 'payout_run',
          entityId: id,
          summary: run.runNumber,
          reason: dto.reason,
        },
        tx,
      );
    });
    return this.run(id);
  }
}
