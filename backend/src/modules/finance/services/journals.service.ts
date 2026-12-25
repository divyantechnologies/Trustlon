import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ChargebackStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../../../infrastructure/database/prisma.service';
import { Actor, AuditService } from '../../../common/admin/audit.service';
import { toPage } from '../../../utils/pagination';
import { AdminFinanceService, LedgerRow } from './admin-finance.service';
import { resolveRange } from '../../../common/dto/admin-shared.dto';
import { ChargebackQuery, CreateChargebackDto, JournalQuery, UpdateChargebackDto } from '../../support/dto/admin-support-ops.dto';

export interface JournalLine {
  account: string;
  debitPaise: number;
  creditPaise: number;
}

export interface JournalEntry {
  id: string;
  type: 'SALE' | 'PAYOUT' | 'CHARGEBACK' | 'COD';
  date: Date;
  reference: string;
  description: string;
  lines: JournalLine[];
  balanced: boolean;
}

const dr = (account: string, paise: number): JournalLine => ({
  account,
  debitPaise: paise,
  creditPaise: 0,
});
const cr = (account: string, paise: number): JournalLine => ({
  account,
  debitPaise: 0,
  creditPaise: paise,
});

/** Double entry for one sub-order: what the customer paid, split into who it belongs to. */
function saleEntry(row: LedgerRow): JournalEntry {
  const cod = row.paymentMethod === 'COD';
  const lines: JournalLine[] = [
    dr(cod ? 'COD cash with seller' : 'Gateway clearing', row.customerPaidPaise),
  ];
  const seller = row.dealer.officialBrand
    ? 'Official store revenue'
    : `Payable to ${row.dealer.name}`;
  lines.push(cr(seller, row.netPayoutPaise));
  if (row.commissionPaise) lines.push(cr('Commission income', row.commissionPaise));
  if (row.gatewayFeePaise) lines.push(cr('Gateway fees recovered', row.gatewayFeePaise));
  if (row.gstOnFeesPaise) lines.push(cr('GST payable', row.gstOnFeesPaise));
  if (row.tcsPaise) lines.push(cr('TCS payable', row.tcsPaise));
  if (row.tdsPaise) lines.push(cr('TDS payable', row.tdsPaise));
  // Fees larger than the sale (e.g. a mostly refunded order) are owed back by the seller.
  const credits = lines.reduce((t, l) => t + l.creditPaise, 0);
  if (credits > row.customerPaidPaise)
    lines.push(dr(`Receivable from ${row.dealer.name}`, credits - row.customerPaidPaise));
  return {
    id: `sale-${row.subOrderId}`,
    type: 'SALE',
    date: row.placedAt,
    reference: row.subOrderNumber,
    description: `${row.orderNumber} · ${row.dealer.name} · ${cod ? 'cash on delivery' : 'paid online'}`,
    lines: lines.filter((l) => l.debitPaise || l.creditPaise),
    balanced: true,
  };
}

const balance = (entry: JournalEntry): JournalEntry => ({
  ...entry,
  balanced:
    entry.lines.reduce((t, l) => t + l.debitPaise, 0) ===
    entry.lines.reduce((t, l) => t + l.creditPaise, 0),
});

/**
 * Journals and chargebacks (panel design page 7). The journal is built from the orders, payout
 * runs and chargebacks themselves, so it only ever holds balanced entries and is never edited:
 * a correction is a new, reversing entry.
 */
@Injectable()
export class JournalsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly finance: AdminFinanceService,
  ) {}

  async journal(query: JournalQuery) {
    const range = resolveRange(query, 93);
    const q = query.q?.trim().toLowerCase();
    const entries: JournalEntry[] = [];
    if (!query.type || query.type === 'SALE')
      entries.push(...(await this.finance.ledgerRows(range.start, range.end)).map(saleEntry));
    if (!query.type || query.type === 'PAYOUT') {
      const lines = await this.prisma.payoutLine.findMany({
        where: { paidAt: { gte: range.start, lt: range.end } },
        include: { run: { select: { runNumber: true } } },
      });
      for (const l of lines)
        entries.push({
          id: `payout-${l.id}`,
          type: 'PAYOUT',
          date: l.paidAt!,
          reference: l.run.runNumber,
          description: `Payout to ${l.vendorName} · UTR ${l.utr}`,
          lines: [
            dr(`Payable to ${l.vendorName}`, l.netPaise + l.codNettedPaise),
            cr('Bank (payouts account)', l.netPaise),
            // COD commission the partner owed, settled out of this payout.
            ...(l.codNettedPaise ? [cr(`Receivable from ${l.vendorName}`, l.codNettedPaise)] : []),
          ],
          balanced: true,
        });
    }
    if (!query.type || query.type === 'COD') {
      const received = await this.prisma.codRemittance.findMany({
        where: {
          payoutRunId: null,
          receivedOn: { gte: range.start, lt: range.end },
        },
      });
      for (const r of received)
        entries.push(
          r.method === 'WRITTEN_OFF'
            ? {
                id: `cod-${r.id}`,
                type: 'COD',
                date: r.receivedOn,
                reference: 'Write-off',
                description: `COD balance written off for ${r.vendorName}`,
                lines: [
                  dr('Bad debts written off', r.amountPaise),
                  cr(`Receivable from ${r.vendorName}`, r.amountPaise),
                ],
                balanced: true,
              }
            : {
                id: `cod-${r.id}`,
                type: 'COD',
                date: r.receivedOn,
                reference: r.utr ?? 'Cash deposit',
                description: `COD remittance from ${r.vendorName}`,
                lines: [
                  dr('Bank (collections account)', r.amountPaise),
                  cr(`Receivable from ${r.vendorName}`, r.amountPaise),
                ],
                balanced: true,
              },
        );
      // Bank lines nobody could explain, written off with approval.
      const written = await this.prisma.bankStatementLine.findMany({
        where: { matchKind: 'WRITE_OFF', txnOn: { gte: range.start, lt: range.end } },
      });
      for (const l of written)
        entries.push({
          id: `bank-${l.id}`,
          type: 'COD',
          date: l.txnOn,
          reference: l.reference ?? 'Bank statement',
          description: `Bank line written off: ${l.narration.slice(0, 80)}`,
          lines: l.creditPaise
            ? [dr('Bank (collections account)', l.creditPaise), cr('Other income (unidentified receipts)', l.creditPaise)]
            : [dr('Bank charges and losses', l.debitPaise), cr('Bank (collections account)', l.debitPaise)],
          balanced: true,
        });
    }
    if (!query.type || query.type === 'CHARGEBACK') {
      const lost = await this.prisma.chargeback.findMany({
        where: { status: ChargebackStatus.LOST, closedAt: { gte: range.start, lt: range.end } },
      });
      for (const c of lost)
        entries.push({
          id: `chargeback-${c.id}`,
          type: 'CHARGEBACK',
          date: c.closedAt!,
          reference: c.orderNumber ?? c.paymentId,
          description: `Chargeback lost · ${c.reason}`,
          lines: [dr('Chargeback losses', c.amountPaise), cr('Gateway clearing', c.amountPaise)],
          balanced: true,
        });
    }
    const filtered = (
      q
        ? entries.filter(
            (e) => e.reference.toLowerCase().includes(q) || e.description.toLowerCase().includes(q),
          )
        : entries
    )
      .map(balance)
      .sort((a, b) => b.date.getTime() - a.date.getTime());
    // Trial balance for the period: every account's debits and credits.
    const accounts = new Map<string, { debitPaise: number; creditPaise: number }>();
    for (const e of filtered)
      for (const l of e.lines) {
        const key = l.account.startsWith('Payable to ')
          ? 'Payable to partners'
          : l.account.startsWith('Receivable from ')
            ? 'Receivable from partners'
            : l.account;
        const a = accounts.get(key) ?? { debitPaise: 0, creditPaise: 0 };
        a.debitPaise += l.debitPaise;
        a.creditPaise += l.creditPaise;
        accounts.set(key, a);
      }
    return {
      range: { from: range.from, to: range.to },
      ...toPage(
        filtered.slice((query.page - 1) * query.pageSize, query.page * query.pageSize),
        filtered.length,
        query.page,
        query.pageSize,
      ),
      unbalanced: filtered.filter((e) => !e.balanced).length,
      trialBalance: [...accounts.entries()]
        .map(([account, v]) => ({ account, ...v }))
        .sort((a, b) => a.account.localeCompare(b.account)),
    };
  }

  /* Chargebacks */

  async chargebacks(query: ChargebackQuery) {
    const q = query.q?.trim();
    const where: Prisma.ChargebackWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      ...(q
        ? {
            OR: [
              { paymentId: { contains: q } },
              { orderNumber: { contains: q.toUpperCase() } },
              { reason: { contains: q, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [rows, total, open] = await Promise.all([
      this.prisma.chargeback.findMany({
        where,
        orderBy: [{ status: 'asc' }, { respondBy: 'asc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.prisma.chargeback.count({ where }),
      this.prisma.chargeback.aggregate({
        where: { status: { in: [ChargebackStatus.OPEN, ChargebackStatus.EVIDENCE_SUBMITTED] } },
        _sum: { amountPaise: true },
        _count: { _all: true },
      }),
    ]);
    return {
      ...toPage(rows, total, query.page, query.pageSize),
      open: { count: open._count._all, amountPaise: open._sum.amountPaise ?? 0 },
    };
  }

  async createChargeback(dto: CreateChargebackDto, actor: Actor) {
    const ref = dto.reference.trim();
    const order = await this.prisma.order.findFirst({
      where: {
        OR: [
          { razorpayPaymentId: ref },
          { paymentReference: ref },
          { orderNumber: ref.toUpperCase() },
        ],
      },
      select: {
        id: true,
        orderNumber: true,
        razorpayPaymentId: true,
        paymentReference: true,
        totalPaise: true,
      },
    });
    if (order && dto.amountPaise > order.totalPaise)
      throw new BadRequestException('The chargeback can’t be more than the order total');
    const paymentId = order?.razorpayPaymentId ?? order?.paymentReference ?? ref;
    const open = await this.prisma.chargeback.findFirst({
      where: {
        paymentId,
        status: { in: [ChargebackStatus.OPEN, ChargebackStatus.EVIDENCE_SUBMITTED] },
      },
    });
    if (open) throw new ConflictException('A chargeback for this payment is already open');
    const created = await this.prisma.chargeback.create({
      data: {
        paymentId,
        orderId: order?.id ?? null,
        orderNumber: order?.orderNumber ?? null,
        amountPaise: dto.amountPaise,
        reason: dto.reason,
        respondBy: new Date(`${dto.respondBy}T00:00:00.000Z`),
        createdById: actor.id,
      },
    });
    await this.audit.log(actor, {
      action: 'chargeback.create',
      entity: 'chargeback',
      entityId: created.id,
      summary: `${created.orderNumber ?? paymentId}: ₹${(dto.amountPaise / 100).toFixed(2)}`,
      reason: dto.reason,
    });
    return created;
  }

  async updateChargeback(id: string, dto: UpdateChargebackDto, actor: Actor) {
    const cb = await this.prisma.chargeback.findUnique({ where: { id } });
    if (!cb) throw new NotFoundException('Chargeback not found');
    if (cb.status === ChargebackStatus.WON || cb.status === ChargebackStatus.LOST)
      throw new ConflictException('This chargeback is closed');
    const closing = dto.status === ChargebackStatus.WON || dto.status === ChargebackStatus.LOST;
    if (dto.status === ChargebackStatus.EVIDENCE_SUBMITTED && !(dto.evidence ?? cb.evidence))
      throw new BadRequestException('Describe the evidence you sent');
    const updated = await this.prisma.chargeback.update({
      where: { id },
      data: {
        status: dto.status,
        evidence: dto.evidence ?? cb.evidence,
        outcomeNote: dto.outcomeNote ?? cb.outcomeNote,
        closedAt: closing ? new Date() : null,
      },
    });
    await this.audit.log(actor, {
      action: 'chargeback.update',
      entity: 'chargeback',
      entityId: id,
      summary: cb.orderNumber ?? cb.paymentId,
      before: { status: cb.status },
      after: { status: dto.status },
    });
    return updated;
  }
}
