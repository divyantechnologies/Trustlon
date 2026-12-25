import {
  BadRequestException,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { OnEvent } from '@nestjs/event-emitter';
import {
  ChargebackStatus,
  CodRemittanceMethod,
  PaymentMethod,
  PaymentStatus,
  PayoutRunStatus,
} from '@prisma/client';
import { randomBytes } from 'crypto';
import type { Env } from '../../../config/env';
import { PrismaService } from '../../../infrastructure/database/prisma.service';
import { Actor, AuditService } from '../../../common/admin/audit.service';
import { Encryption } from '../../../infrastructure/security/security.module';
import { RAZORPAY_FINANCE_EVENT } from '../../orders/services/payments.service';
import { FinanceOpsService } from '../../finance/services/finance-ops.service';
import { addDays, istDayStart, istToday } from '../../../common/dto/admin-shared.dto';
import { CodBankService } from '../../finance/services/cod-bank.service';
import { UpdateAutomationDto } from '../dto/admin-support-ops.dto';
import { PayoutsService } from '../../finance/services/payouts.service';
import { PAYOUT_RUN_APPROVED, SYSTEM_ACTOR } from '../helpers/system-actor';

export const AUTOMATION_JOBS = ['settlements', 'bank', 'payout-run', 'payouts-send'] as const;
export type AutomationJob = (typeof AUTOMATION_JOBS)[number];

const TICK_MS = 15 * 60_000;
/** Settlement and bank sync run this often. */
const SYNC_EVERY_MS = 6 * 3_600_000;
/** A scheduled payout run is prepared after this IST hour. */
const PAYOUT_RUN_HOUR = 10;
/** Days looked back on each sync; rows already there are skipped. */
const SYNC_DAYS = 3;

const IST_MS = 330 * 60_000;
const istDate = (unixSeconds: number) =>
  new Date(unixSeconds * 1000 + IST_MS).toISOString().slice(0, 10);

interface RazorpayEvent {
  event?: string;
  payload?: Record<string, { entity?: Record<string, unknown> } | undefined>;
}

/**
 * Finance automation (Support and Finance Ops › Automation). Keeps the finance pages filled
 * without uploads:
 * - gateway settlements pulled from Razorpay's settlement report API;
 * - the bank statement pulled from the RazorpayX current account, then matched by UTR;
 * - a COD remittance recorded when a bank credit carries a partner's Trustlon ID;
 * - a payout run prepared on the chosen weekday (a finance controller still approves it);
 * - each approved partner payout sent through RazorpayX, its UTR filled in by webhook;
 * - chargebacks opened and closed from Razorpay dispute webhooks.
 * With PAYMENT_MODE=mock the same jobs run against simulated data, for local testing.
 */
@Injectable()
export class FinanceAutomationService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('FinanceAutomation');
  private timer?: ReturnType<typeof setInterval>;
  private first?: ReturnType<typeof setTimeout>;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService<Env, true>,
    private readonly encryption: Encryption,
    private readonly audit: AuditService,
    private readonly financeOps: FinanceOpsService,
    private readonly codBank: CodBankService,
    private readonly payouts: PayoutsService,
  ) {}

  onModuleInit() {
    if (
      this.config.get('FINANCE_AUTOMATION', { infer: true }) === 'off' ||
      this.config.get('NODE_ENV', { infer: true }) === 'test'
    )
      return;
    this.first = setTimeout(() => void this.tick(), 60_000);
    this.timer = setInterval(() => void this.tick(), TICK_MS);
  }

  onModuleDestroy() {
    if (this.first) clearTimeout(this.first);
    if (this.timer) clearInterval(this.timer);
  }

  private live() {
    return this.config.get('PAYMENT_MODE', { infer: true }) === 'razorpay';
  }

  /* Settings and status */

  settings() {
    return this.prisma.financeAutomation.upsert({
      where: { id: 'default' },
      create: { id: 'default' },
      update: {},
    });
  }

  async updateSettings(dto: UpdateAutomationDto, actor: Actor) {
    const before = await this.settings();
    const after = await this.prisma.financeAutomation.update({
      where: { id: 'default' },
      data: { ...dto, updatedById: actor.id },
    });
    await this.audit.log(actor, {
      action: 'finance_automation.update',
      entity: 'finance_automation',
      entityId: 'default',
      summary: 'Finance automation settings',
      before,
      after,
    });
    return this.status();
  }

  async status() {
    const [settings, recent] = await Promise.all([
      this.settings(),
      this.prisma.automationRun.findMany({ orderBy: { startedAt: 'desc' }, take: 30 }),
    ]);
    const last = Object.fromEntries(
      AUTOMATION_JOBS.map((job) => [job, recent.find((r) => r.job === job) ?? null]),
    );
    return {
      mode: this.live() ? 'live' : 'test',
      scheduler: this.config.get('FINANCE_AUTOMATION', { infer: true }),
      provider: {
        razorpayKeys: Boolean(
          this.config.get('RAZORPAY_KEY_ID', { infer: true }) &&
            this.config.get('RAZORPAY_KEY_SECRET', { infer: true }),
        ),
        webhookSecret: Boolean(this.config.get('RAZORPAY_WEBHOOK_SECRET', { infer: true })),
        payoutAccount: Boolean(this.config.get('RAZORPAYX_ACCOUNT_NUMBER', { infer: true })),
      },
      settings,
      last,
      recent,
      schedule: { syncEveryHours: SYNC_EVERY_MS / 3_600_000, payoutRunHourIst: PAYOUT_RUN_HOUR },
    };
  }

  /* Scheduler */

  private running = false;

  private async tick() {
    if (this.running) return;
    this.running = true;
    try {
      const settings = await this.settings();
      if (settings.settlementSync && (await this.due('settlements', SYNC_EVERY_MS)))
        await this.run('settlements', 'SCHEDULE');
      if (settings.bankSync && (await this.due('bank', SYNC_EVERY_MS)))
        await this.run('bank', 'SCHEDULE');
      if (settings.autoPayoutRun && (await this.payoutRunDue(settings.payoutWeekday)))
        await this.run('payout-run', 'SCHEDULE');
    } catch (error) {
      this.logger.error(`Finance automation tick failed: ${(error as Error).message}`);
    } finally {
      this.running = false;
    }
  }

  private async due(job: AutomationJob, everyMs: number) {
    // Any recent run, including one still running on another API instance, counts.
    const last = await this.prisma.automationRun.findFirst({
      where: { job, trigger: { in: ['SCHEDULE', 'MANUAL'] } },
      orderBy: { startedAt: 'desc' },
      select: { startedAt: true },
    });
    return !last || Date.now() - last.startedAt.getTime() >= everyMs;
  }

  private async payoutRunDue(weekday: number) {
    const now = new Date(Date.now() + IST_MS);
    const isoDay = now.getUTCDay() === 0 ? 7 : now.getUTCDay();
    if (isoDay !== weekday || now.getUTCHours() < PAYOUT_RUN_HOUR) return false;
    const done = await this.prisma.automationRun.findFirst({
      where: { job: 'payout-run', trigger: 'SCHEDULE', startedAt: { gte: istDayStart(istToday()) } },
    });
    return !done;
  }

  /** Runs one job now and records it. Used by the scheduler, "Run now" and webhooks. */
  async run(job: AutomationJob, trigger: 'SCHEDULE' | 'MANUAL' | 'WEBHOOK' | 'APPROVAL', runId?: string) {
    const busy = await this.prisma.automationRun.findFirst({
      where: { job, status: 'RUNNING', startedAt: { gte: new Date(Date.now() - 30 * 60_000) } },
      select: { id: true },
    });
    if (busy) throw new BadRequestException('This job is already running; try again in a few minutes');
    const record = await this.prisma.automationRun.create({
      data: { job, trigger, status: 'RUNNING' },
    });
    let status = 'OK';
    let summary: string;
    try {
      summary =
        job === 'settlements'
          ? await this.syncSettlements()
          : job === 'bank'
            ? await this.syncBank()
            : job === 'payout-run'
              ? await this.prepareRun()
              : await this.sendPayouts(runId);
      if (summary.startsWith('Skipped')) status = 'SKIPPED';
    } catch (error) {
      status = 'FAILED';
      summary = (error as Error).message || 'Failed';
      this.logger.warn(`${job} failed: ${summary}`);
    }
    return this.prisma.automationRun.update({
      where: { id: record.id },
      data: { status, summary: summary.slice(0, 500), finishedAt: new Date() },
    });
  }

  /* Razorpay client */

  private async razorpay<T>(path: string, init?: { method?: string; body?: object; idempotencyKey?: string }) {
    const id = this.config.get('RAZORPAY_KEY_ID', { infer: true });
    const secret = this.config.get('RAZORPAY_KEY_SECRET', { infer: true });
    if (!id || !secret)
      throw new ServiceUnavailableException('Add RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET to the API settings');
    const response = await fetch(`https://api.razorpay.com/v1/${path}`, {
      method: init?.method ?? 'GET',
      signal: AbortSignal.timeout(20_000),
      headers: {
        Authorization: `Basic ${Buffer.from(`${id}:${secret}`).toString('base64')}`,
        'Content-Type': 'application/json',
        ...(init?.idempotencyKey ? { 'X-Payout-Idempotency': init.idempotencyKey } : {}),
      },
      body: init?.body ? JSON.stringify(init.body) : undefined,
    });
    const json = (await response.json().catch(() => ({}))) as T & {
      error?: { description?: string };
    };
    if (!response.ok)
      throw new ServiceUnavailableException(
        `Razorpay: ${json.error?.description ?? `HTTP ${response.status}`}`,
      );
    return json;
  }

  /* Job: gateway settlements */

  private async syncSettlements(): Promise<string> {
    const today = istToday();
    const rows: Array<{
      paymentId: string;
      amountPaise: number;
      feePaise: number;
      taxPaise: number;
      utr?: string;
      settledOn?: string;
    }> = [];
    if (this.live()) {
      for (let back = SYNC_DAYS - 1; back >= 0; back--) {
        const day = addDays(today, -back);
        for (let skip = 0; skip < 20_000; skip += 1000) {
          const page = await this.razorpay<{
            items?: Array<{
              entity_id: string;
              type: string;
              amount: number;
              fee: number;
              tax: number;
              settlement_utr?: string;
              settled_at?: number;
            }>;
          }>(
            `settlements/recon/combined?year=${day.slice(0, 4)}&month=${Number(day.slice(5, 7))}&day=${Number(day.slice(8))}&count=1000&skip=${skip}`,
          );
          const items = page.items ?? [];
          for (const i of items.filter((x) => x.type === 'payment' && /^pay_/.test(x.entity_id)))
            rows.push({
              paymentId: i.entity_id,
              amountPaise: i.amount,
              // Razorpay's fee includes the GST on it; we keep them apart.
              feePaise: Math.max(0, i.fee - i.tax),
              taxPaise: i.tax,
              utr: i.settlement_utr || undefined,
              settledOn: i.settled_at ? istDate(i.settled_at) : day,
            });
          if (items.length < 1000) break;
        }
      }
    } else {
      // Test mode: online orders paid two or more days ago settle with a 2% fee and 18% GST on it.
      const orders = await this.prisma.order.findMany({
        where: {
          paymentMethod: { not: PaymentMethod.COD },
          paymentStatus: { in: [PaymentStatus.PAID, PaymentStatus.PARTIALLY_REFUNDED, PaymentStatus.REFUNDED] },
          placedAt: { lte: new Date(Date.now() - 2 * 86_400_000), gte: new Date(Date.now() - 60 * 86_400_000) },
        },
        select: { placedAt: true, razorpayPaymentId: true, paymentReference: true, totalPaise: true, walletUsedPaise: true },
        take: 5000,
      });
      const ids = orders.map((o) => o.razorpayPaymentId ?? o.paymentReference).filter((x): x is string => Boolean(x));
      const have = new Set(
        (await this.prisma.gatewaySettlement.findMany({ where: { paymentId: { in: ids } }, select: { paymentId: true } })).map(
          (s) => s.paymentId,
        ),
      );
      for (const o of orders) {
        const paymentId = o.razorpayPaymentId ?? o.paymentReference;
        if (!paymentId || have.has(paymentId)) continue;
        const amount = o.totalPaise - o.walletUsedPaise;
        const fee = Math.round(amount * 0.02);
        const settledOn = addDays(istToday(new Date(o.placedAt)), 2);
        rows.push({
          paymentId,
          amountPaise: amount,
          feePaise: fee,
          taxPaise: Math.round(fee * 0.18),
          utr: `MOCKSETL${settledOn.replace(/-/g, '')}`,
          settledOn,
        });
      }
    }
    if (!rows.length) return 'Skipped: no new settlements';
    let added = 0;
    let updated = 0;
    for (let i = 0; i < rows.length; i += 500) {
      const result = (await this.financeOps.importSettlements(
        { batchName: `${this.live() ? 'Razorpay' : 'Test'} settlements ${today}`, rows: rows.slice(i, i + 500) },
        SYSTEM_ACTOR,
      )) as { added: number; updated: number };
      added += result.added;
      updated += result.updated;
    }
    const matched = await this.codBank.autoMatch();
    return `${added} settlements added, ${updated} updated; ${matched} bank lines matched`;
  }

  /* Job: bank statement */

  private async syncBank(): Promise<string> {
    const lines: Array<{ txnOn: string; narration: string; reference?: string; creditPaise: number; debitPaise: number }> = [];
    if (this.live()) {
      const account = this.config.get('RAZORPAYX_ACCOUNT_NUMBER', { infer: true });
      if (!account) throw new ServiceUnavailableException('Add RAZORPAYX_ACCOUNT_NUMBER to the API settings');
      const from = Math.floor(istDayStart(addDays(istToday(), -SYNC_DAYS)).getTime() / 1000);
      const to = Math.floor(Date.now() / 1000);
      for (let skip = 0; skip < 10_000; skip += 100) {
        const page = await this.razorpay<{
          items?: Array<{
            id: string;
            type?: string;
            credit?: number;
            debit?: number;
            created_at: number;
            source?: { id?: string; utr?: string; entity?: string; narration?: string; notes?: Record<string, string> };
          }>;
        }>(`transactions?account_number=${encodeURIComponent(account)}&from=${from}&to=${to}&count=100&skip=${skip}`);
        const items = page.items ?? [];
        for (const t of items)
          lines.push({
            txnOn: istDate(t.created_at),
            narration:
              [t.source?.narration, t.type, t.source?.entity, ...Object.values(t.source?.notes ?? {})]
                .filter(Boolean)
                .join(' ')
                .slice(0, 300) || 'Bank transaction',
            reference: (t.source?.utr ?? t.source?.id ?? t.id).slice(0, 60),
            creditPaise: t.credit ?? 0,
            debitPaise: t.debit ?? 0,
          });
        if (items.length < 100) break;
      }
    } else {
      // Test mode: one credit per settlement UTR and one debit per paid partner payout.
      const since = new Date(Date.now() - 60 * 86_400_000);
      const settled = await this.prisma.gatewaySettlement.groupBy({
        by: ['utr'],
        where: { utr: { not: null }, settledAt: { gte: since } },
        _sum: { settledPaise: true },
        _max: { settledAt: true },
      });
      for (const s of settled)
        lines.push({
          txnOn: istToday(s._max.settledAt ?? new Date()),
          narration: `RAZORPAY SETTLEMENT ${s.utr}`,
          reference: s.utr!,
          creditPaise: s._sum.settledPaise ?? 0,
          debitPaise: 0,
        });
      const paid = await this.prisma.payoutLine.findMany({
        where: { utr: { not: null }, paidAt: { gte: since } },
        select: { utr: true, netPaise: true, vendorName: true, paidAt: true },
      });
      for (const p of paid)
        if (p.netPaise > 0)
          lines.push({
            txnOn: istToday(p.paidAt ?? new Date()),
            narration: `NEFT PAYOUT ${p.vendorName} ${p.utr}`.slice(0, 300),
            reference: p.utr!,
            creditPaise: 0,
            debitPaise: p.netPaise,
          });
    }
    const usable = lines.filter((l) => l.creditPaise > 0 || l.debitPaise > 0);
    let added = 0;
    if (usable.length) {
      for (let i = 0; i < usable.length; i += 500) {
        const result = await this.codBank.importStatement(
          { statementName: `${this.live() ? 'RazorpayX' : 'Test'} statement ${istToday()}`, lines: usable.slice(i, i + 500) },
          SYSTEM_ACTOR,
        );
        added += result.added;
      }
    }
    const settings = await this.settings();
    const cod = settings.codIdMatch ? await this.matchCodByTrustlonId() : 0;
    const matched = await this.codBank.autoMatch();
    if (!added && !cod && !matched) return 'Skipped: no new bank lines';
    return `${added} bank lines added; ${cod} COD remittances recorded from Trustlon IDs; ${matched} lines matched`;
  }

  /** A bank credit whose narration carries a partner's Trustlon ID (TLP…) is that partner's COD payment. */
  private async matchCodByTrustlonId(): Promise<number> {
    const lines = await this.prisma.bankStatementLine.findMany({
      where: { matchKind: null, creditPaise: { gt: 0 }, narration: { contains: 'TLP', mode: 'insensitive' } },
      take: 500,
    });
    let recorded = 0;
    for (const line of lines) {
      const id = /TLP\d{3,}/i.exec(line.narration)?.[0]?.toUpperCase();
      if (!id) continue;
      const org = await this.prisma.organization.findFirst({
        where: { trustlonId: id, vendorId: { not: null } },
        select: { vendorId: true, name: true },
      });
      if (!org?.vendorId) continue;
      const utr = (line.reference ?? `BANK${line.id.replace(/-/g, '').slice(0, 12)}`).toUpperCase().slice(0, 40);
      if (await this.prisma.codRemittance.findFirst({ where: { utr }, select: { id: true } })) continue;
      await this.prisma.codRemittance.create({
        data: {
          vendorId: org.vendorId,
          vendorName: org.name.slice(0, 120),
          amountPaise: line.creditPaise,
          method: CodRemittanceMethod.BANK_TRANSFER,
          utr,
          receivedOn: line.txnOn,
          note: `Recorded from the bank statement (${id})`,
        },
      });
      // Match it to the line straight away, whatever reference the bank used.
      await this.prisma.bankStatementLine.update({
        where: { id: line.id },
        data: { matchKind: 'COD', matchRef: `COD from ${org.name}`.slice(0, 80), matchedAt: new Date() },
      });
      recorded++;
    }
    return recorded;
  }

  /* Job: scheduled payout run */

  private async prepareRun(): Promise<string> {
    try {
      const run = await this.payouts.createRun(
        { cutoff: istToday(), note: 'Prepared automatically on the payout day' },
        SYSTEM_ACTOR,
      );
      return `Run ${run.runNumber} prepared: ${run.partners} partners, ₹${(run.netPaise / 100).toLocaleString('en-IN')}; ${
        run.status === PayoutRunStatus.PENDING_APPROVAL ? 'waiting for a finance controller' : 'approved'
      }`;
    } catch (error) {
      if (error instanceof BadRequestException) return `Skipped: ${error.message}`;
      throw error;
    }
  }

  /* Job: send approved payouts */

  @OnEvent(PAYOUT_RUN_APPROVED, { async: true })
  async onRunApproved({ runId }: { runId: string }) {
    try {
      const settings = await this.settings();
      if (settings.autoSendPayouts) await this.run('payouts-send', 'APPROVAL', runId);
    } catch (error) {
      this.logger.warn(`Sending payouts for run ${runId} failed: ${(error as Error).message}`);
    }
  }

  private async sendPayouts(runId?: string): Promise<string> {
    const runs = await this.prisma.payoutRun.findMany({
      where: { status: PayoutRunStatus.APPROVED, ...(runId ? { id: runId } : {}) },
      select: { id: true, runNumber: true },
    });
    if (!runs.length) return 'Skipped: no approved run waiting to be paid';
    const lines = await this.prisma.payoutLine.findMany({
      where: {
        runId: { in: runs.map((r) => r.id) },
        utr: null,
        OR: [{ transferStatus: null }, { transferStatus: 'FAILED' }],
      },
    });
    if (!lines.length) return 'Skipped: every transfer is already sent';
    let sent = 0;
    let failed = 0;
    for (const line of lines) {
      try {
        if (this.live()) {
          const account = this.config.get('RAZORPAYX_ACCOUNT_NUMBER', { infer: true });
          if (!account) throw new Error('Add RAZORPAYX_ACCOUNT_NUMBER to the API settings');
          const kyc = await this.prisma.vendorKyc.findUnique({
            where: { vendorId: line.vendorId },
            select: { bankAccountEnc: true, ifsc: true, pennyDropName: true, pennyDropCheck: true },
          });
          if (!kyc?.bankAccountEnc || !kyc.ifsc || kyc.pennyDropCheck !== 'PASSED')
            throw new Error('No verified bank account on the partner’s KYC');
          const payout = await this.razorpay<{ id: string; status: string }>('payouts', {
            method: 'POST',
            idempotencyKey: line.id,
            body: {
              account_number: account,
              amount: line.netPaise,
              currency: 'INR',
              mode: line.netPaise > 50_000_000 ? 'RTGS' : 'IMPS',
              purpose: 'vendor bill',
              queue_if_low_balance: true,
              reference_id: line.id,
              narration: 'Trustlon payout',
              fund_account: {
                account_type: 'bank_account',
                bank_account: {
                  name: (kyc.pennyDropName ?? line.vendorName).slice(0, 120),
                  ifsc: kyc.ifsc,
                  account_number: this.encryption.decrypt(kyc.bankAccountEnc),
                },
                contact: { name: line.vendorName.slice(0, 120), type: 'vendor', reference_id: line.vendorId },
              },
            },
          });
          await this.payouts.setTransfer(line.id, { providerPayoutId: payout.id, transferStatus: 'PROCESSING' });
        } else {
          // Test mode: the transfer goes through at once with a made-up UTR.
          const utr = `MOCKPAY${randomBytes(5).toString('hex').toUpperCase()}`;
          await this.payouts.setTransfer(line.id, { transferStatus: 'PAID' });
          await this.payouts.markLinePaid(line.runId, line.id, { utr }, SYSTEM_ACTOR);
        }
        sent++;
      } catch (error) {
        failed++;
        await this.payouts.setTransfer(line.id, {
          transferStatus: 'FAILED',
          transferError: (error as Error).message.slice(0, 300),
        });
      }
    }
    return `${sent} transfers ${this.live() ? 'sent to RazorpayX' : 'paid (test mode)'}${failed ? `, ${failed} failed` : ''}`;
  }

  /* Razorpay webhooks: settlements, payouts, disputes */

  @OnEvent(RAZORPAY_FINANCE_EVENT, { async: true })
  async onRazorpay(event: RazorpayEvent) {
    const name = event.event ?? '';
    try {
      if (name === 'settlement.processed') {
        await this.run('settlements', 'WEBHOOK');
        return;
      }
      if (name.startsWith('payout.')) {
        const p = event.payload?.payout?.entity as
          | { id?: string; reference_id?: string; utr?: string; status_details?: { description?: string }; failure_reason?: string }
          | undefined;
        if (!p?.id) return;
        const line = await this.prisma.payoutLine.findFirst({
          where: { OR: [{ providerPayoutId: p.id }, ...(p.reference_id ? [{ id: p.reference_id }] : [])] },
        });
        if (!line) return;
        if (name === 'payout.processed' && p.utr && !line.utr) {
          await this.payouts.setTransfer(line.id, { providerPayoutId: p.id, transferStatus: 'PAID' });
          await this.payouts.markLinePaid(line.runId, line.id, { utr: p.utr.toUpperCase() }, SYSTEM_ACTOR);
        } else if (['payout.reversed', 'payout.failed', 'payout.rejected'].includes(name)) {
          await this.payouts.setTransfer(line.id, {
            providerPayoutId: p.id,
            transferStatus: 'FAILED',
            transferError: (p.status_details?.description ?? p.failure_reason ?? name).slice(0, 300),
          });
        } else if (!line.utr) {
          await this.payouts.setTransfer(line.id, { providerPayoutId: p.id, transferStatus: 'PROCESSING' });
        }
        return;
      }
      if (name.startsWith('payment.dispute.')) await this.onDispute(name, event);
    } catch (error) {
      this.logger.error(`Webhook ${name} failed: ${(error as Error).message}`);
    }
  }

  private async onDispute(name: string, event: RazorpayEvent) {
    const d = event.payload?.dispute?.entity as
      | { id?: string; payment_id?: string; amount?: number; reason_description?: string; reason_code?: string; respond_by?: number }
      | undefined;
    if (!d?.id || !d.payment_id) return;
    const existing = await this.prisma.chargeback.findUnique({ where: { disputeId: d.id } });
    const status =
      name === 'payment.dispute.won'
        ? ChargebackStatus.WON
        : name === 'payment.dispute.lost'
          ? ChargebackStatus.LOST
          : name === 'payment.dispute.under_review'
            ? ChargebackStatus.EVIDENCE_SUBMITTED
            : ChargebackStatus.OPEN;
    const closed = status === ChargebackStatus.WON || status === ChargebackStatus.LOST;
    if (existing) {
      await this.prisma.chargeback.update({
        where: { id: existing.id },
        data: { status, ...(closed ? { closedAt: new Date(), outcomeNote: `Razorpay: ${name.split('.').at(-1)}` } : {}) },
      });
    } else {
      const order = await this.prisma.order.findFirst({
        where: { OR: [{ razorpayPaymentId: d.payment_id }, { paymentReference: d.payment_id }] },
        select: { id: true, orderNumber: true },
      });
      await this.prisma.chargeback.create({
        data: {
          disputeId: d.id,
          paymentId: d.payment_id,
          orderId: order?.id ?? null,
          orderNumber: order?.orderNumber ?? null,
          amountPaise: d.amount ?? 0,
          reason: (d.reason_description ?? d.reason_code ?? 'Dispute raised with the bank').slice(0, 300),
          status,
          respondBy: d.respond_by ? new Date(`${istDate(d.respond_by)}T00:00:00.000Z`) : new Date(Date.now() + 7 * 86_400_000),
          ...(closed ? { closedAt: new Date() } : {}),
        },
      });
    }
    await this.prisma.automationRun.create({
      data: {
        job: 'webhook',
        trigger: 'WEBHOOK',
        status: 'OK',
        summary: `${name} for ${d.payment_id}`,
        finishedAt: new Date(),
      },
    });
  }
}
