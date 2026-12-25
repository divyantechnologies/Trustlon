import { Injectable } from '@nestjs/common';
import {
  ApprovalStatus,
  Prisma,
  ReturnStatus,
  SubOrderStatus,
  TicketAuthor,
  TicketStatus,
} from '@prisma/client';
import { PrismaService } from '../../../infrastructure/database/prisma.service';
import { toPage } from '../../../utils/pagination';
import { SiteSettingsService } from '../../site/services/site-settings.service';
import { FinanceOpsService } from '../../finance/services/finance-ops.service';
import { addDays, istToday } from '../../../common/dto/admin-shared.dto';
import { CodBankService } from '../../finance/services/cod-bank.service';
import { LIVE_STATUSES, LiveOrdersQuery } from '../dto/admin-support-ops.dto';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** Consumer Protection (E-Commerce) Rules: acknowledge within 48 hours, resolve within a month. */
const ACK_HOURS = 48;
/** "Due soon" on Live orders: the deadline is within this many minutes. */
const DUE_SOON_MINUTES = 10;

/** "+919876543210" → "+91 98••••••10", so staff can tell numbers apart without seeing them. */
export function maskMobile(mobile: string | null | undefined): string | null {
  if (!mobile) return null;
  const digits = mobile.replace(/\D/g, '');
  if (digits.length < 6) return '••••';
  const cc = mobile.startsWith('+91') ? '+91 ' : mobile.startsWith('+') ? '+' : '';
  const local = mobile.startsWith('+91') ? digits.slice(2) : digits;
  return `${cc}${local.slice(0, 2)}${'•'.repeat(Math.max(2, local.length - 4))}${local.slice(-2)}`;
}

const OPEN_TICKETS: TicketStatus[] = [
  TicketStatus.OPEN,
  TicketStatus.IN_PROGRESS,
  TicketStatus.AWAITING_CUSTOMER,
];

/**
 * Support and Finance Ops panel (panel design page 7, SRS support-panel): the overview and
 * the live order board. Tickets and returns use the shared admin endpoints.
 */
@Injectable()
export class SupportOpsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly site: SiteSettingsService,
    private readonly codBank: CodBankService,
    private readonly financeOps: FinanceOpsService,
  ) {}

  async overview() {
    const now = Date.now();
    const since = new Date(now - 30 * DAY);
    const { sla } = await this.site.get('routing');
    const acceptBy = new Date(now - sla.acceptMinutes * 60_000);
    const [
      tickets,
      firstReplies,
      returnsByStatus,
      refundApprovals,
      disputed,
      live,
      lateAcceptance,
      lateDelivery,
      oldest,
    ] = await Promise.all([
      this.prisma.supportTicket.findMany({
        where: { status: { in: OPEN_TICKETS } },
        select: {
          createdAt: true,
          messages: {
            where: { authorType: TicketAuthor.AGENT },
            take: 1,
            select: { id: true },
          },
        },
        take: 5000,
      }),
      this.prisma.$queryRaw<Array<{ hours: number | null; tickets: number }>>`
        SELECT AVG(EXTRACT(EPOCH FROM (f.first_at - t.created_at)) / 3600)::float AS hours,
               COUNT(*)::int AS tickets
        FROM support_tickets t
        JOIN LATERAL (
          SELECT MIN(m.created_at) AS first_at FROM ticket_messages m
          WHERE m.ticket_id = t.id AND m.author_type = 'AGENT'
        ) f ON f.first_at IS NOT NULL
        WHERE t.created_at >= ${since}`,
      this.prisma.returnRequest.groupBy({
        by: ['status'],
        where: {
          status: {
            in: [
              ReturnStatus.REQUESTED,
              ReturnStatus.APPROVED,
              ReturnStatus.PICKED_UP,
              ReturnStatus.RECEIVED,
            ],
          },
        },
        _count: { _all: true },
        _sum: { refundAmountPaise: true },
      }),
      this.prisma.approvalRequest.count({
        where: { action: 'refund.above_limit', status: ApprovalStatus.PENDING },
      }),
      this.prisma.$queryRaw<Array<{ value: bigint | null; tickets: number }>>`
        SELECT SUM(o.total_paise)::bigint AS value, COUNT(*)::int AS tickets
        FROM support_tickets t JOIN orders o ON o.id = t.order_id
        WHERE t.status IN ('OPEN', 'IN_PROGRESS', 'AWAITING_CUSTOMER')`,
      this.prisma.subOrder.groupBy({
        by: ['status'],
        where: { status: { in: [...LIVE_STATUSES] } },
        _count: { _all: true },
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
          expectedDeliveryAt: { lt: new Date(now) },
        },
      }),
      this.prisma.supportTicket.findMany({
        where: { status: { in: OPEN_TICKETS } },
        orderBy: { createdAt: 'asc' },
        take: 6,
        select: {
          id: true,
          ticketNumber: true,
          subject: true,
          status: true,
          category: true,
          createdAt: true,
          user: { select: { fullName: true } },
        },
      }),
    ]);

    const [runsWaiting, runsToPay, chargebacks] = await Promise.all([
      this.prisma.payoutRun.aggregate({
        where: { status: 'PENDING_APPROVAL' },
        _count: { _all: true },
        _sum: { netPaise: true },
      }),
      this.prisma.payoutLine.aggregate({
        where: { utr: null, run: { status: 'APPROVED' } },
        _count: { _all: true },
        _sum: { netPaise: true },
      }),
      this.prisma.chargeback.aggregate({
        where: { status: { in: ['OPEN', 'EVIDENCE_SUBMITTED'] } },
        _count: { _all: true },
        _sum: { amountPaise: true },
      }),
    ]);
    const today = istToday();
    const [cod, unmatchedBank, csat, recon, writeOffsWaiting] = await Promise.all([
      this.codBank.outstanding({}),
      this.prisma.bankStatementLine.count({ where: { matchKind: null } }),
      this.prisma.csatSurvey.aggregate({
        where: { answeredAt: { gte: since } },
        _avg: { rating: true },
        _count: { _all: true },
      }),
      this.financeOps.reconciliation({
        from: addDays(today, -29),
        to: today,
        view: 'all',
        page: 1,
        pageSize: 1,
      }),
      this.prisma.writeOff.count({ where: { status: 'PENDING_APPROVAL' } }),
    ]);
    const unreconciledPaise =
      recon && typeof recon === 'object' && 'summary' in recon ? recon.summary.unreconciledPaise : 0;
    const age = (t: { createdAt: Date }) => (now - t.createdAt.getTime()) / HOUR;
    const unanswered = tickets.filter((t) => t.messages.length === 0);
    const refunds = (status: ReturnStatus) => returnsByStatus.find((r) => r.status === status);
    const liveCount = (status: SubOrderStatus) =>
      live.find((l) => l.status === status)?._count._all ?? 0;
    return {
      tickets: {
        open: tickets.length,
        /** Not answered yet, by how long they have waited. */
        buckets: [
          { label: 'Under 24 hours', count: unanswered.filter((t) => age(t) < 24).length },
          {
            label: '24 to 48 hours',
            count: unanswered.filter((t) => age(t) >= 24 && age(t) < ACK_HOURS).length,
          },
          {
            label: 'Over 48 hours (late)',
            count: unanswered.filter((t) => age(t) >= ACK_HOURS).length,
          },
        ],
        pastResolveDate: tickets.filter((t) => age(t) >= 30 * 24).length,
        firstResponseHours:
          firstReplies[0]?.hours === null || firstReplies[0]?.hours === undefined
            ? null
            : Math.round(firstReplies[0].hours * 10) / 10,
        disputedValuePaise: Number(disputed[0]?.value ?? 0),
        oldest: oldest.map((t) => ({ ...t, customer: t.user.fullName, user: undefined })),
      },
      returns: {
        requested: refunds(ReturnStatus.REQUESTED)?._count._all ?? 0,
        inProgress:
          (refunds(ReturnStatus.APPROVED)?._count._all ?? 0) +
          (refunds(ReturnStatus.PICKED_UP)?._count._all ?? 0),
        /** Received back and waiting for the refund. */
        refundsWaiting: refunds(ReturnStatus.RECEIVED)?._count._all ?? 0,
        refundsWaitingPaise: refunds(ReturnStatus.RECEIVED)?._sum.refundAmountPaise ?? 0,
        refundApprovals,
      },
      finance: {
        payoutRunsWaiting: runsWaiting._count._all,
        payoutRunsWaitingPaise: runsWaiting._sum.netPaise ?? 0,
        transfersToMake: runsToPay._count._all,
        transfersToMakePaise: runsToPay._sum.netPaise ?? 0,
        openChargebacks: chargebacks._count._all,
        openChargebacksPaise: chargebacks._sum.amountPaise ?? 0,
        codOutstandingPaise: cod.totals.outstandingPaise,
        codOverdue: cod.totals.overdue,
        codOverduePaise: cod.totals.overduePaise,
        unmatchedBankLines: unmatchedBank,
        unreconciledPaise,
        writeOffsWaiting,
      },
      csat: {
        answered: csat._count._all,
        average: csat._avg.rating === null ? null : Math.round(csat._avg.rating * 10) / 10,
      },
      orders: {
        waitingAcceptance: liveCount(SubOrderStatus.PLACED),
        lateAcceptance,
        inProgress:
          liveCount(SubOrderStatus.CONFIRMED) +
          liveCount(SubOrderStatus.PACKED) +
          liveCount(SubOrderStatus.SHIPPED),
        outForDelivery: liveCount(SubOrderStatus.OUT_FOR_DELIVERY),
        lateDelivery,
        acceptMinutes: sla.acceptMinutes,
      },
    };
  }

  /** Orders still moving, with the deadline each one has to meet. Contacts are masked. */
  async liveOrders(query: LiveOrdersQuery) {
    const now = Date.now();
    const { sla } = await this.site.get('routing');
    const acceptMs = sla.acceptMinutes * 60_000;
    const soon = DUE_SOON_MINUTES * 60_000;
    const q = query.q?.trim();
    const statusFilter: Prisma.SubOrderWhereInput = query.status
      ? { status: query.status }
      : { status: { in: [...LIVE_STATUSES] } };
    const slaFilter: Prisma.SubOrderWhereInput =
      query.sla === 'breached'
        ? {
            OR: [
              { status: SubOrderStatus.PLACED, createdAt: { lt: new Date(now - acceptMs) } },
              { status: { not: SubOrderStatus.PLACED }, expectedDeliveryAt: { lt: new Date(now) } },
            ],
          }
        : query.sla === 'due_soon'
          ? {
              OR: [
                {
                  status: SubOrderStatus.PLACED,
                  createdAt: { gte: new Date(now - acceptMs), lt: new Date(now - acceptMs + soon) },
                },
                {
                  status: { not: SubOrderStatus.PLACED },
                  expectedDeliveryAt: { gte: new Date(now), lt: new Date(now + 2 * HOUR) },
                },
              ],
            }
          : {};
    const where: Prisma.SubOrderWhereInput = {
      AND: [
        statusFilter,
        slaFilter,
        ...(q
          ? [
              {
                OR: [
                  { subOrderNumber: { contains: q.toUpperCase() } },
                  { order: { orderNumber: { contains: q.toUpperCase() } } },
                  { awb: { contains: q.toUpperCase() } },
                  { vendor: { displayName: { contains: q, mode: 'insensitive' as const } } },
                  {
                    vendor: { organization: { trustlonId: q.replace(/[\s-]/g, '').toUpperCase() } },
                  },
                  { order: { user: { fullName: { contains: q, mode: 'insensitive' as const } } } },
                ],
              },
            ]
          : []),
      ],
    };
    const [rows, total, counts] = await Promise.all([
      this.prisma.subOrder.findMany({
        where,
        orderBy: { createdAt: 'asc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        select: {
          id: true,
          subOrderNumber: true,
          status: true,
          totalPaise: true,
          courierName: true,
          awb: true,
          expectedDeliveryAt: true,
          createdAt: true,
          order: {
            select: {
              id: true,
              orderNumber: true,
              paymentMethod: true,
              shippingAddress: true,
              user: { select: { fullName: true, mobile: true } },
            },
          },
          vendor: {
            select: {
              id: true,
              displayName: true,
              isPlatformOwned: true,
              owner: { select: { mobile: true } },
              organization: { select: { trustlonId: true } },
            },
          },
          _count: { select: { items: true } },
        },
      }),
      this.prisma.subOrder.count({ where }),
      this.prisma.subOrder.groupBy({
        by: ['status'],
        where: { status: { in: [...LIVE_STATUSES] } },
        _count: { _all: true },
      }),
    ]);
    return {
      ...toPage(
        rows.map((s) => {
          const accepting = s.status === SubOrderStatus.PLACED;
          const deadline = accepting
            ? new Date(s.createdAt.getTime() + acceptMs)
            : s.expectedDeliveryAt;
          const address = (s.order.shippingAddress ?? {}) as { city?: string; pincode?: string };
          return {
            id: s.id,
            subOrderNumber: s.subOrderNumber,
            orderId: s.order.id,
            orderNumber: s.order.orderNumber,
            status: s.status,
            totalPaise: s.totalPaise,
            items: s._count.items,
            paymentMethod: s.order.paymentMethod,
            placedAt: s.createdAt,
            courier: s.courierName ? { name: s.courierName, awb: s.awb } : null,
            /** What the deadline is for: the seller accepting, or the delivery. */
            deadlineFor: accepting ? 'ACCEPTANCE' : 'DELIVERY',
            deadline,
            breached: deadline ? deadline.getTime() < now : false,
            customer: {
              name: s.order.user.fullName,
              mobile: maskMobile(s.order.user.mobile),
              city: address.city ?? null,
              pincode: address.pincode ?? null,
            },
            seller: {
              id: s.vendor.id,
              name: s.vendor.displayName,
              trustlonId: s.vendor.organization?.trustlonId ?? null,
              official: s.vendor.isPlatformOwned,
              mobile: maskMobile(s.vendor.owner?.mobile),
            },
          };
        }),
        total,
        query.page,
        query.pageSize,
      ),
      counts: Object.fromEntries(counts.map((c) => [c.status, c._count._all])),
      acceptMinutes: sla.acceptMinutes,
    };
  }
}
