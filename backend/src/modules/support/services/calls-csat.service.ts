import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma, TicketAuthor } from '@prisma/client';
import { randomBytes } from 'crypto';
import type { Env } from '../../../config/env';
import { PrismaService } from '../../../infrastructure/database/prisma.service';
import { Actor, AuditService } from '../../../common/admin/audit.service';
import { toPage } from '../../../utils/pagination';
import { SiteSettingsService } from '../../site/services/site-settings.service';
import { CallQuery, CsatAnswerDto, CsatQuery, LogCallDto } from '../dto/admin-support-ops.dto';
import { maskMobile } from './support-ops.service';

/**
 * Call-masking log and CSAT surveys (panel design page 7, Support tools).
 * Calls go through the masking provider in Settings › API integrations; agents only ever see
 * the masked number and log the outcome here. A survey is sent when a ticket is resolved.
 */
@Injectable()
export class CallsCsatService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly site: SiteSettingsService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  /* Calls */

  private async provider() {
    const integrations = await this.site.get('integrations');
    const c = integrations.communications;
    return c.enabled ? c.provider : null;
  }

  async calls(query: CallQuery) {
    const q = query.q?.trim();
    const where: Prisma.MaskedCallWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      ...(q
        ? {
            OR: [
              { reference: { contains: q.toUpperCase() } },
              { partyName: { contains: q, mode: 'insensitive' } },
              { agentName: { contains: q, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [rows, total, provider] = await Promise.all([
      this.prisma.maskedCall.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.prisma.maskedCall.count({ where }),
      this.provider(),
    ]);
    return { ...toPage(rows, total, query.page, query.pageSize), provider };
  }

  /** Who the call was with, from a ticket number or an order number. Only masked numbers leave here. */
  private async party(reference: string, party: 'CUSTOMER' | 'PARTNER') {
    const ref = reference.trim().toUpperCase();
    const ticket = await this.prisma.supportTicket.findUnique({
      where: { ticketNumber: ref },
      select: {
        id: true,
        ticketNumber: true,
        orderId: true,
        user: { select: { fullName: true, mobile: true } },
      },
    });
    const orderId =
      ticket?.orderId ??
      (
        await this.prisma.order.findUnique({
          where: { orderNumber: ref },
          select: { id: true },
        })
      )?.id ??
      null;
    if (!ticket && !orderId) throw new NotFoundException('No ticket or order with that number');
    if (party === 'CUSTOMER') {
      const user =
        ticket?.user ??
        (
          await this.prisma.order.findUnique({
            where: { id: orderId! },
            select: { user: { select: { fullName: true, mobile: true } } },
          })
        )?.user;
      if (!user?.mobile) throw new BadRequestException('This customer has no mobile number');
      return {
        ticketId: ticket?.id ?? null,
        orderId,
        reference: ticket?.ticketNumber ?? ref,
        name: user.fullName ?? 'Customer',
        masked: maskMobile(user.mobile)!,
      };
    }
    if (!orderId) throw new BadRequestException('This ticket has no order, so there is no partner');
    const sub = await this.prisma.subOrder.findFirst({
      where: { orderId },
      orderBy: { createdAt: 'asc' },
      select: {
        vendor: { select: { displayName: true, owner: { select: { mobile: true } } } },
      },
    });
    if (!sub) throw new NotFoundException('Order has no partner');
    if (!sub.vendor.owner?.mobile)
      throw new BadRequestException('This partner has no mobile number on file');
    return {
      ticketId: ticket?.id ?? null,
      orderId,
      reference: ticket?.ticketNumber ?? ref,
      name: sub.vendor.displayName,
      masked: maskMobile(sub.vendor.owner.mobile)!,
    };
  }

  async logCall(dto: LogCallDto, actor: Actor) {
    const who = await this.party(dto.reference, dto.party);
    const staff = await this.prisma.user.findUnique({
      where: { id: actor.id },
      select: { fullName: true },
    });
    const call = await this.prisma.maskedCall.create({
      data: {
        ticketId: who.ticketId,
        orderId: who.orderId,
        reference: who.reference.slice(0, 24),
        party: dto.party,
        partyName: who.name.slice(0, 120),
        maskedTo: who.masked.slice(0, 20),
        provider: (await this.provider()) ?? 'MANUAL',
        status: dto.status,
        durationSec: dto.durationSec,
        outcome: dto.outcome,
        agentId: actor.id,
        agentName: staff?.fullName ?? null,
      },
    });
    await this.audit.log(actor, {
      action: 'call.log',
      entity: 'masked_call',
      entityId: call.id,
      summary: `${who.reference}: ${dto.party.toLowerCase()} call, ${dto.status.toLowerCase()}`,
    });
    return call;
  }

  /* CSAT */

  private surveyUrl(token: string) {
    const origin = (this.config.get('CORS_ORIGINS', { infer: true }) ?? 'http://localhost:3000')
      .split(',')[0]
      .trim()
      .replace(/\/$/, '');
    return `${origin}/feedback/${token}`;
  }

  /**
   * Sends the survey for a resolved ticket once: a message in the ticket thread with a link
   * the customer can open without signing in.
   */
  async sendSurvey(ticketId: string, tx: Prisma.TransactionClient = this.prisma) {
    if (await tx.csatSurvey.findUnique({ where: { ticketId }, select: { id: true } })) return;
    const token = randomBytes(18).toString('base64url');
    await tx.csatSurvey.create({ data: { ticketId, token } });
    await tx.ticketMessage.create({
      data: {
        ticketId,
        authorType: TicketAuthor.SYSTEM,
        authorName: 'Trustlon Support',
        body: `How did we do? Tell us in one tap: ${this.surveyUrl(token)}`,
      },
    });
  }

  async csat(query: CsatQuery) {
    const where: Prisma.CsatSurveyWhereInput =
      query.view === 'answered'
        ? { answeredAt: { not: null } }
        : query.view === 'waiting'
          ? { answeredAt: null }
          : query.view === 'unhappy'
            ? { rating: { lte: 2 } }
            : {};
    const since = new Date(Date.now() - 30 * 86_400_000);
    const [rows, total, sent, answered] = await Promise.all([
      this.prisma.csatSurvey.findMany({
        where,
        orderBy: { sentAt: 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.prisma.csatSurvey.count({ where }),
      this.prisma.csatSurvey.count({ where: { sentAt: { gte: since } } }),
      this.prisma.csatSurvey.findMany({
        where: { sentAt: { gte: since }, rating: { not: null } },
        select: { rating: true },
      }),
    ]);
    const tickets = await this.prisma.supportTicket.findMany({
      where: { id: { in: rows.map((r) => r.ticketId) } },
      select: {
        id: true,
        ticketNumber: true,
        subject: true,
        category: true,
        user: { select: { fullName: true } },
      },
    });
    const byId = new Map(tickets.map((t) => [t.id, t]));
    const ratings = answered.map((a) => a.rating!);
    return {
      ...toPage(
        rows.map(({ token: _token, ...r }) => {
          const t = byId.get(r.ticketId);
          return {
            ...r,
            ticketNumber: t?.ticketNumber ?? null,
            subject: t?.subject ?? null,
            category: t?.category ?? null,
            customer: t?.user.fullName ?? null,
          };
        }),
        total,
        query.page,
        query.pageSize,
      ),
      summary: {
        sent,
        answered: ratings.length,
        responseRate: sent ? Math.round((ratings.length / sent) * 100) : null,
        average: ratings.length
          ? Math.round((ratings.reduce((t, r) => t + r, 0) / ratings.length) * 10) / 10
          : null,
        /** Share of answers rated 4 or 5. */
        satisfied: ratings.length
          ? Math.round((ratings.filter((r) => r >= 4).length / ratings.length) * 100)
          : null,
      },
    };
  }

  /** Survey for one ticket, for the ticket page. */
  surveyForTicket(ticketId: string) {
    return this.prisma.csatSurvey.findUnique({
      where: { ticketId },
      select: { rating: true, comment: true, sentAt: true, answeredAt: true },
    });
  }

  /* Public, by token */

  async publicSurvey(token: string) {
    const survey = await this.prisma.csatSurvey.findUnique({ where: { token } });
    if (!survey) throw new NotFoundException('This survey link isn’t valid');
    const ticket = await this.prisma.supportTicket.findUnique({
      where: { id: survey.ticketId },
      select: { ticketNumber: true, subject: true },
    });
    return {
      ticketNumber: ticket?.ticketNumber ?? null,
      subject: ticket?.subject ?? null,
      answered: Boolean(survey.answeredAt),
      rating: survey.rating,
    };
  }

  async answer(token: string, dto: CsatAnswerDto) {
    const survey = await this.prisma.csatSurvey.findUnique({ where: { token } });
    if (!survey) throw new NotFoundException('This survey link isn’t valid');
    if (survey.answeredAt) throw new BadRequestException('Thanks, you’ve already rated this');
    await this.prisma.csatSurvey.update({
      where: { id: survey.id },
      data: { rating: dto.rating, comment: dto.comment || null, answeredAt: new Date() },
    });
    return this.publicSurvey(token);
  }
}
