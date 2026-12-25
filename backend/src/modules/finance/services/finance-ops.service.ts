import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  OrgType,
  PaymentMethod,
  PaymentStatus,
  PlatformInvoiceStatus,
  Prisma,
} from '@prisma/client';
import { PrismaService } from '../../../infrastructure/database/prisma.service';
import { Actor, AuditService } from '../../../common/admin/audit.service';
import { toCsv } from '../../../utils/csv';
import { toPage } from '../../../utils/pagination';
import { SiteSettingsService } from '../../site/services/site-settings.service';
import { addDays, istDayStart, istToday, resolveRange } from '../../../common/dto/admin-shared.dto';
import {
  GenerateInvoicesDto,
  ImportSettlementsDto,
  InvoicePaidDto,
  InvoiceQuery,
  ReconciliationQuery,
  ReconView,
  VoidInvoiceDto,
} from '../../platform/dto/operations.dto';

/** A paid online order the gateway hasn't settled after this many days needs a look. */
const SETTLEMENT_DAYS = 3;
const GST_RATE = 0.18;
const DAY = 86_400_000;

type ReconStatus = Exclude<ReconView, 'all'> | 'pending';

interface ReconRow {
  status: ReconStatus;
  paymentId: string | null;
  orderId: string | null;
  orderNumber: string | null;
  placedAt: Date | null;
  method: string | null;
  expectedPaise: number | null;
  settledAmountPaise: number | null;
  feePaise: number | null;
  taxPaise: number | null;
  settledPaise: number | null;
  differencePaise: number | null;
  utr: string | null;
  settledAt: Date | null;
}

export interface InvoiceLine {
  label: string;
  amountPaise: number;
}

/** Gateway reconciliation and Trustlon's own invoices to brands and partners (Finance). */
@Injectable()
export class FinanceOpsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly site: SiteSettingsService,
  ) {}

  /* Gateway reconciliation */

  async reconciliation(query: ReconciliationQuery) {
    const range = resolveRange(query, 93);
    const orders = await this.prisma.order.findMany({
      where: {
        placedAt: { gte: range.start, lt: range.end },
        paymentMethod: { not: PaymentMethod.COD },
        paymentStatus: {
          in: [PaymentStatus.PAID, PaymentStatus.PARTIALLY_REFUNDED, PaymentStatus.REFUNDED],
        },
      },
      orderBy: { placedAt: 'desc' },
      take: 10_000,
      select: {
        id: true,
        orderNumber: true,
        placedAt: true,
        paymentMethod: true,
        razorpayPaymentId: true,
        paymentReference: true,
        totalPaise: true,
        walletUsedPaise: true,
      },
    });
    const paymentIds = orders
      .map((o) => o.razorpayPaymentId ?? o.paymentReference)
      .filter((p): p is string => Boolean(p));
    const [settled, unknown] = await Promise.all([
      this.prisma.gatewaySettlement.findMany({ where: { paymentId: { in: paymentIds } } }),
      this.prisma.gatewaySettlement.findMany({
        where: { settledAt: { gte: range.start, lt: range.end }, paymentId: { notIn: paymentIds } },
        take: 2000,
      }),
    ]);
    // A settlement row for a payment of an order outside this period isn't "unknown".
    const elsewhere = new Set(
      (
        await this.prisma.order.findMany({
          where: {
            OR: [
              { razorpayPaymentId: { in: unknown.map((u) => u.paymentId) } },
              { paymentReference: { in: unknown.map((u) => u.paymentId) } },
            ],
          },
          select: { razorpayPaymentId: true, paymentReference: true },
        })
      ).flatMap((o) => [o.razorpayPaymentId, o.paymentReference]),
    );
    const byPayment = new Map(settled.map((s) => [s.paymentId, s]));
    const cutoff = Date.now() - SETTLEMENT_DAYS * DAY;
    const rows: ReconRow[] = orders.map((o) => {
      const paymentId = o.razorpayPaymentId ?? o.paymentReference;
      const s = paymentId ? byPayment.get(paymentId) : undefined;
      const expected = o.totalPaise - o.walletUsedPaise;
      const status: ReconStatus = s
        ? s.amountPaise === expected
          ? 'matched'
          : 'mismatch'
        : o.placedAt.getTime() < cutoff
          ? 'not_settled'
          : 'pending';
      return {
        status,
        paymentId,
        orderId: o.id,
        orderNumber: o.orderNumber,
        placedAt: o.placedAt,
        method: o.paymentMethod,
        expectedPaise: expected,
        settledAmountPaise: s?.amountPaise ?? null,
        feePaise: s?.feePaise ?? null,
        taxPaise: s?.taxPaise ?? null,
        settledPaise: s?.settledPaise ?? null,
        differencePaise: s ? s.amountPaise - expected : null,
        utr: s?.utr ?? null,
        settledAt: s?.settledAt ?? null,
      };
    });
    for (const u of unknown) {
      if (elsewhere.has(u.paymentId)) continue;
      rows.push({
        status: 'unknown',
        paymentId: u.paymentId,
        orderId: null,
        orderNumber: null,
        placedAt: null,
        method: null,
        expectedPaise: null,
        settledAmountPaise: u.amountPaise,
        feePaise: u.feePaise,
        taxPaise: u.taxPaise,
        settledPaise: u.settledPaise,
        differencePaise: null,
        utr: u.utr,
        settledAt: u.settledAt,
      });
    }
    const count = (status: ReconStatus) => rows.filter((r) => r.status === status).length;
    const summary = {
      payments: orders.length,
      expectedPaise: rows.reduce((t, r) => t + (r.expectedPaise ?? 0), 0),
      settledPaise: rows.reduce((t, r) => t + (r.settledPaise ?? 0), 0),
      feesPaise: rows.reduce((t, r) => t + (r.feePaise ?? 0) + (r.taxPaise ?? 0), 0),
      matched: count('matched'),
      mismatch: count('mismatch'),
      notSettled: count('not_settled'),
      pending: count('pending'),
      unknown: count('unknown'),
      /** Money not yet tied to the gateway: amount differences plus payments not settled in time. */
      unreconciledPaise: rows.reduce(
        (t, r) =>
          t +
          (r.status === 'mismatch'
            ? Math.abs(r.differencePaise ?? 0)
            : r.status === 'not_settled'
              ? (r.expectedPaise ?? 0)
              : 0),
        0,
      ),
      lastImport:
        (await this.prisma.gatewaySettlement.findFirst({
          orderBy: { importedAt: 'desc' },
          select: { importedAt: true, batchName: true },
        })) ?? null,
    };
    const filtered = query.view === 'all' ? rows : rows.filter((r) => r.status === query.view);
    if (query.format === 'csv')
      return toCsv(
        [
          'Status',
          'Payment ID',
          'Order',
          'Placed',
          'Method',
          'Expected (Rs)',
          'Settled amount (Rs)',
          'Fee (Rs)',
          'Tax (Rs)',
          'Net settled (Rs)',
          'Difference (Rs)',
          'UTR',
          'Settled on',
        ],
        filtered.map((r) => [
          r.status,
          r.paymentId,
          r.orderNumber,
          r.placedAt?.toISOString() ?? '',
          r.method,
          rupees(r.expectedPaise),
          rupees(r.settledAmountPaise),
          rupees(r.feePaise),
          rupees(r.taxPaise),
          rupees(r.settledPaise),
          rupees(r.differencePaise),
          r.utr,
          r.settledAt?.toISOString().slice(0, 10) ?? '',
        ]),
      );
    const page = filtered.slice((query.page - 1) * query.pageSize, query.page * query.pageSize);
    return {
      range: { from: range.from, to: range.to },
      summary,
      ...toPage(page, filtered.length, query.page, query.pageSize),
    };
  }

  /** Adds or updates rows from the gateway's settlement report. */
  async importSettlements(dto: ImportSettlementsDto, actor: Actor) {
    if (!dto.rows.length) throw new BadRequestException('The file has no rows');
    let added = 0;
    let updated = 0;
    await this.prisma.$transaction(
      async (tx) => {
        const existing = new Set(
          (
            await tx.gatewaySettlement.findMany({
              where: { paymentId: { in: dto.rows.map((r) => r.paymentId) } },
              select: { paymentId: true },
            })
          ).map((r) => r.paymentId),
        );
        for (const r of dto.rows) {
          const data = {
            amountPaise: r.amountPaise,
            feePaise: r.feePaise,
            taxPaise: r.taxPaise,
            settledPaise: r.amountPaise - r.feePaise - r.taxPaise,
            utr: r.utr || null,
            settledAt: r.settledOn ? istDayStart(r.settledOn) : null,
            batchName: dto.batchName ?? null,
            importedById: actor.id,
            importedAt: new Date(),
          };
          await tx.gatewaySettlement.upsert({
            where: { paymentId: r.paymentId },
            create: { paymentId: r.paymentId, ...data },
            update: data,
          });
          if (existing.has(r.paymentId)) updated++;
          else added++;
        }
        await this.audit.log(
          actor,
          {
            action: 'gateway_settlement.import',
            entity: 'gateway_settlement',
            summary: `${dto.batchName ?? 'Settlement report'}: ${added} added, ${updated} updated`,
          },
          tx,
        );
      },
      { timeout: 60_000 },
    );
    return { added, updated };
  }

  /* Platform invoices */

  async invoices(query: InvoiceQuery) {
    const q = query.q?.trim();
    const where: Prisma.PlatformInvoiceWhereInput = {
      ...(query.period ? { period: query.period } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(q
        ? {
            OR: [
              { invoiceNumber: { contains: q.toUpperCase() } },
              { organization: { trustlonId: q.replace(/[\s-]/g, '').toUpperCase() } },
              { organization: { name: { contains: q, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };
    const csv = query.format === 'csv';
    const [rows, total, sums] = await Promise.all([
      this.prisma.platformInvoice.findMany({
        where,
        orderBy: [{ period: 'desc' }, { invoiceNumber: 'asc' }],
        skip: csv ? 0 : (query.page - 1) * query.pageSize,
        take: csv ? 10_000 : query.pageSize,
        include: {
          organization: {
            select: {
              id: true,
              name: true,
              trustlonId: true,
              orgType: true,
              gstin: true,
              legalName: true,
            },
          },
        },
      }),
      this.prisma.platformInvoice.count({ where }),
      this.prisma.platformInvoice.groupBy({
        by: ['status'],
        where,
        _sum: { totalPaise: true },
        _count: { _all: true },
      }),
    ]);
    if (csv)
      return toCsv(
        [
          'Invoice',
          'Period',
          'Organization',
          'Trustlon ID',
          'GSTIN',
          'Subtotal (Rs)',
          'GST (Rs)',
          'Total (Rs)',
          'Status',
          'Issued',
          'Due',
          'Paid',
          'Reference',
        ],
        rows.map((r) => [
          r.invoiceNumber,
          r.period,
          r.organization.legalName ?? r.organization.name,
          r.organization.trustlonId,
          r.organization.gstin,
          rupees(r.subtotalPaise),
          rupees(r.gstPaise),
          rupees(r.totalPaise),
          r.status,
          r.issuedAt.toISOString().slice(0, 10),
          r.dueOn.toISOString().slice(0, 10),
          r.paidAt?.toISOString().slice(0, 10) ?? '',
          r.paymentReference,
        ]),
      );
    return {
      ...toPage(rows, total, query.page, query.pageSize),
      totals: Object.fromEntries(
        sums.map((s) => [s.status, { count: s._count._all, totalPaise: s._sum.totalPaise ?? 0 }]),
      ),
    };
  }

  /** Issues the month's invoices: plan fee for every subscriber, commission for partners. */
  async generate(dto: GenerateInvoicesDto, actor: Actor) {
    const { period } = dto;
    if (period > istToday().slice(0, 7))
      throw new BadRequestException('That month hasn’t started yet');
    const start = istDayStart(`${period}-01`);
    const [y, m] = period.split('-').map(Number);
    const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
    const end = istDayStart(`${next}-01`);
    const rules = await this.site.get('business-rules');
    const defaultBps = Math.round(rules.defaultCommissionPercent * 100);

    const orgs = await this.prisma.organization.findMany({
      where: { orgType: { not: OrgType.PLATFORM } },
      select: {
        id: true,
        name: true,
        trustlonId: true,
        orgType: true,
        vendorId: true,
        plan: { select: { name: true, monthlyPaise: true } },
        platformInvoices: {
          where: { period, status: { not: PlatformInvoiceStatus.VOID } },
          select: { id: true },
        },
      },
    });
    const commissions = await this.prisma.$queryRaw<
      Array<{ vendor_id: string; commission: bigint }>
    >`
      SELECT s.vendor_id::text AS vendor_id,
             SUM(i.unit_price_paise * i.quantity *
                 COALESCE(v.commission_bps, c.commission_bps, pc.commission_bps, ${defaultBps}::int) / 10000)::bigint AS commission
      FROM order_items i
      JOIN sub_orders s ON s.id = i.sub_order_id
      JOIN orders o ON o.id = s.order_id
      JOIN vendors v ON v.id = s.vendor_id
      LEFT JOIN products p ON p.id = i.product_id
      LEFT JOIN categories c ON c.id = p.category_id
      LEFT JOIN categories pc ON pc.id = c.parent_id
      WHERE o.placed_at >= ${start} AND o.placed_at < ${end}
        AND s.status NOT IN ('CANCELLED', 'RETURNED') AND NOT v.is_platform_owned
      GROUP BY s.vendor_id`;
    const commissionBy = new Map(commissions.map((c) => [c.vendor_id, Number(c.commission)]));
    const issuedOn = istToday();
    let created = 0;
    let skipped = 0;
    for (const org of orgs) {
      if (org.platformInvoices.length) {
        skipped++;
        continue;
      }
      const lines: InvoiceLine[] = [];
      if (org.plan && org.plan.monthlyPaise > 0)
        lines.push({
          label: `${org.plan.name} plan, ${period}`,
          amountPaise: org.plan.monthlyPaise,
        });
      const commission = org.vendorId ? (commissionBy.get(org.vendorId) ?? 0) : 0;
      if (org.orgType === OrgType.PARTNER && commission > 0)
        lines.push({ label: `Marketplace commission, ${period}`, amountPaise: commission });
      if (!lines.length) continue;
      const subtotal = lines.reduce((t, l) => t + l.amountPaise, 0);
      const gst = Math.round(subtotal * GST_RATE);
      const base = `TLI-${period.replace('-', '')}-${org.trustlonId}`;
      const taken = await this.prisma.platformInvoice.count({
        where: { invoiceNumber: { startsWith: base } },
      });
      await this.prisma.platformInvoice.create({
        data: {
          invoiceNumber: taken ? `${base}-${taken + 1}` : base,
          organizationId: org.id,
          period,
          lines: lines as unknown as Prisma.InputJsonValue,
          subtotalPaise: subtotal,
          gstPaise: gst,
          totalPaise: subtotal + gst,
          dueOn: istDayStart(addDays(issuedOn, 15)),
        },
      });
      created++;
    }
    await this.audit.log(actor, {
      action: 'platform_invoice.generate',
      entity: 'platform_invoice',
      summary: `${period}: ${created} issued, ${skipped} already had one`,
    });
    return { period, created, skipped };
  }

  async markPaid(id: string, dto: InvoicePaidDto, actor: Actor) {
    const invoice = await this.invoice(id);
    if (invoice.status !== PlatformInvoiceStatus.ISSUED)
      throw new ConflictException('Only issued invoices can be marked as paid');
    await this.prisma.platformInvoice.update({
      where: { id },
      data: {
        status: PlatformInvoiceStatus.PAID,
        paidAt: new Date(),
        paymentReference: dto.reference,
      },
    });
    await this.audit.log(actor, {
      action: 'platform_invoice.paid',
      entity: 'platform_invoice',
      entityId: id,
      summary: invoice.invoiceNumber,
      after: { reference: dto.reference },
    });
    return { paid: true };
  }

  async void(id: string, dto: VoidInvoiceDto, actor: Actor) {
    const invoice = await this.invoice(id);
    if (invoice.status === PlatformInvoiceStatus.VOID) throw new ConflictException('Already void');
    if (invoice.status === PlatformInvoiceStatus.PAID)
      throw new ConflictException('A paid invoice can’t be voided; issue a credit note instead');
    await this.prisma.platformInvoice.update({
      where: { id },
      data: { status: PlatformInvoiceStatus.VOID, voidReason: dto.reason },
    });
    await this.audit.log(actor, {
      action: 'platform_invoice.void',
      entity: 'platform_invoice',
      entityId: id,
      summary: invoice.invoiceNumber,
      reason: dto.reason,
    });
    return { void: true };
  }

  private async invoice(id: string) {
    const invoice = await this.prisma.platformInvoice.findUnique({ where: { id } });
    if (!invoice) throw new NotFoundException('Invoice not found');
    return invoice;
  }
}

function rupees(paise: number | null): string {
  return paise === null ? '' : (paise / 100).toFixed(2);
}
