import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { CodRemittanceMethod, Prisma } from '@prisma/client';
import { createHash } from 'crypto';
import { PrismaService } from '../../../infrastructure/database/prisma.service';
import { Actor, AuditService } from '../../../common/admin/audit.service';
import { toPage } from '../../../utils/pagination';
import { AdminFinanceService } from './admin-finance.service';
import { addDays, istDayStart, istToday } from '../../../common/dto/admin-shared.dto';
import {
  BankLineQuery,
  CodOutstandingQuery,
  CodRemittanceQuery,
  ImportBankStatementDto,
  MatchBankLineDto,
  RecordCodRemittanceDto,
} from '../../support/dto/admin-support-ops.dto';

/** A partner with COD commission unpaid for this many days is overdue. */
export const COD_OVERDUE_DAYS = 7;
/** How far back COD orders count towards what a partner owes. */
const COD_LOOKBACK_DAYS = 730;

export interface CodBalance {
  vendorId: string;
  vendorName: string;
  code: string;
  delivered: number;
  pending: number;
  cashCollectedPaise: number;
  owedPaise: number;
  remittedPaise: number;
  outstandingPaise: number;
  lastRemittedOn: string | null;
  /** Oldest delivered COD order still counted in what is owed. */
  owingSince: string | null;
  overdue: boolean;
  daysOverdue: number;
}

const dayString = (d: Date) => d.toISOString().slice(0, 10);

/**
 * COD remittance and bank statement matching (panel design page 7, Finance side).
 * Partners keep the cash they collect and owe the brand the commission and fees on it; they pay
 * by bank, UPI or deposit, or it is netted from their next payout. Bank statement lines are
 * matched by UTR to gateway settlements (credits), COD remittances (credits) and payouts (debits).
 */
@Injectable()
export class CodBankService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly finance: AdminFinanceService,
  ) {}

  /* COD balances */

  async balances(): Promise<CodBalance[]> {
    const today = istToday();
    const rows = (
      await this.finance.ledgerRows(
        istDayStart(addDays(today, -COD_LOOKBACK_DAYS)),
        istDayStart(addDays(today, 1)),
        'COD',
      )
    ).filter((r) => !r.dealer.officialBrand);
    const byVendor = new Map<string, CodBalance>();
    for (const row of rows) {
      const b = byVendor.get(row.dealer.id) ?? {
        vendorId: row.dealer.id,
        vendorName: row.dealer.name,
        code: row.dealer.code,
        delivered: 0,
        pending: 0,
        cashCollectedPaise: 0,
        owedPaise: 0,
        remittedPaise: 0,
        outstandingPaise: 0,
        lastRemittedOn: null,
        owingSince: null,
        overdue: false,
        daysOverdue: 0,
      };
      if (row.status === 'AWAITING_DELIVERY') b.pending += 1;
      else if (row.status !== 'REFUNDED') {
        b.delivered += 1;
        b.cashCollectedPaise += row.customerPaidPaise;
        b.owedPaise +=
          row.commissionPaise + row.gatewayFeePaise + row.gstOnFeesPaise + row.tcsPaise + row.tdsPaise;
        const placed = dayString(row.placedAt);
        if (!b.owingSince || placed < b.owingSince) b.owingSince = placed;
      }
      byVendor.set(row.dealer.id, b);
    }
    const paid = await this.prisma.codRemittance.groupBy({
      by: ['vendorId'],
      where: { vendorId: { in: [...byVendor.keys()] } },
      _sum: { amountPaise: true },
      _max: { receivedOn: true },
    });
    const now = istDayStart(today).getTime();
    for (const p of paid) {
      const b = byVendor.get(p.vendorId)!;
      b.remittedPaise = p._sum.amountPaise ?? 0;
      b.lastRemittedOn = p._max.receivedOn ? dayString(p._max.receivedOn) : null;
    }
    for (const b of byVendor.values()) {
      b.outstandingPaise = b.owedPaise - b.remittedPaise;
      const since = b.lastRemittedOn ?? b.owingSince;
      const days = since ? Math.floor((now - istDayStart(since).getTime()) / 86_400_000) : 0;
      b.overdue = b.outstandingPaise >= 100 && days > COD_OVERDUE_DAYS;
      b.daysOverdue = b.overdue ? days - COD_OVERDUE_DAYS : 0;
    }
    return [...byVendor.values()].sort(
      (a, b) => Number(b.overdue) - Number(a.overdue) || b.outstandingPaise - a.outstandingPaise,
    );
  }

  async outstanding(query: CodOutstandingQuery) {
    const all = await this.balances();
    const items =
      query.view === 'overdue'
        ? all.filter((b) => b.overdue)
        : query.view === 'outstanding'
          ? all.filter((b) => b.outstandingPaise > 0)
          : all;
    return {
      overdueDays: COD_OVERDUE_DAYS,
      items,
      totals: {
        partners: all.length,
        cashCollectedPaise: all.reduce((t, b) => t + b.cashCollectedPaise, 0),
        owedPaise: all.reduce((t, b) => t + b.owedPaise, 0),
        remittedPaise: all.reduce((t, b) => t + b.remittedPaise, 0),
        outstandingPaise: all.reduce((t, b) => t + Math.max(0, b.outstandingPaise), 0),
        overdue: all.filter((b) => b.overdue).length,
        overduePaise: all.filter((b) => b.overdue).reduce((t, b) => t + b.outstandingPaise, 0),
      },
    };
  }

  /** What each partner still owes on COD, for netting from a payout run. */
  async outstandingByVendor(vendorIds: string[]): Promise<Map<string, number>> {
    if (!vendorIds.length) return new Map();
    const all = await this.balances();
    return new Map(
      all
        .filter((b) => vendorIds.includes(b.vendorId) && b.outstandingPaise > 0)
        .map((b) => [b.vendorId, b.outstandingPaise]),
    );
  }

  async remittances(query: CodRemittanceQuery) {
    const q = query.q?.trim();
    const where: Prisma.CodRemittanceWhereInput = {
      ...(query.vendorId ? { vendorId: query.vendorId } : {}),
      ...(q
        ? {
            OR: [
              { vendorName: { contains: q, mode: 'insensitive' } },
              { utr: { contains: q.toUpperCase() } },
            ],
          }
        : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.codRemittance.findMany({
        where,
        orderBy: [{ receivedOn: 'desc' }, { createdAt: 'desc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.prisma.codRemittance.count({ where }),
    ]);
    return toPage(rows, total, query.page, query.pageSize);
  }

  async recordRemittance(dto: RecordCodRemittanceDto, actor: Actor) {
    if (dto.receivedOn > istToday())
      throw new BadRequestException({ message: 'The date can’t be in the future', field: 'receivedOn' });
    if (dto.method !== CodRemittanceMethod.CASH_DEPOSIT && !dto.utr)
      throw new BadRequestException({ message: 'Add the bank or UPI reference', field: 'utr' });
    const vendor = await this.prisma.vendor.findUnique({
      where: { id: dto.vendorId },
      select: { id: true, displayName: true },
    });
    if (!vendor) throw new NotFoundException('Partner not found');
    const staff = await this.prisma.user.findUnique({
      where: { id: actor.id },
      select: { fullName: true },
    });
    const utr = dto.utr?.toUpperCase() ?? null;
    if (utr && (await this.prisma.codRemittance.findFirst({ where: { utr }, select: { id: true } })))
      throw new BadRequestException({ message: 'A remittance with this reference is already recorded', field: 'utr' });
    const remittance = await this.prisma.codRemittance.create({
      data: {
        vendorId: vendor.id,
        vendorName: vendor.displayName.slice(0, 120),
        amountPaise: dto.amountPaise,
        method: dto.method,
        utr,
        receivedOn: new Date(`${dto.receivedOn}T00:00:00.000Z`),
        note: dto.note || null,
        recordedById: actor.id,
        recordedByName: staff?.fullName ?? null,
      },
    });
    await this.audit.log(actor, {
      action: 'cod_remittance.record',
      entity: 'vendor',
      entityId: vendor.id,
      summary: `${vendor.displayName}: ₹${(dto.amountPaise / 100).toLocaleString('en-IN')} COD remittance`,
      after: { method: dto.method, utr, receivedOn: dto.receivedOn },
    });
    if (utr) await this.autoMatch();
    return remittance;
  }

  /* Bank statement */

  async importStatement(dto: ImportBankStatementDto, actor: Actor) {
    const lines = dto.lines.filter((l) => l.creditPaise > 0 || l.debitPaise > 0);
    if (!lines.length) throw new BadRequestException('The file has no credit or debit lines');
    const data = lines.map((l) => ({
      fingerprint: createHash('sha256')
        .update([l.txnOn, l.reference ?? '', l.creditPaise, l.debitPaise, l.narration].join('|'))
        .digest('hex'),
      statementName: dto.statementName || null,
      txnOn: new Date(`${l.txnOn}T00:00:00.000Z`),
      narration: l.narration.slice(0, 300) || '—',
      reference: l.reference?.toUpperCase().slice(0, 60) || null,
      creditPaise: l.creditPaise,
      debitPaise: l.debitPaise,
      importedById: actor.id,
    }));
    const { count } = await this.prisma.bankStatementLine.createMany({
      data,
      skipDuplicates: true,
    });
    const matched = await this.autoMatch();
    await this.audit.log(actor, {
      action: 'bank_statement.import',
      entity: 'bank_statement',
      summary: `${dto.statementName ?? 'Bank statement'}: ${count} new lines, ${matched} matched`,
    });
    return { added: count, skipped: data.length - count, matched };
  }

  /** References a line could carry: the reference column, and long codes inside the narration. */
  private tokens(line: { reference: string | null; narration: string }) {
    const out = new Set<string>();
    if (line.reference) out.add(line.reference.toUpperCase());
    for (const t of line.narration.toUpperCase().split(/[^A-Z0-9]+/))
      if (t.length >= 8 && /\d/.test(t)) out.add(t);
    return [...out];
  }

  /** Matches unmatched lines by UTR and exact amount. Returns how many were matched. */
  async autoMatch(): Promise<number> {
    const open = await this.prisma.bankStatementLine.findMany({
      where: { matchKind: null },
      select: { id: true, reference: true, narration: true, creditPaise: true, debitPaise: true },
      take: 5000,
    });
    if (!open.length) return 0;
    const all = [...new Set(open.flatMap((l) => this.tokens(l)))];
    if (!all.length) return 0;
    const [settlements, remittances, payouts] = await Promise.all([
      this.prisma.gatewaySettlement.groupBy({
        by: ['utr'],
        where: { utr: { in: all } },
        _sum: { settledPaise: true },
      }),
      this.prisma.codRemittance.findMany({
        where: { utr: { in: all } },
        select: { utr: true, amountPaise: true, vendorName: true },
      }),
      this.prisma.payoutLine.findMany({
        where: { utr: { in: all } },
        select: { utr: true, netPaise: true, vendorName: true, run: { select: { runNumber: true } } },
      }),
    ]);
    const settled = new Map(settlements.map((s) => [s.utr!.toUpperCase(), s._sum.settledPaise ?? 0]));
    const cod = new Map(remittances.map((r) => [r.utr!.toUpperCase(), r]));
    const paid = new Map(payouts.map((p) => [p.utr!.toUpperCase(), p]));
    let matched = 0;
    const now = new Date();
    for (const line of open) {
      let kind: string | null = null;
      let ref: string | null = null;
      for (const t of this.tokens(line)) {
        if (line.creditPaise > 0 && settled.get(t) === line.creditPaise) {
          kind = 'SETTLEMENT';
          ref = `Gateway settlement ${t}`;
        } else if (line.creditPaise > 0 && cod.get(t)?.amountPaise === line.creditPaise) {
          kind = 'COD';
          ref = `COD from ${cod.get(t)!.vendorName}`;
        } else if (line.debitPaise > 0 && paid.get(t)?.netPaise === line.debitPaise) {
          const p = paid.get(t)!;
          kind = 'PAYOUT';
          ref = `${p.run.runNumber} · ${p.vendorName}`;
        }
        if (kind) break;
      }
      if (!kind) continue;
      await this.prisma.bankStatementLine.update({
        where: { id: line.id },
        data: { matchKind: kind, matchRef: ref!.slice(0, 80), matchedAt: now },
      });
      matched += 1;
    }
    return matched;
  }

  async lines(query: BankLineQuery) {
    const q = query.q?.trim();
    const where: Prisma.BankStatementLineWhereInput = {
      ...(query.view === 'matched'
        ? { matchKind: { not: null } }
        : query.view === 'unmatched'
          ? { matchKind: null }
          : {}),
      ...(query.from || query.to
        ? {
            txnOn: {
              ...(query.from ? { gte: new Date(`${query.from}T00:00:00.000Z`) } : {}),
              ...(query.to ? { lte: new Date(`${query.to}T00:00:00.000Z`) } : {}),
            },
          }
        : {}),
      ...(q
        ? {
            OR: [
              { narration: { contains: q, mode: 'insensitive' } },
              { reference: { contains: q.toUpperCase() } },
              { matchRef: { contains: q, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [rows, total, sums, last] = await Promise.all([
      this.prisma.bankStatementLine.findMany({
        where,
        orderBy: [{ txnOn: 'desc' }, { importedAt: 'desc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.prisma.bankStatementLine.count({ where }),
      this.prisma.bankStatementLine.groupBy({
        by: ['matchKind'],
        _count: { _all: true },
        _sum: { creditPaise: true, debitPaise: true },
      }),
      this.prisma.bankStatementLine.findFirst({
        orderBy: { importedAt: 'desc' },
        select: { importedAt: true, statementName: true },
      }),
    ]);
    const unmatched = sums.find((s) => s.matchKind === null);
    return {
      ...toPage(rows, total, query.page, query.pageSize),
      summary: {
        lines: sums.reduce((t, s) => t + s._count._all, 0),
        matched: sums.filter((s) => s.matchKind !== null).reduce((t, s) => t + s._count._all, 0),
        unmatched: unmatched?._count._all ?? 0,
        unmatchedCreditPaise: unmatched?._sum.creditPaise ?? 0,
        unmatchedDebitPaise: unmatched?._sum.debitPaise ?? 0,
        lastImport: last,
      },
    };
  }

  async matchLine(id: string, dto: MatchBankLineDto, actor: Actor) {
    const line = await this.prisma.bankStatementLine.findUnique({ where: { id } });
    if (!line) throw new NotFoundException('Statement line not found');
    if (line.matchKind === 'WRITE_OFF')
      throw new BadRequestException('This line was written off with approval and can’t be changed');
    if (dto.action === 'MANUAL' && (!dto.note || dto.note.length < 3))
      throw new BadRequestException({ message: 'Say what this line is', field: 'note' });
    const updated = await this.prisma.bankStatementLine.update({
      where: { id },
      data:
        dto.action === 'CLEAR'
          ? { matchKind: null, matchRef: null, matchNote: null, matchedAt: null }
          : {
              matchKind: 'MANUAL',
              matchRef: 'Matched by hand',
              matchNote: dto.note!,
              matchedAt: new Date(),
            },
    });
    await this.audit.log(actor, {
      action: dto.action === 'CLEAR' ? 'bank_line.unmatch' : 'bank_line.match',
      entity: 'bank_statement',
      entityId: id,
      summary: `${dayString(line.txnOn)} ${line.narration.slice(0, 60)}`,
      reason: dto.note,
    });
    return updated;
  }
}
