import { Injectable } from '@nestjs/common';
import {
  KycStatus,
  Prisma,
  ProductStatus,
  ReportStatus,
  ReportTarget,
  ReviewStatus,
  SubOrderStatus,
  TicketStatus,
  UserRole,
  VendorStatus,
} from '@prisma/client';
import { PrismaService } from '../../../infrastructure/database/prisma.service';
import { SiteSettingsService } from '../../site/services/site-settings.service';
import { AdminFinanceService } from '../../finance/services/admin-finance.service';
import { addDays, DateRangeQuery, istDayStart, istToday, resolveRange } from '../../../common/dto/admin-shared.dto';

interface DayRow {
  day: string;
  own: boolean;
  gmv: bigint;
  orders: number;
}

interface TopRow {
  id: string;
  name: string;
  gmv: bigint;
  units: bigint;
}

/** Admin home (5.1): platform health at a glance. Amounts are in paise. */
@Injectable()
export class DashboardService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SiteSettingsService,
    private readonly finance: AdminFinanceService,
  ) {}

  async summary(query: DateRangeQuery) {
    const range = resolveRange(query);
    const today = istToday();
    const todayStart = istDayStart(today);
    const monthStart = istDayStart(`${today.slice(0, 7)}-01`);
    const tomorrow = istDayStart(addDays(today, 1));

    const weekStart = istDayStart(addDays(today, -6));
    const [
      todayKpi,
      weekKpi,
      monthKpi,
      rangeKpi,
      newCustomers,
      activeVendors,
      totalVendors,
      activeBrands,
      revenue,
      split,
      alerts,
      series,
      top,
      delays,
      demand,
    ] = await Promise.all([
      this.gmv(todayStart, tomorrow),
      this.gmv(weekStart, tomorrow),
      this.gmv(monthStart, tomorrow),
      this.gmv(range.start, range.end),
      this.prisma.user.count({
        where: {
          role: UserRole.CUSTOMER,
          createdAt: { gte: range.start, lt: range.end },
          deletedAt: null,
        },
      }),
      this.prisma.vendor.count({ where: { status: VendorStatus.ACTIVE, deletedAt: null } }),
      this.prisma.vendor.count({ where: { deletedAt: null } }),
      this.prisma.vendor.count({
        where: { status: VendorStatus.ACTIVE, deletedAt: null, isPlatformOwned: true },
      }),
      this.finance.revenue(monthStart, tomorrow),
      this.ordersBySource(range.start, range.end),
      this.alerts(),
      this.series(range.start, range.end, range.from, range.days),
      this.top(range.start, range.end),
      this.delays(),
      this.demand(range.start, range.end),
    ]);

    return {
      range: { from: range.from, to: range.to },
      kpis: {
        gmvTodayPaise: todayKpi.gmv,
        gmvWeekPaise: weekKpi.gmv,
        gmvMonthPaise: monthKpi.gmv,
        gmvPaise: rangeKpi.gmv,
        orders: rangeKpi.orders,
        ordersToday: todayKpi.orders,
        newCustomers,
        activeVendors,
        totalVendors,
        activeBrands,
        activePartners: activeVendors - activeBrands,
        commissionMonthPaise: revenue.commissionPaise,
        feesMonthPaise: revenue.feesPaise,
        takeRatePercent: revenue.takeRatePercent,
        brandOrders: split.brand,
        dealerOrders: split.dealer,
        averageOrderValuePaise: rangeKpi.orders ? Math.round(rangeKpi.gmv / rangeKpi.orders) : 0,
      },
      alerts,
      series,
      top,
      delays,
      demand,
    };
  }

  /** Orders in the period split by who fulfils them: the Official Brand Store or a dealer. */
  private async ordersBySource(start: Date, end: Date) {
    const rows = await this.prisma.$queryRaw<Array<{ own: boolean; orders: number }>>`
      SELECT v.is_platform_owned AS own, COUNT(DISTINCT s.id)::int AS orders
      FROM sub_orders s JOIN orders o ON o.id = s.order_id JOIN vendors v ON v.id = s.vendor_id
      WHERE o.placed_at >= ${start} AND o.placed_at < ${end} AND s.status <> 'CANCELLED'
      GROUP BY 1`;
    return {
      brand: rows.find((r) => r.own)?.orders ?? 0,
      dealer: rows.find((r) => !r.own)?.orders ?? 0,
    };
  }

  /**
   * Live delay alerts (SRS 3.1.2): orders a dealer hasn't accepted within the acceptance window
   * (Hyperlocal & Routing Rules), and orders past their expected delivery time.
   */
  private async delays() {
    const { sla } = await this.settings.get('routing');
    const acceptBy = new Date(Date.now() - sla.acceptMinutes * 60_000);
    const now = new Date();
    const select = {
      id: true,
      subOrderNumber: true,
      status: true,
      createdAt: true,
      expectedDeliveryAt: true,
      orderId: true,
      vendor: { select: { displayName: true } },
    } satisfies Prisma.SubOrderSelect;
    const [notAccepted, late, notAcceptedCount, lateCount] = await Promise.all([
      this.prisma.subOrder.findMany({
        where: { status: SubOrderStatus.PLACED, createdAt: { lt: acceptBy } },
        orderBy: { createdAt: 'asc' },
        take: 8,
        select,
      }),
      this.prisma.subOrder.findMany({
        where: {
          status: {
            in: [
              SubOrderStatus.CONFIRMED,
              SubOrderStatus.PACKED,
              SubOrderStatus.SHIPPED,
              SubOrderStatus.OUT_FOR_DELIVERY,
            ],
          },
          expectedDeliveryAt: { lt: now },
        },
        orderBy: { expectedDeliveryAt: 'asc' },
        take: 8,
        select,
      }),
      this.prisma.subOrder.count({
        where: { status: SubOrderStatus.PLACED, createdAt: { lt: acceptBy } },
      }),
      this.prisma.subOrder.count({
        where: {
          status: {
            in: [
              SubOrderStatus.CONFIRMED,
              SubOrderStatus.PACKED,
              SubOrderStatus.SHIPPED,
              SubOrderStatus.OUT_FOR_DELIVERY,
            ],
          },
          expectedDeliveryAt: { lt: now },
        },
      }),
    ]);
    const view = (kind: 'NOT_ACCEPTED' | 'LATE_DELIVERY') => (row: (typeof late)[number]) => ({
      kind,
      orderId: row.orderId,
      subOrderNumber: row.subOrderNumber,
      dealer: row.vendor.displayName,
      status: row.status,
      since: kind === 'NOT_ACCEPTED' ? row.createdAt : row.expectedDeliveryAt,
    });
    return {
      acceptMinutes: sla.acceptMinutes,
      notAcceptedCount,
      lateCount,
      items: [...notAccepted.map(view('NOT_ACCEPTED')), ...late.map(view('LATE_DELIVERY'))],
    };
  }

  /** Demand by delivery PIN code in the period (SRS 3.1.2 demand heatmap): most orders first. */
  private async demand(start: Date, end: Date) {
    const rows = await this.prisma.$queryRaw<
      Array<{
        pincode: string;
        city: string | null;
        state: string | null;
        orders: number;
        gmv: bigint;
      }>
    >`
      SELECT o.shipping_address->>'pincode' AS pincode,
             MAX(o.shipping_address->>'city') AS city,
             MAX(o.shipping_address->>'state') AS state,
             COUNT(DISTINCT o.id)::int AS orders,
             COALESCE(SUM(s.total_paise), 0)::bigint AS gmv
      FROM orders o JOIN sub_orders s ON s.order_id = o.id
      WHERE o.placed_at >= ${start} AND o.placed_at < ${end} AND s.status <> 'CANCELLED'
        AND o.shipping_address->>'pincode' IS NOT NULL
      GROUP BY 1
      ORDER BY orders DESC, gmv DESC
      LIMIT 12`;
    return rows.map((row) => ({
      pincode: row.pincode,
      city: row.city,
      state: row.state,
      orders: row.orders,
      gmvPaise: Number(row.gmv),
    }));
  }

  private async gmv(start: Date, end: Date) {
    const rows = await this.prisma.$queryRaw<Array<{ gmv: bigint | null; orders: number }>>`
      SELECT COALESCE(SUM(s.total_paise), 0)::bigint AS gmv, COUNT(DISTINCT o.id)::int AS orders
      FROM sub_orders s JOIN orders o ON o.id = s.order_id
      WHERE o.placed_at >= ${start} AND o.placed_at < ${end} AND s.status <> 'CANCELLED'`;
    return { gmv: Number(rows[0]?.gmv ?? 0), orders: rows[0]?.orders ?? 0 };
  }

  private async alerts() {
    const stale = new Date(Date.now() - 48 * 3_600_000);
    const [pendingKyc, productsAwaiting, reviewsHeld, reportsOpen, escalations, payoutHolds] =
      await Promise.all([
        this.prisma.vendorKyc.count({ where: { status: KycStatus.SUBMITTED } }),
        this.prisma.product.count({
          where: { status: ProductStatus.PENDING_APPROVAL, deletedAt: null },
        }),
        this.prisma.review.count({ where: { status: ReviewStatus.UNDER_MODERATION } }),
        this.prisma.contentReport.count({ where: { status: ReportStatus.OPEN } }),
        this.prisma.supportTicket.count({
          where: {
            status: { in: [TicketStatus.OPEN, TicketStatus.IN_PROGRESS] },
            createdAt: { lt: stale },
          },
        }),
        this.prisma.vendor.count({ where: { payoutsOnHold: true, deletedAt: null } }),
      ]);
    const reportedReviews = await this.prisma.contentReport.count({
      where: { status: ReportStatus.OPEN, targetType: ReportTarget.REVIEW },
    });
    return {
      pendingKyc,
      productsAwaitingApproval: productsAwaiting,
      reportedReviews: reviewsHeld + reportedReviews,
      openReports: reportsOpen,
      /** Payouts arrive with the Finance panel (Phase 2); null means "not tracked yet". */
      failedPayouts: null as number | null,
      openEscalations: escalations,
      payoutHolds,
    };
  }

  /** GMV and orders per day, split into Trustlon's own brand and third-party sellers. */
  private async series(start: Date, end: Date, from: string, days: number) {
    const rows = await this.prisma.$queryRaw<DayRow[]>`
      SELECT to_char(((o.placed_at AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Kolkata')::date, 'YYYY-MM-DD') AS day,
             v.is_platform_owned AS own,
             SUM(s.total_paise)::bigint AS gmv,
             COUNT(DISTINCT o.id)::int AS orders
      FROM sub_orders s
      JOIN orders o ON o.id = s.order_id
      JOIN vendors v ON v.id = s.vendor_id
      WHERE o.placed_at >= ${start} AND o.placed_at < ${end} AND s.status <> 'CANCELLED'
      GROUP BY 1, 2`;
    const orderRows = await this.prisma.$queryRaw<Array<{ day: string; orders: number }>>`
      SELECT to_char(((o.placed_at AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Kolkata')::date, 'YYYY-MM-DD') AS day,
             COUNT(DISTINCT o.id)::int AS orders
      FROM orders o
      WHERE o.placed_at >= ${start} AND o.placed_at < ${end}
        AND EXISTS (SELECT 1 FROM sub_orders s WHERE s.order_id = o.id AND s.status <> 'CANCELLED')
      GROUP BY 1`;
    const byDay = new Map<string, { ownPaise: number; thirdPartyPaise: number; orders: number }>();
    for (let i = 0; i < days; i += 1)
      byDay.set(addDays(from, i), { ownPaise: 0, thirdPartyPaise: 0, orders: 0 });
    for (const row of rows) {
      const entry = byDay.get(row.day);
      if (!entry) continue;
      if (row.own) entry.ownPaise += Number(row.gmv);
      else entry.thirdPartyPaise += Number(row.gmv);
    }
    for (const row of orderRows) {
      const entry = byDay.get(row.day);
      if (entry) entry.orders = row.orders;
    }
    return [...byDay.entries()].map(([day, value]) => ({ day, ...value }));
  }

  private async top(start: Date, end: Date) {
    const where = Prisma.sql`o.placed_at >= ${start} AND o.placed_at < ${end} AND s.status <> 'CANCELLED'`;
    const [products, vendors, categories] = await Promise.all([
      this.prisma.$queryRaw<TopRow[]>`
        SELECT COALESCE(i.product_id::text, i.product_slug) AS id, MAX(i.product_name) AS name,
               SUM(i.unit_price_paise * i.quantity)::bigint AS gmv, SUM(i.quantity)::bigint AS units
        FROM order_items i JOIN sub_orders s ON s.id = i.sub_order_id JOIN orders o ON o.id = s.order_id
        WHERE ${where}
        GROUP BY 1 ORDER BY gmv DESC LIMIT 5`,
      this.prisma.$queryRaw<TopRow[]>`
        SELECT v.id::text AS id, v.display_name AS name, SUM(s.total_paise)::bigint AS gmv, COUNT(*)::bigint AS units
        FROM sub_orders s JOIN orders o ON o.id = s.order_id JOIN vendors v ON v.id = s.vendor_id
        WHERE ${where}
        GROUP BY v.id, v.display_name ORDER BY gmv DESC LIMIT 5`,
      this.prisma.$queryRaw<TopRow[]>`
        SELECT c.id::text AS id, c.name AS name, SUM(i.unit_price_paise * i.quantity)::bigint AS gmv, SUM(i.quantity)::bigint AS units
        FROM order_items i JOIN sub_orders s ON s.id = i.sub_order_id JOIN orders o ON o.id = s.order_id
        JOIN products p ON p.id = i.product_id JOIN categories c ON c.id = p.category_id
        WHERE ${where}
        GROUP BY c.id, c.name ORDER BY gmv DESC LIMIT 5`,
    ]);
    const view = (rows: TopRow[]) =>
      rows.map((row) => ({
        id: row.id,
        name: row.name,
        gmvPaise: Number(row.gmv),
        units: Number(row.units),
      }));
    return { products: view(products), vendors: view(vendors), categories: view(categories) };
  }
}
