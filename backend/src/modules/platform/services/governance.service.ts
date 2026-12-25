import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import {
  DataRequestStatus,
  OrgApplicationStatus,
  OrgType,
  Prisma,
  TicketAuthor,
  TicketStatus,
} from '@prisma/client';
import { PrismaService } from '../../../infrastructure/database/prisma.service';
import { Actor, AuditService } from '../../../common/admin/audit.service';
import { toCsv } from '../../../utils/csv';
import { toPage } from '../../../utils/pagination';
import { SiteSettingsService } from '../../site/services/site-settings.service';
import { istDayStart, istToday, resolveRange } from '../../../common/dto/admin-shared.dto';
import {
  AcknowledgeDto,
  AnalyticsQuery,
  ComplianceRuleDto,
  CreateDataRequestDto,
  DataRequestQuery,
  GrievanceQuery,
  LabelVendorDto,
  PlanDto,
  ResolveDataRequestDto,
  SlaQuery,
} from '../dto/platform.dto';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** Legal timers for grievances: acknowledge within 48 hours, resolve within one month. */
const ACK_HOURS = 48;
const RESOLVE_DAYS = 30;
/** DPDP requests are answered within 30 days. */
const DPDP_DAYS = 30;

/**
 * The rest of the Platform Super Admin (panel design page 3): category compliance rules, SLA
 * breaches, the grievance officer desk, DPDP requests, plans, label vendors and analytics.
 */
@Injectable()
export class GovernanceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly site: SiteSettingsService,
  ) {}

  /* Catalog governance: category compliance rules */

  async rules() {
    const rows = await this.prisma.categoryComplianceRule.findMany({
      orderBy: [{ category: { name: 'asc' } }, { requirement: 'asc' }],
      include: { category: { select: { id: true, name: true } } },
    });
    return { items: rows };
  }

  async saveRule(dto: ComplianceRuleDto, actor: Actor) {
    const category = await this.prisma.category.findUnique({ where: { id: dto.categoryId } });
    if (!category) throw new BadRequestException('Choose a category');
    const declarations = [...new Set(dto.declarations.map((d) => d.trim()).filter(Boolean))];
    const rule = await this.prisma.categoryComplianceRule.upsert({
      where: {
        categoryId_requirement: { categoryId: dto.categoryId, requirement: dto.requirement },
      },
      create: {
        categoryId: dto.categoryId,
        requirement: dto.requirement,
        declarations,
        holdListings: dto.holdListings ?? true,
      },
      update: { declarations, holdListings: dto.holdListings ?? true },
    });
    await this.audit.log(actor, {
      action: 'compliance_rule.save',
      entity: 'category',
      entityId: dto.categoryId,
      summary: `${category.name}: ${dto.requirement}`,
      after: { declarations, holdListings: rule.holdListings },
    });
    return rule;
  }

  async deleteRule(id: string, actor: Actor) {
    const rule = await this.prisma.categoryComplianceRule.findUnique({
      where: { id },
      include: { category: { select: { name: true } } },
    });
    if (!rule) throw new NotFoundException('Rule not found');
    await this.prisma.categoryComplianceRule.delete({ where: { id } });
    await this.audit.log(actor, {
      action: 'compliance_rule.delete',
      entity: 'category',
      entityId: rule.categoryId,
      summary: `${rule.category.name}: ${rule.requirement}`,
    });
  }

  /* Commerce monitor: SLA breaches by organization */

  async sla(query: SlaQuery) {
    const range = resolveRange(query);
    const { sla } = await this.site.get('routing');
    const rows = await this.prisma.$queryRaw<
      Array<{
        vendor_id: string;
        name: string;
        own: boolean;
        orders: number;
        late_accept: number;
        late_delivery: number;
        waiting: number;
      }>
    >`
      WITH accepted AS (
        SELECT e.sub_order_id, MIN(e.occurred_at) AS at
        FROM shipment_events e WHERE e.status = 'CONFIRMED' GROUP BY e.sub_order_id
      )
      SELECT v.id::text AS vendor_id, v.display_name AS name, v.is_platform_owned AS own,
             COUNT(*)::int AS orders,
             COUNT(*) FILTER (WHERE a.at IS NOT NULL
               AND a.at > s.created_at + make_interval(mins => ${sla.acceptMinutes}::int))::int AS late_accept,
             COUNT(*) FILTER (WHERE s.expected_delivery_at IS NOT NULL AND (
               (s.delivered_at IS NOT NULL AND s.delivered_at > s.expected_delivery_at)
               OR (s.delivered_at IS NULL AND s.status NOT IN ('CANCELLED', 'RETURNED') AND s.expected_delivery_at < now())
             ))::int AS late_delivery,
             COUNT(*) FILTER (WHERE s.status = 'PLACED'
               AND s.created_at < now() - make_interval(mins => ${sla.acceptMinutes}::int))::int AS waiting
      FROM sub_orders s
      JOIN vendors v ON v.id = s.vendor_id
      LEFT JOIN accepted a ON a.sub_order_id = s.id
      WHERE s.created_at >= ${range.start} AND s.created_at < ${range.end} AND s.status <> 'CANCELLED'
      GROUP BY v.id, v.display_name, v.is_platform_owned`;
    const orgs = await this.prisma.organization.findMany({
      where: { vendorId: { in: rows.map((r) => r.vendor_id) } },
      select: { id: true, vendorId: true, orgType: true, partnerType: true },
    });
    const byVendor = new Map(orgs.map((o) => [o.vendorId, o]));
    const items = rows
      .map((r) => {
        const breaches = r.late_accept + r.late_delivery + r.waiting;
        return {
          vendorId: r.vendor_id,
          organizationId: byVendor.get(r.vendor_id)?.id ?? null,
          name: r.name,
          orgType: byVendor.get(r.vendor_id)?.orgType ?? (r.own ? OrgType.BRAND : OrgType.PARTNER),
          partnerType: byVendor.get(r.vendor_id)?.partnerType ?? null,
          orders: r.orders,
          lateAcceptance: r.late_accept,
          lateDelivery: r.late_delivery,
          waitingNow: r.waiting,
          breaches,
          breachRatePercent: r.orders ? Math.round((breaches / r.orders) * 1000) / 10 : 0,
        };
      })
      .sort((a, b) => b.breachRatePercent - a.breachRatePercent || b.breaches - a.breaches);
    return { range: { from: range.from, to: range.to }, acceptMinutes: sla.acceptMinutes, items };
  }

  /* Tax and compliance: grievance officer desk */

  async grievances(query: GrievanceQuery) {
    const open = [TicketStatus.OPEN, TicketStatus.IN_PROGRESS];
    const where: Prisma.SupportTicketWhereInput = {
      status: { in: open },
      ...(query.q
        ? {
            OR: [
              { ticketNumber: { contains: query.q, mode: 'insensitive' } },
              { subject: { contains: query.q, mode: 'insensitive' } },
              { user: { fullName: { contains: query.q, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };
    const tickets = await this.prisma.supportTicket.findMany({
      where,
      orderBy: { createdAt: 'asc' },
      take: 500,
      include: {
        user: { select: { id: true, fullName: true } },
        messages: {
          where: { authorType: TicketAuthor.AGENT },
          orderBy: { createdAt: 'asc' },
          take: 1,
          select: { createdAt: true },
        },
      },
    });
    const now = Date.now();
    let items = tickets.map((t) => {
      const ackDue = new Date(t.createdAt.getTime() + ACK_HOURS * HOUR);
      const resolveDue = new Date(t.createdAt.getTime() + RESOLVE_DAYS * DAY);
      const acknowledgedAt = t.messages[0]?.createdAt ?? null;
      return {
        id: t.id,
        ticketNumber: t.ticketNumber,
        subject: t.subject,
        category: t.category,
        status: t.status,
        customer: t.user,
        createdAt: t.createdAt,
        acknowledgedAt,
        ackDue,
        resolveDue,
        ackBreached: acknowledgedAt ? acknowledgedAt > ackDue : now > ackDue.getTime(),
        resolveBreached: now > resolveDue.getTime(),
        hoursToAck: acknowledgedAt ? null : Math.round((ackDue.getTime() - now) / HOUR),
      };
    });
    if (query.breachedOnly) items = items.filter((i) => i.ackBreached || i.resolveBreached);
    const page = items.slice((query.page - 1) * query.pageSize, query.page * query.pageSize);
    return {
      ...toPage(page, items.length, query.page, query.pageSize),
      totals: {
        open: items.length,
        notAcknowledged: items.filter((i) => !i.acknowledgedAt).length,
        breached: items.filter((i) => i.ackBreached || i.resolveBreached).length,
      },
    };
  }

  async acknowledge(ticketId: string, dto: AcknowledgeDto, actor: Actor) {
    const ticket = await this.prisma.supportTicket.findUnique({ where: { id: ticketId } });
    if (!ticket) throw new NotFoundException('Ticket not found');
    const staff = await this.prisma.user.findUnique({
      where: { id: actor.id },
      select: { fullName: true },
    });
    const first = (staff?.fullName ?? 'Trustlon').split(' ')[0];
    await this.prisma.$transaction(async (tx) => {
      await tx.ticketMessage.create({
        data: {
          ticketId,
          authorType: TicketAuthor.AGENT,
          authorName: `${first}, Grievance Officer`,
          body: dto.message,
        },
      });
      await tx.supportTicket.update({
        where: { id: ticketId },
        data: { status: TicketStatus.IN_PROGRESS, lastMessageAt: new Date() },
      });
      await this.audit.log(
        actor,
        {
          action: 'grievance.acknowledge',
          entity: 'ticket',
          entityId: ticketId,
          summary: ticket.ticketNumber,
        },
        tx,
      );
    });
    return { acknowledged: true };
  }

  /* Tax and compliance: DPDP requests */

  async dataRequests(query: DataRequestQuery) {
    const where: Prisma.DataRequestWhereInput = query.status ? { status: query.status } : {};
    const [rows, total, deletions] = await Promise.all([
      this.prisma.dataRequest.findMany({
        where,
        orderBy: [{ status: 'asc' }, { dueAt: 'asc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.prisma.dataRequest.count({ where }),
      this.prisma.accountDeletion.count(),
    ]);
    const users = await this.prisma.user.findMany({
      where: { id: { in: rows.map((r) => r.userId) } },
      select: { id: true, fullName: true, email: true, mobile: true },
    });
    const byId = new Map(users.map((u) => [u.id, u]));
    return {
      ...toPage(
        rows.map((r) => ({
          ...r,
          customer: byId.get(r.userId) ?? null,
          overdue: r.status === DataRequestStatus.OPEN && r.dueAt < new Date(),
        })),
        total,
        query.page,
        query.pageSize,
      ),
      /** Erasures customers started themselves from their account settings. */
      selfServiceErasures: deletions,
    };
  }

  async createDataRequest(dto: CreateDataRequestDto, actor: Actor) {
    const value = dto.customer.trim().toLowerCase();
    const digits = value.replace(/\D/g, '');
    const user = await this.prisma.user.findFirst({
      where: value.includes('@') ? { email: value } : { mobile: { endsWith: digits.slice(-10) } },
      select: { id: true, fullName: true },
    });
    if (!user) throw new BadRequestException('No customer with this email or mobile');
    const request = await this.prisma.dataRequest.create({
      data: {
        userId: user.id,
        type: dto.type,
        details: dto.details,
        dueAt: new Date(Date.now() + DPDP_DAYS * DAY),
      },
    });
    await this.audit.log(actor, {
      action: 'dpdp.create',
      entity: 'customer',
      entityId: user.id,
      summary: `${dto.type} request for ${user.fullName}`,
    });
    return request;
  }

  async resolveDataRequest(id: string, dto: ResolveDataRequestDto, actor: Actor) {
    const request = await this.prisma.dataRequest.findUnique({ where: { id } });
    if (!request) throw new NotFoundException('Request not found');
    if (request.status !== DataRequestStatus.OPEN) throw new BadRequestException('Already closed');
    const updated = await this.prisma.dataRequest.update({
      where: { id },
      data: { status: dto.status, resolution: dto.resolution, resolvedAt: new Date() },
    });
    await this.audit.log(actor, {
      action: `dpdp.${dto.status.toLowerCase()}`,
      entity: 'customer',
      entityId: request.userId,
      summary: `${request.type} request`,
      reason: dto.resolution,
    });
    return updated;
  }

  /* Plans and billing */

  async plans() {
    const plans = await this.prisma.plan.findMany({
      orderBy: { monthlyPaise: 'asc' },
      include: { _count: { select: { organizations: true } } },
    });
    const subscribers = await this.prisma.organization.findMany({
      where: { planId: { not: null } },
      orderBy: { name: 'asc' },
      select: {
        id: true,
        name: true,
        orgType: true,
        status: true,
        planRenewsAt: true,
        plan: { select: { id: true, name: true, monthlyPaise: true } },
      },
    });
    return {
      plans: plans.map((p) => ({ ...p, subscribers: p._count.organizations })),
      subscriptions: subscribers,
      monthlyRecurringPaise: subscribers.reduce((t, s) => t + (s.plan?.monthlyPaise ?? 0), 0),
    };
  }

  async savePlan(id: string | null, dto: PlanDto, actor: Actor) {
    const data = {
      code: dto.code,
      name: dto.name,
      monthlyPaise: dto.monthlyPaise,
      serializedUnitsIncluded: dto.serializedUnitsIncluded,
      apiCallsIncluded: dto.apiCallsIncluded,
      active: dto.active ?? true,
    };
    const clash = await this.prisma.plan.findUnique({ where: { code: dto.code } });
    if (clash && clash.id !== id) throw new BadRequestException('Another plan uses this code');
    const plan = id
      ? await this.prisma.plan.update({ where: { id }, data })
      : await this.prisma.plan.create({ data });
    await this.audit.log(actor, {
      action: id ? 'plan.update' : 'plan.create',
      entity: 'plan',
      entityId: plan.id,
      summary: plan.name,
      after: data,
    });
    return plan;
  }

  /* Trust and authenticity: label and NFC vendors */

  labelVendors() {
    return this.prisma.labelVendor.findMany({ orderBy: [{ active: 'desc' }, { name: 'asc' }] });
  }

  async saveLabelVendor(id: string | null, dto: LabelVendorDto, actor: Actor) {
    const data = {
      name: dto.name,
      gstin: dto.gstin,
      contact: dto.contact,
      active: dto.active ?? true,
    };
    const vendor = id
      ? await this.prisma.labelVendor.update({ where: { id }, data })
      : await this.prisma.labelVendor.create({ data });
    await this.audit.log(actor, {
      action: id ? 'label_vendor.update' : 'label_vendor.create',
      entity: 'label_vendor',
      entityId: vendor.id,
      summary: vendor.name,
      after: data,
    });
    return vendor;
  }

  /* Analytics */

  /** GMV, commission and take rate per month, plus the onboarding funnel. */
  async analytics(query: AnalyticsQuery) {
    const today = istToday();
    const monthIndex =
      Number(today.slice(0, 4)) * 12 + Number(today.slice(5, 7)) - 1 - (query.months - 1);
    const firstMonth = `${Math.floor(monthIndex / 12)}-${String((monthIndex % 12) + 1).padStart(2, '0')}-01`;
    const start = istDayStart(firstMonth);
    const rules = await this.site.get('business-rules');
    const defaultBps = Math.round(rules.defaultCommissionPercent * 100);
    const months = await this.prisma.$queryRaw<
      Array<{ month: string; gmv: bigint; partner_gmv: bigint; commission: bigint; orders: number }>
    >`
      SELECT to_char(((o.placed_at AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Kolkata'), 'YYYY-MM') AS month,
             SUM(i.unit_price_paise * i.quantity)::bigint AS gmv,
             SUM(CASE WHEN v.is_platform_owned THEN 0 ELSE i.unit_price_paise * i.quantity END)::bigint AS partner_gmv,
             SUM(CASE WHEN v.is_platform_owned THEN 0 ELSE
                 i.unit_price_paise * i.quantity * COALESCE(v.commission_bps, c.commission_bps, pc.commission_bps, ${defaultBps}) / 10000
             END)::bigint AS commission,
             COUNT(DISTINCT o.id)::int AS orders
      FROM order_items i
      JOIN sub_orders s ON s.id = i.sub_order_id
      JOIN orders o ON o.id = s.order_id
      JOIN vendors v ON v.id = s.vendor_id
      LEFT JOIN products p ON p.id = i.product_id
      LEFT JOIN categories c ON c.id = p.category_id
      LEFT JOIN categories pc ON pc.id = c.parent_id
      WHERE o.placed_at >= ${start} AND s.status NOT IN ('CANCELLED', 'RETURNED')
      GROUP BY 1 ORDER BY 1`;
    const series = months.map((m) => ({
      month: m.month,
      orders: m.orders,
      gmvPaise: Number(m.gmv),
      commissionPaise: Number(m.commission),
      takeRatePercent: Number(m.partner_gmv)
        ? Math.round((Number(m.commission) / Number(m.partner_gmv)) * 1000) / 10
        : 0,
    }));
    const [applied, approved, live, selling] = await Promise.all([
      this.prisma.organization.count({ where: { orgType: { not: OrgType.PLATFORM } } }),
      this.prisma.organization.count({
        where: {
          orgType: { not: OrgType.PLATFORM },
          applicationStatus: OrgApplicationStatus.APPROVED,
        },
      }),
      this.prisma.organization.count({
        where: {
          orgType: { not: OrgType.PLATFORM },
          applicationStatus: OrgApplicationStatus.APPROVED,
          status: 'LIVE',
        },
      }),
      this.prisma.$queryRaw<Array<{ n: number }>>`
        SELECT COUNT(DISTINCT o.id)::int AS n FROM organizations o
        JOIN sub_orders s ON s.vendor_id = o.vendor_id
        WHERE o.org_type <> 'PLATFORM'`,
    ]);
    if (query.format === 'csv')
      return toCsv(
        ['Month', 'Orders', 'GMV (Rs)', 'Commission (Rs)', 'Take rate (%)'],
        series.map((s) => [
          s.month,
          s.orders,
          (s.gmvPaise / 100).toFixed(2),
          (s.commissionPaise / 100).toFixed(2),
          s.takeRatePercent,
        ]),
      );
    return {
      series,
      funnel: [
        { step: 'Applied', count: applied },
        { step: 'Approved', count: approved },
        { step: 'Live', count: live },
        { step: 'Made a first sale', count: selling[0]?.n ?? 0 },
      ],
    };
  }
}
