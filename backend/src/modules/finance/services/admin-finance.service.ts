import { Injectable } from '@nestjs/common';
import { Prisma, RefundStatus, SubOrderStatus } from '@prisma/client';
import { PrismaService } from '../../../infrastructure/database/prisma.service';
import { EXPORT_LIMIT, toCsv } from '../../../utils/csv';
import { toPage } from '../../../utils/pagination';
import { calculateFees, FeeRates } from '../../vendors/helpers/fees';
import { SiteSettingsService } from '../../site/services/site-settings.service';
import { addDays, istDayStart, istToday, resolveRange } from '../../../common/dto/admin-shared.dto';
import { GstReportQuery, LedgerQuery, SettlementStatus } from '../dto/admin-finance.dto';

const toBps = (percent: number) => Math.round(percent * 100);

interface ItemRow {
  sub_order_id: string;
  amount: number;
  gst_rate_bps: number;
  commission_bps: number | null;
}

interface SubOrderRow {
  id: string;
  sub_order_number: string;
  order_id: string;
  order_number: string;
  placed_at: Date;
  status: SubOrderStatus;
  payment_method: string;
  vendor_id: string;
  vendor_name: string;
  vendor_slug: string;
  own: boolean;
  vendor_commission_bps: number | null;
  items_total: number;
  delivery: number;
  total: number;
  refund: number;
  refund_status: RefundStatus;
  delivered_at: Date | null;
  return_window_ends_at: Date | null;
}

export interface LedgerRow {
  subOrderId: string;
  subOrderNumber: string;
  orderId: string;
  orderNumber: string;
  placedAt: Date;
  dealer: { id: string; name: string; code: string; officialBrand: boolean };
  paymentMethod: string;
  customerPaidPaise: number;
  commissionPaise: number;
  gatewayFeePaise: number;
  gstOnFeesPaise: number;
  tcsPaise: number;
  tdsPaise: number;
  netPayoutPaise: number;
  status: SettlementStatus;
  /** Release date for money in escrow. */
  releaseOn: Date | null;
  /** Bank UTR of the payout; filled once payouts are recorded. */
  utr: string | null;
}

/**
 * Finance & Settlements (SRS Module 3, 3.8). Split-payment ledger, dealer payouts, COD
 * reconciliation and GST reports, worked out from orders with the live rates in Settings.
 * Payouts are made in runs (Support and Finance Ops); a paid sub-order carries its bank UTR.
 */
@Injectable()
export class AdminFinanceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly site: SiteSettingsService,
  ) {}

  private async rates(): Promise<FeeRates & { defaultCommissionBps: number; escrowDays: number }> {
    const [rules, payments, tax] = await Promise.all([
      this.site.get('business-rules'),
      this.site.get('payments'),
      this.site.get('tax'),
    ]);
    return {
      defaultCommissionBps: toBps(rules.defaultCommissionPercent),
      escrowDays: rules.escrowReleaseDays,
      paymentFeeBps: toBps(payments.paymentFeePercent),
      gstOnFeesBps: toBps(tax.gstOnFeesPercent),
      tcsBps: toBps(tax.tcsPercent),
      tdsBps: toBps(tax.tdsPercent),
    };
  }

  /** Every non-cancelled sub-order placed in the range, with fees and settlement status. */
  private async rows(start: Date, end: Date, filter: Prisma.Sql = Prisma.empty) {
    const subOrders = await this.prisma.$queryRaw<SubOrderRow[]>`
      SELECT s.id::text AS id, s.sub_order_number, o.id::text AS order_id, o.order_number,
             o.placed_at, s.status, o.payment_method::text AS payment_method,
             v.id::text AS vendor_id, v.display_name AS vendor_name, v.slug AS vendor_slug,
             v.is_platform_owned AS own, v.commission_bps AS vendor_commission_bps,
             s.items_total_paise AS items_total, s.delivery_paise AS delivery,
             s.total_paise AS total, s.refund_paise AS refund, s.refund_status,
             s.delivered_at, s.return_window_ends_at
      FROM sub_orders s
      JOIN orders o ON o.id = s.order_id
      JOIN vendors v ON v.id = s.vendor_id
      WHERE o.placed_at >= ${start} AND o.placed_at < ${end} AND s.status <> 'CANCELLED' ${filter}
      ORDER BY o.placed_at DESC
      LIMIT ${EXPORT_LIMIT}`;
    if (subOrders.length === 0) return [];
    const items = await this.prisma.$queryRaw<ItemRow[]>`
      SELECT i.sub_order_id::text AS sub_order_id, (i.unit_price_paise * i.quantity)::int AS amount,
             i.gst_rate_bps, COALESCE(c.commission_bps, pc.commission_bps) AS commission_bps
      FROM order_items i
      LEFT JOIN products p ON p.id = i.product_id
      LEFT JOIN categories c ON c.id = p.category_id
      LEFT JOIN categories pc ON pc.id = c.parent_id
      WHERE i.sub_order_id::text IN (${Prisma.join(subOrders.map((s) => s.id))})`;
    const bySubOrder = new Map<string, ItemRow[]>();
    for (const item of items) {
      const list = bySubOrder.get(item.sub_order_id) ?? [];
      list.push(item);
      bySubOrder.set(item.sub_order_id, list);
    }
    const rates = await this.rates();
    const now = Date.now();
    // Bank UTRs of payouts already made (Support and Finance Ops › Settlements and payouts).
    const paidOut = await this.prisma.payoutItem.findMany({
      where: { subOrderId: { in: subOrders.map((s) => s.id) }, line: { utr: { not: null } } },
      select: { subOrderId: true, line: { select: { utr: true } } },
    });
    const utrBy = new Map(paidOut.map((p) => [p.subOrderId, p.line.utr]));
    return subOrders.map((s): LedgerRow => {
      // Refunds reduce the amount fees are charged on, in proportion to each item.
      const keep = s.items_total > 0 ? Math.max(0, s.items_total - s.refund) / s.items_total : 0;
      let commission = 0;
      let gateway = 0;
      let gstOnFees = 0;
      let tcs = 0;
      let tds = 0;
      for (const item of bySubOrder.get(s.id) ?? []) {
        const fees = calculateFees(
          {
            pricePaise: Math.round(item.amount * keep),
            // The Official Brand Store pays no commission to itself.
            commissionBps: s.own
              ? 0
              : (s.vendor_commission_bps ?? item.commission_bps ?? rates.defaultCommissionBps),
            gstRateBps: item.gst_rate_bps,
          },
          rates,
        );
        commission += fees.commissionPaise;
        gateway += fees.paymentFeePaise;
        gstOnFees += fees.gstOnFeesPaise;
        tcs += s.own ? 0 : fees.tcsPaise;
        tds += s.own ? 0 : fees.tdsPaise;
      }
      const paid = Math.max(0, s.total - s.refund);
      const net = Math.max(0, paid - commission - gateway - gstOnFees - tcs - tds);
      const releaseOn =
        s.delivered_at && s.return_window_ends_at
          ? new Date(s.return_window_ends_at.getTime() + rates.escrowDays * 86_400_000)
          : null;
      const status: SettlementStatus =
        s.refund_status !== RefundStatus.NONE && paid === 0
          ? 'REFUNDED'
          : !s.delivered_at
            ? 'AWAITING_DELIVERY'
            : releaseOn && releaseOn.getTime() > now
              ? 'IN_ESCROW'
              : 'ELIGIBLE';
      return {
        subOrderId: s.id,
        subOrderNumber: s.sub_order_number,
        orderId: s.order_id,
        orderNumber: s.order_number,
        placedAt: s.placed_at,
        dealer: { id: s.vendor_id, name: s.vendor_name, code: s.vendor_slug, officialBrand: s.own },
        paymentMethod: s.payment_method,
        customerPaidPaise: paid,
        commissionPaise: commission,
        gatewayFeePaise: gateway,
        gstOnFeesPaise: gstOnFees,
        tcsPaise: tcs,
        tdsPaise: tds,
        netPayoutPaise: net,
        status,
        releaseOn,
        utr: utrBy.get(s.id) ?? null,
      };
    });
  }

  /** Ledger rows for other finance pages (payout runs, journals). */
  ledgerRows(start: Date, end: Date, payment?: 'ONLINE' | 'COD') {
    return this.rows(start, end, this.filter({ payment }));
  }

  private filter(query: { vendorId?: string; payment?: string; q?: string }) {
    const parts: Prisma.Sql[] = [];
    if (query.vendorId) parts.push(Prisma.sql`AND v.id::text = ${query.vendorId}`);
    if (query.payment === 'COD') parts.push(Prisma.sql`AND o.payment_method = 'COD'`);
    if (query.payment === 'ONLINE') parts.push(Prisma.sql`AND o.payment_method <> 'COD'`);
    if (query.q) {
      const like = `%${query.q}%`;
      parts.push(
        Prisma.sql`AND (s.sub_order_number ILIKE ${like} OR o.order_number ILIKE ${like} OR v.display_name ILIKE ${like})`,
      );
    }
    return parts.length ? Prisma.join(parts, ' ') : Prisma.empty;
  }

  private sum(rows: LedgerRow[]) {
    const add = (key: keyof LedgerRow) =>
      rows.reduce((total, row) => total + (row[key] as number), 0);
    return {
      subOrders: rows.length,
      customerPaidPaise: add('customerPaidPaise'),
      commissionPaise: add('commissionPaise'),
      gatewayFeePaise: add('gatewayFeePaise'),
      gstOnFeesPaise: add('gstOnFeesPaise'),
      tcsPaise: add('tcsPaise'),
      tdsPaise: add('tdsPaise'),
      netPayoutPaise: add('netPayoutPaise'),
    };
  }

  /** Platform revenue for the Overview: commission and fees kept, and the take rate. */
  async revenue(start: Date, end: Date) {
    const rows = await this.rows(start, end);
    const totals = this.sum(rows);
    const partnerSales = rows
      .filter((row) => !row.dealer.officialBrand)
      .reduce((t, row) => t + row.customerPaidPaise, 0);
    return {
      commissionPaise: totals.commissionPaise,
      feesPaise: totals.gatewayFeePaise + totals.gstOnFeesPaise,
      /** Commission as a share of partner sales, in percent with one decimal. */
      takeRatePercent: partnerSales
        ? Math.round((totals.commissionPaise / partnerSales) * 1000) / 10
        : 0,
    };
  }

  /** Split-Payment Ledger (SRS 3.8.1): one row per sub-order. */
  async ledger(query: LedgerQuery) {
    const range = resolveRange(query);
    let rows = await this.rows(range.start, range.end, this.filter(query));
    if (query.status) rows = rows.filter((row) => row.status === query.status);
    if (query.format === 'csv') {
      const rupees = (paise: number) => (paise / 100).toFixed(2);
      return toCsv(
        [
          'Sub-order',
          'Order',
          'Date',
          'Dealer code',
          'Dealer',
          'Payment',
          'Customer paid (Rs)',
          'Commission (Rs)',
          'Gateway fee (Rs)',
          'GST on fees (Rs)',
          'TCS (Rs)',
          'TDS (Rs)',
          'Net dealer payout (Rs)',
          'Settlement status',
          'Release on',
          'Bank UTR',
        ],
        rows.map((r) => [
          r.subOrderNumber,
          r.orderNumber,
          r.placedAt.toISOString().slice(0, 10),
          r.dealer.code,
          r.dealer.name,
          r.paymentMethod,
          rupees(r.customerPaidPaise),
          rupees(r.commissionPaise),
          rupees(r.gatewayFeePaise),
          rupees(r.gstOnFeesPaise),
          rupees(r.tcsPaise),
          rupees(r.tdsPaise),
          rupees(r.netPayoutPaise),
          r.status,
          r.releaseOn?.toISOString().slice(0, 10) ?? '',
          r.utr ?? '',
        ]),
      );
    }
    const page = toPage(
      rows.slice((query.page - 1) * query.pageSize, query.page * query.pageSize),
      rows.length,
      query.page,
      query.pageSize,
    );
    return { ...page, range: { from: range.from, to: range.to }, totals: this.sum(rows) };
  }

  /** Dealer Payouts (SRS 3.8.2): online-paid money per dealer, by settlement status. */
  async payouts(query: LedgerQuery) {
    const range = resolveRange(query, 731);
    const rows = (
      await this.rows(range.start, range.end, this.filter({ ...query, payment: 'ONLINE' }))
    ).filter((row) => !row.dealer.officialBrand);
    const byDealer = new Map<
      string,
      {
        dealer: LedgerRow['dealer'];
        subOrders: number;
        awaitingDeliveryPaise: number;
        inEscrowPaise: number;
        eligiblePaise: number;
        nextReleaseOn: Date | null;
      }
    >();
    for (const row of rows) {
      const entry = byDealer.get(row.dealer.id) ?? {
        dealer: row.dealer,
        subOrders: 0,
        awaitingDeliveryPaise: 0,
        inEscrowPaise: 0,
        eligiblePaise: 0,
        nextReleaseOn: null,
      };
      entry.subOrders += 1;
      if (row.status === 'AWAITING_DELIVERY') entry.awaitingDeliveryPaise += row.netPayoutPaise;
      if (row.status === 'IN_ESCROW') {
        entry.inEscrowPaise += row.netPayoutPaise;
        if (row.releaseOn && (!entry.nextReleaseOn || row.releaseOn < entry.nextReleaseOn))
          entry.nextReleaseOn = row.releaseOn;
      }
      if (row.status === 'ELIGIBLE') entry.eligiblePaise += row.netPayoutPaise;
      byDealer.set(row.dealer.id, entry);
    }
    const items = [...byDealer.values()].sort((a, b) => b.eligiblePaise - a.eligiblePaise);
    return {
      range: { from: range.from, to: range.to },
      items,
      totals: {
        awaitingDeliveryPaise: items.reduce((t, i) => t + i.awaitingDeliveryPaise, 0),
        inEscrowPaise: items.reduce((t, i) => t + i.inEscrowPaise, 0),
        eligiblePaise: items.reduce((t, i) => t + i.eligiblePaise, 0),
      },
    };
  }

  /**
   * COD Reconciliation (SRS 3.8.2): cash on delivery that dealers collected, against the
   * commission and fees they owe the brand for those orders.
   */
  async cod(query: LedgerQuery) {
    const range = resolveRange(query, 731);
    const rows = (
      await this.rows(range.start, range.end, this.filter({ ...query, payment: 'COD' }))
    ).filter((row) => !row.dealer.officialBrand);
    const byDealer = new Map<
      string,
      {
        dealer: LedgerRow['dealer'];
        delivered: number;
        pending: number;
        cashCollectedPaise: number;
        owedPaise: number;
      }
    >();
    for (const row of rows) {
      const entry = byDealer.get(row.dealer.id) ?? {
        dealer: row.dealer,
        delivered: 0,
        pending: 0,
        cashCollectedPaise: 0,
        owedPaise: 0,
      };
      if (row.status === 'AWAITING_DELIVERY') entry.pending += 1;
      else if (row.status !== 'REFUNDED') {
        entry.delivered += 1;
        entry.cashCollectedPaise += row.customerPaidPaise;
        entry.owedPaise +=
          row.commissionPaise +
          row.gatewayFeePaise +
          row.gstOnFeesPaise +
          row.tcsPaise +
          row.tdsPaise;
      }
      byDealer.set(row.dealer.id, entry);
    }
    const items = [...byDealer.values()].sort((a, b) => b.owedPaise - a.owedPaise);
    if (query.format === 'csv') {
      return toCsv(
        [
          'Dealer code',
          'Dealer',
          'Delivered COD orders',
          'Awaiting delivery',
          'Cash collected (Rs)',
          'Owed to brand (Rs)',
        ],
        items.map((i) => [
          i.dealer.code,
          i.dealer.name,
          i.delivered,
          i.pending,
          (i.cashCollectedPaise / 100).toFixed(2),
          (i.owedPaise / 100).toFixed(2),
        ]),
      );
    }
    return {
      range: { from: range.from, to: range.to },
      items,
      totals: {
        delivered: items.reduce((t, i) => t + i.delivered, 0),
        pending: items.reduce((t, i) => t + i.pending, 0),
        cashCollectedPaise: items.reduce((t, i) => t + i.cashCollectedPaise, 0),
        owedPaise: items.reduce((t, i) => t + i.owedPaise, 0),
      },
    };
  }

  /**
   * Tax & GST Reports (SRS 3.8.2): GST on sales in a month, split into CGST + SGST when the
   * seller and the customer are in the same state and IGST otherwise. CSV is GSTR-1 style.
   */
  async gst(query: GstReportQuery) {
    const month = query.month ?? istToday().slice(0, 7);
    const start = istDayStart(`${month}-01`);
    const next = addDays(`${month}-01`, 32).slice(0, 7);
    const end = istDayStart(`${next}-01`);
    const rows = await this.prisma.$queryRaw<
      Array<{
        invoice: string | null;
        sub_order_number: string;
        day: Date;
        dealer: string;
        gstin: string | null;
        seller_state: string | null;
        supply_state: string | null;
        rate: number;
        amount: number;
        own: boolean;
      }>
    >`
      SELECT s.invoice_number AS invoice, s.sub_order_number, COALESCE(s.invoiced_at, o.placed_at) AS day,
             v.display_name AS dealer, v.gstin, pin.state AS seller_state,
             o.shipping_address->>'state' AS supply_state, i.gst_rate_bps AS rate,
             v.is_platform_owned AS own,
             SUM(i.unit_price_paise * i.quantity)::int AS amount
      FROM order_items i
      JOIN sub_orders s ON s.id = i.sub_order_id
      JOIN orders o ON o.id = s.order_id
      JOIN vendors v ON v.id = s.vendor_id
      LEFT JOIN pincodes pin ON pin.pincode = v.pickup_pincode
      WHERE COALESCE(s.invoiced_at, o.placed_at) >= ${start}
        AND COALESCE(s.invoiced_at, o.placed_at) < ${end}
        AND s.status NOT IN ('CANCELLED', 'RETURNED')
      GROUP BY 1, 2, 3, 4, 5, 6, 7, 8, 9
      ORDER BY 3, 2`;
    const lines = rows.map((r) => {
      const taxable = Math.round((r.amount * 10_000) / (10_000 + r.rate));
      const tax = r.amount - taxable;
      const intra =
        Boolean(r.seller_state && r.supply_state) &&
        r.seller_state!.trim().toLowerCase() === r.supply_state!.trim().toLowerCase();
      const cgst = intra ? Math.floor(tax / 2) : 0;
      return {
        invoice: r.invoice ?? r.sub_order_number,
        date: r.day,
        dealer: r.dealer,
        gstin: r.gstin,
        placeOfSupply: r.supply_state ?? '—',
        ratePercent: r.rate / 100,
        taxablePaise: taxable,
        igstPaise: intra ? 0 : tax,
        cgstPaise: cgst,
        sgstPaise: intra ? tax - cgst : 0,
        totalPaise: r.amount,
        officialBrand: r.own,
      };
    });
    if (query.format === 'csv') {
      const rupees = (paise: number) => (paise / 100).toFixed(2);
      return toCsv(
        [
          'Invoice number',
          'Invoice date',
          'Seller',
          'Seller GSTIN',
          'Place of supply',
          'GST rate (%)',
          'Taxable value (Rs)',
          'IGST (Rs)',
          'CGST (Rs)',
          'SGST (Rs)',
          'Invoice value (Rs)',
        ],
        lines.map((l) => [
          l.invoice,
          l.date.toISOString().slice(0, 10),
          l.dealer,
          l.gstin,
          l.placeOfSupply,
          l.ratePercent,
          rupees(l.taxablePaise),
          rupees(l.igstPaise),
          rupees(l.cgstPaise),
          rupees(l.sgstPaise),
          rupees(l.totalPaise),
        ]),
      );
    }
    const group = <K extends string>(key: (l: (typeof lines)[number]) => K) => {
      const map = new Map<
        K,
        { taxablePaise: number; igstPaise: number; cgstPaise: number; sgstPaise: number }
      >();
      for (const l of lines) {
        const entry = map.get(key(l)) ?? {
          taxablePaise: 0,
          igstPaise: 0,
          cgstPaise: 0,
          sgstPaise: 0,
        };
        entry.taxablePaise += l.taxablePaise;
        entry.igstPaise += l.igstPaise;
        entry.cgstPaise += l.cgstPaise;
        entry.sgstPaise += l.sgstPaise;
        map.set(key(l), entry);
      }
      return [...map.entries()].map(([name, value]) => ({ name, ...value }));
    };
    const tax = await this.site.get('tax');
    const taxable = lines.reduce((t, l) => t + l.taxablePaise, 0);
    return {
      month,
      byRate: group((l) => `${l.ratePercent}%`).sort(
        (a, b) => parseFloat(a.name) - parseFloat(b.name),
      ),
      byState: group((l) => l.placeOfSupply).sort((a, b) => b.taxablePaise - a.taxablePaise),
      totals: {
        invoices: new Set(lines.map((l) => l.invoice)).size,
        taxablePaise: taxable,
        igstPaise: lines.reduce((t, l) => t + l.igstPaise, 0),
        cgstPaise: lines.reduce((t, l) => t + l.cgstPaise, 0),
        sgstPaise: lines.reduce((t, l) => t + l.sgstPaise, 0),
        /** TCS the marketplace collects on dealer sales (GSTR-8). */
        tcsPaise: Math.round(
          (lines.filter((l) => !l.officialBrand).reduce((t, l) => t + l.taxablePaise, 0) *
            toBps(tax.tcsPercent)) /
            10_000,
        ),
      },
    };
  }
}
