import { Injectable, NotFoundException } from '@nestjs/common';
import { OrgType, TicketStatus, UserRole } from '@prisma/client';
import { PrismaService } from '../../../infrastructure/database/prisma.service';
import { Actor, AuditService } from '../../../common/admin/audit.service';
import { STAFF_ROLES } from '../../../common/admin/permissions';
import { CannedReplyDto, LookupQuery } from '../dto/admin-support-ops.dto';
import { maskMobile } from './support-ops.service';

/** "priya.sharma@gmail.com" → "pr•••••••@gmail.com". */
export function maskEmail(email: string | null | undefined): string | null {
  if (!email) return null;
  const [name, domain] = email.split('@');
  if (!domain) return '••••';
  return `${name.slice(0, 2)}${'•'.repeat(Math.max(3, name.length - 2))}@${domain}`;
}

/** Support tools (panel design page 7): canned replies and a masked customer/partner lookup. */
@Injectable()
export class SupportToolsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  cannedReplies() {
    return this.prisma.cannedReply.findMany({ orderBy: [{ uses: 'desc' }, { title: 'asc' }] });
  }

  async saveCannedReply(id: string | null, dto: CannedReplyDto, actor: Actor) {
    const data = { title: dto.title, body: dto.body, category: dto.category ?? null };
    if (id && !(await this.prisma.cannedReply.findUnique({ where: { id } })))
      throw new NotFoundException('Reply not found');
    const reply = id
      ? await this.prisma.cannedReply.update({ where: { id }, data })
      : await this.prisma.cannedReply.create({ data: { ...data, createdById: actor.id } });
    await this.audit.log(actor, {
      action: id ? 'canned_reply.update' : 'canned_reply.create',
      entity: 'canned_reply',
      entityId: reply.id,
      summary: reply.title,
    });
    return reply;
  }

  async deleteCannedReply(id: string, actor: Actor) {
    const reply = await this.prisma.cannedReply.findUnique({ where: { id } });
    if (!reply) throw new NotFoundException('Reply not found');
    await this.prisma.cannedReply.delete({ where: { id } });
    await this.audit.log(actor, {
      action: 'canned_reply.delete',
      entity: 'canned_reply',
      entityId: id,
      summary: reply.title,
    });
  }

  /** Counts a use, so the most used replies come first. */
  async useCannedReply(id: string) {
    await this.prisma.cannedReply.updateMany({ where: { id }, data: { uses: { increment: 1 } } });
  }

  /**
   * Finds customers and partners by name, order number, email, mobile or Trustlon ID.
   * Contact details come back masked; the lookup itself is written to the audit log.
   */
  async lookup(query: LookupQuery, actor: Actor) {
    const q = query.q.trim();
    const digits = q.replace(/\D/g, '');
    const upper = q.replace(/[\s-]/g, '').toUpperCase();
    const [customers, orgs] = await Promise.all([
      this.prisma.user.findMany({
        where: {
          deletedAt: null,
          role: { notIn: STAFF_ROLES },
          OR: [
            { fullName: { contains: q, mode: 'insensitive' } },
            { email: { equals: q.toLowerCase() } },
            ...(digits.length >= 10 ? [{ mobile: { endsWith: digits.slice(-10) } }] : []),
            { orders: { some: { orderNumber: q.toUpperCase() } } },
          ],
        },
        take: 20,
        select: {
          id: true,
          fullName: true,
          email: true,
          mobile: true,
          role: true,
          status: true,
          createdAt: true,
          _count: { select: { orders: true } },
        },
      }),
      this.prisma.organization.findMany({
        where: {
          orgType: { not: OrgType.PLATFORM },
          OR: [
            { name: { contains: q, mode: 'insensitive' } },
            { trustlonId: upper },
            { gstin: upper },
          ],
        },
        take: 20,
        select: {
          id: true,
          trustlonId: true,
          name: true,
          orgType: true,
          partnerType: true,
          status: true,
          city: true,
          contactName: true,
          contactEmail: true,
          contactMobile: true,
        },
      }),
    ]);
    const openTickets = await this.prisma.supportTicket.groupBy({
      by: ['userId'],
      where: {
        userId: { in: customers.map((c) => c.id) },
        status: {
          in: [TicketStatus.OPEN, TicketStatus.IN_PROGRESS, TicketStatus.AWAITING_CUSTOMER],
        },
      },
      _count: { _all: true },
    });
    const ticketsBy = new Map(openTickets.map((t) => [t.userId, t._count._all]));
    await this.audit.log(actor, {
      action: 'support.lookup',
      entity: 'lookup',
      summary: q.slice(0, 120),
    });
    return {
      customers: customers.map((c) => ({
        id: c.id,
        name: c.fullName,
        email: maskEmail(c.email),
        mobile: maskMobile(c.mobile),
        kind: c.role === UserRole.CUSTOMER ? 'Customer' : 'Seller account',
        status: c.status,
        orders: c._count.orders,
        openTickets: ticketsBy.get(c.id) ?? 0,
        joinedAt: c.createdAt,
      })),
      partners: orgs.map((o) => ({
        id: o.id,
        trustlonId: o.trustlonId,
        name: o.name,
        orgType: o.orgType,
        partnerType: o.partnerType,
        status: o.status,
        city: o.city,
        contactName: o.contactName,
        contactEmail: maskEmail(o.contactEmail),
        contactMobile: maskMobile(o.contactMobile),
      })),
    };
  }
}
