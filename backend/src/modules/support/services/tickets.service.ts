import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, TicketAuthor, TicketChannel, TicketStatus, UserRole } from '@prisma/client';
import { randomInt } from 'crypto';
import { PrismaService } from '../../../infrastructure/database/prisma.service';
import { Actor, AuditService } from '../../../common/admin/audit.service';
import { toPage } from '../../../utils/pagination';
import { CallsCsatService } from './calls-csat.service';
import {
  CreateTicketDto,
  TicketAssignDto,
  TicketEscalateDto,
  TicketQuery,
  TicketReplyDto,
  TicketStatusDto,
} from '../../platform/dto/operations.dto';

const CHANNEL_LABEL: Record<TicketChannel, string> = {
  APP: 'the app',
  WHATSAPP: 'WhatsApp',
  EMAIL: 'email',
  PHONE: 'a phone call',
};

const OPEN: TicketStatus[] = [
  TicketStatus.OPEN,
  TicketStatus.IN_PROGRESS,
  TicketStatus.AWAITING_CUSTOMER,
];

/** All customer support tickets (Support and disputes). */
@Injectable()
export class AdminTicketsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly csat: CallsCsatService,
  ) {}

  async list(query: TicketQuery, viewerId?: string) {
    const q = query.q?.trim();
    const digits = q?.replace(/\D/g, '') ?? '';
    const where: Prisma.SupportTicketWhereInput = {
      ...(query.status
        ? { status: query.status }
        : query.state === 'open'
          ? { status: { in: OPEN } }
          : {}),
      ...(query.category ? { category: query.category } : {}),
      ...(query.channel ? { channel: query.channel } : {}),
      ...(query.assignee === 'me' && viewerId
        ? { assigneeId: viewerId }
        : query.assignee === 'none'
          ? { assigneeId: null }
          : {}),
      ...(query.flag === 'escalated' ? { escalatedTo: { not: null } } : {}),
      ...(q
        ? {
            OR: [
              { ticketNumber: { contains: q.toUpperCase() } },
              { subject: { contains: q, mode: 'insensitive' } },
              { user: { fullName: { contains: q, mode: 'insensitive' } } },
              { user: { email: { contains: q.toLowerCase() } } },
              ...(digits.length >= 6 ? [{ user: { mobile: { contains: digits } } }] : []),
              { order: { orderNumber: { contains: q.toUpperCase() } } },
            ],
          }
        : {}),
    };
    const [rows, total, byStatus, byChannel, mine] = await Promise.all([
      this.prisma.supportTicket.findMany({
        where,
        orderBy: { lastMessageAt: 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        include: {
          user: { select: { id: true, fullName: true, email: true, mobile: true } },
          order: { select: { id: true, orderNumber: true } },
          messages: {
            orderBy: { createdAt: 'desc' },
            take: 1,
            select: { authorType: true, createdAt: true },
          },
          _count: { select: { messages: true } },
        },
      }),
      this.prisma.supportTicket.count({ where }),
      this.prisma.supportTicket.groupBy({ by: ['status'], _count: { _all: true } }),
      this.prisma.supportTicket.groupBy({
        by: ['channel'],
        where: { status: { in: OPEN } },
        _count: { _all: true },
      }),
      viewerId
        ? this.prisma.supportTicket.count({
            where: { assigneeId: viewerId, status: { in: OPEN } },
          })
        : 0,
    ]);
    // First agent reply = the acknowledgement the e-commerce rules time (48 hours).
    const firstReplies = await this.prisma.ticketMessage.groupBy({
      by: ['ticketId'],
      where: { ticketId: { in: rows.map((r) => r.id) }, authorType: TicketAuthor.AGENT },
      _min: { createdAt: true },
    });
    const ackBy = new Map(firstReplies.map((f) => [f.ticketId, f._min.createdAt]));
    return {
      ...toPage(
        rows.map((t) => ({
          id: t.id,
          ticketNumber: t.ticketNumber,
          subject: t.subject,
          category: t.category,
          status: t.status,
          channel: t.channel,
          assigneeName: t.assigneeName,
          escalatedTo: t.escalatedTo,
          customer: t.user,
          order: t.order,
          messages: t._count.messages,
          lastFrom: t.messages[0]?.authorType ?? null,
          lastMessageAt: t.lastMessageAt,
          createdAt: t.createdAt,
          acknowledgedAt: ackBy.get(t.id) ?? null,
          ackDue: new Date(t.createdAt.getTime() + 48 * 3_600_000),
          resolveDue: new Date(t.createdAt.getTime() + 30 * 86_400_000),
        })),
        total,
        query.page,
        query.pageSize,
      ),
      totals: Object.fromEntries(byStatus.map((s) => [s.status, s._count._all])),
      /** Open tickets by where they came in. */
      byChannel: Object.fromEntries(byChannel.map((c) => [c.channel, c._count._all])),
      mine,
    };
  }

  async detail(id: string) {
    const ticket = await this.prisma.supportTicket.findUnique({
      where: { id },
      include: {
        user: { select: { id: true, fullName: true, email: true, mobile: true } },
        order: { select: { id: true, orderNumber: true, totalPaise: true, placedAt: true } },
        messages: {
          orderBy: { createdAt: 'asc' },
          include: { attachments: { select: { id: true, fileName: true, contentType: true } } },
        },
      },
    });
    if (!ticket) throw new NotFoundException('Ticket not found');
    const [csat, calls] = await Promise.all([
      this.csat.surveyForTicket(id),
      this.prisma.maskedCall.findMany({
        where: { ticketId: id },
        orderBy: { createdAt: 'desc' },
        take: 20,
      }),
    ]);
    return { ...ticket, csat, calls };
  }

  async reply(id: string, dto: TicketReplyDto, actor: Actor) {
    const ticket = await this.prisma.supportTicket.findUnique({ where: { id } });
    if (!ticket) throw new NotFoundException('Ticket not found');
    const staff = await this.prisma.user.findUnique({
      where: { id: actor.id },
      select: { fullName: true },
    });
    const status = dto.status ?? TicketStatus.AWAITING_CUSTOMER;
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      await tx.ticketMessage.create({
        data: {
          ticketId: id,
          authorType: TicketAuthor.AGENT,
          authorName:
            `${(staff?.fullName ?? 'Trustlon').split(' ')[0]} from Trustlon Support`.slice(0, 80),
          body: dto.message,
        },
      });
      await tx.supportTicket.update({
        where: { id },
        data: {
          status,
          lastMessageAt: now,
          ...(status === TicketStatus.RESOLVED ? { resolvedAt: now } : {}),
        },
      });
      if (status === TicketStatus.RESOLVED) await this.csat.sendSurvey(id, tx);
      await this.audit.log(
        actor,
        {
          action: 'ticket.reply',
          entity: 'ticket',
          entityId: id,
          summary: ticket.ticketNumber,
          before: { status: ticket.status },
          after: { status },
        },
        tx,
      );
    });
    return this.detail(id);
  }

  async setStatus(id: string, dto: TicketStatusDto, actor: Actor) {
    const ticket = await this.prisma.supportTicket.findUnique({ where: { id } });
    if (!ticket) throw new NotFoundException('Ticket not found');
    const now = new Date();
    await this.prisma.supportTicket.update({
      where: { id },
      data: {
        status: dto.status,
        ...(dto.status === TicketStatus.RESOLVED ? { resolvedAt: now } : {}),
        ...(dto.status === TicketStatus.CLOSED ? { closedAt: now } : {}),
      },
    });
    if (dto.status === TicketStatus.RESOLVED) await this.csat.sendSurvey(id);
    await this.audit.log(actor, {
      action: 'ticket.status',
      entity: 'ticket',
      entityId: id,
      summary: ticket.ticketNumber,
      before: { status: ticket.status },
      after: { status: dto.status },
    });
    return this.detail(id);
  }

  /** Staff who can take tickets, for the assign list. */
  agents() {
    return this.prisma.user.findMany({
      where: { role: { not: UserRole.CUSTOMER }, deletedAt: null },
      select: { id: true, fullName: true },
      orderBy: { fullName: 'asc' },
      take: 200,
    });
  }

  async assign(id: string, dto: TicketAssignDto, actor: Actor) {
    const ticket = await this.prisma.supportTicket.findUnique({ where: { id } });
    if (!ticket) throw new NotFoundException('Ticket not found');
    const agent = dto.assigneeId
      ? await this.prisma.user.findFirst({
          where: { id: dto.assigneeId, role: { not: UserRole.CUSTOMER } },
          select: { id: true, fullName: true },
        })
      : null;
    if (dto.assigneeId && !agent) throw new BadRequestException('Choose a staff member');
    await this.prisma.supportTicket.update({
      where: { id },
      data: {
        assigneeId: agent?.id ?? null,
        assigneeName: agent?.fullName.slice(0, 100) ?? null,
        ...(agent && ticket.status === TicketStatus.OPEN ? { status: TicketStatus.IN_PROGRESS } : {}),
      },
    });
    await this.audit.log(actor, {
      action: 'ticket.assign',
      entity: 'ticket',
      entityId: id,
      summary: `${ticket.ticketNumber} → ${agent?.fullName ?? 'nobody'}`,
      before: { assignee: ticket.assigneeName },
      after: { assignee: agent?.fullName ?? null },
    });
    return this.detail(id);
  }

  /** Hands the ticket up to the brand's team or Trustlon's platform team. */
  async escalate(id: string, dto: TicketEscalateDto, actor: Actor) {
    const ticket = await this.prisma.supportTicket.findUnique({ where: { id } });
    if (!ticket) throw new NotFoundException('Ticket not found');
    if (ticket.status === TicketStatus.CLOSED)
      throw new ConflictException('This ticket is closed');
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      await tx.supportTicket.update({
        where: { id },
        data: {
          escalatedTo: dto.to,
          escalationNote: dto.note,
          escalatedAt: now,
          status: TicketStatus.IN_PROGRESS,
          lastMessageAt: now,
        },
      });
      await tx.ticketMessage.create({
        data: {
          ticketId: id,
          authorType: TicketAuthor.SYSTEM,
          authorName: 'Trustlon Support',
          body:
            dto.to === 'BRAND'
              ? 'We’ve passed your request to the brand’s team. We’ll update you here.'
              : 'We’ve passed your request to our senior team. We’ll update you here.',
        },
      });
      await this.audit.log(
        actor,
        {
          action: 'ticket.escalate',
          entity: 'ticket',
          entityId: id,
          summary: `${ticket.ticketNumber} → ${dto.to.toLowerCase()}`,
          reason: dto.note,
        },
        tx,
      );
    });
    return this.detail(id);
  }

  /** Logs a request that came in on WhatsApp, email or phone as a ticket for that customer. */
  async createForCustomer(dto: CreateTicketDto, actor: Actor) {
    const key = dto.customer.trim();
    const digits = key.replace(/\D/g, '');
    const user = key.includes('@')
      ? await this.prisma.user.findFirst({
          where: { email: key.toLowerCase(), deletedAt: null },
          select: { id: true, fullName: true },
        })
      : digits.length >= 10
        ? await this.prisma.user.findFirst({
            where: { mobile: { endsWith: digits.slice(-10) }, deletedAt: null },
            select: { id: true, fullName: true },
          })
        : null;
    if (!user)
      throw new BadRequestException({
        message: 'No customer account with that mobile number or email',
        field: 'customer',
      });
    const order = dto.orderNumber
      ? await this.prisma.order.findFirst({
          where: { orderNumber: dto.orderNumber.toUpperCase(), userId: user.id },
          select: { id: true },
        })
      : null;
    if (dto.orderNumber && !order)
      throw new BadRequestException({
        message: 'That order isn’t on this customer’s account',
        field: 'orderNumber',
      });
    const staff = await this.prisma.user.findUnique({
      where: { id: actor.id },
      select: { fullName: true },
    });
    const now = new Date();
    const id = await this.prisma.$transaction(async (tx) => {
      let ticketId: string | null = null;
      for (let attempt = 0; attempt < 5 && !ticketId; attempt++) {
        const yy = String(now.getUTCFullYear()).slice(2);
        const mm = String(now.getUTCMonth() + 1).padStart(2, '0');
        const number = `ST${yy}${mm}${String(randomInt(0, 1_000_000)).padStart(6, '0')}`;
        if (await tx.supportTicket.findUnique({ where: { ticketNumber: number }, select: { id: true } }))
          continue;
        ticketId = (
          await tx.supportTicket.create({
            data: {
              ticketNumber: number,
              userId: user.id,
              category: dto.category,
              subject: dto.subject,
              orderId: order?.id ?? null,
              channel: dto.channel,
              assigneeId: actor.id,
              assigneeName: staff?.fullName?.slice(0, 100) ?? null,
              status: TicketStatus.IN_PROGRESS,
              lastMessageAt: now,
            },
            select: { id: true },
          })
        ).id;
      }
      if (!ticketId) throw new ConflictException('Please try again.');
      await tx.ticketMessage.create({
        data: { ticketId, authorType: TicketAuthor.CUSTOMER, authorName: user.fullName, body: dto.message },
      });
      await tx.ticketMessage.create({
        data: {
          ticketId,
          authorType: TicketAuthor.SYSTEM,
          authorName: 'Trustlon Support',
          body: `Request received on ${CHANNEL_LABEL[dto.channel]} and logged by our support team.`,
        },
      });
      await this.audit.log(
        actor,
        {
          action: 'ticket.create',
          entity: 'ticket',
          entityId: ticketId,
          summary: `${dto.channel.toLowerCase()}: ${dto.subject}`,
        },
        tx,
      );
      return ticketId;
    });
    return this.detail(id);
  }
}
