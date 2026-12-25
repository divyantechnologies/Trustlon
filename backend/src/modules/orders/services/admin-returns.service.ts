import { Injectable, NotFoundException, OnModuleInit } from '@nestjs/common';
import { Prisma, ReturnStatus } from '@prisma/client';
import { PrismaService } from '../../../infrastructure/database/prisma.service';
import { Actor, AuditService } from '../../../common/admin/audit.service';
import { skip } from '../../../common/dto/admin-list.query';
import { toPage } from '../../../utils/pagination';
import { FileStorage } from '../../../infrastructure/storage/file-storage';
import { RETURN_REASON_LABELS, RETURN_TRANSITIONS } from '../helpers/return-rules';
import { ReturnsService } from './returns.service';
import { ApprovalsService } from '../../platform/services/approvals.service';
import { ADMIN_RETURN_ACTIONS, ReturnListQuery, ReturnTransitionDto } from '../dto/admin-returns.dto';

/** Returns & Refunds (SRS Module 3, 3.4.3): customer returns with photo evidence. */
@Injectable()
export class AdminReturnsService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly returns: ReturnsService,
    private readonly storage: FileStorage,
    private readonly audit: AuditService,
    private readonly approvals: ApprovalsService,
  ) {}

  /** A refund above the approval limit runs once a support lead approves it (panel design page 9). */
  onModuleInit() {
    this.approvals.register('refund.above_limit', async (request, checker) => {
      const dto = request.newValue as unknown as ReturnTransitionDto;
      await this.apply(request.entityId, dto, checker);
    });
  }

  async list(query: ReturnListQuery) {
    const q = query.q?.trim();
    const where: Prisma.ReturnRequestWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      ...(q
        ? {
            OR: [
              { returnNumber: { contains: q, mode: 'insensitive' } },
              { subOrder: { subOrderNumber: { contains: q, mode: 'insensitive' } } },
              { subOrder: { vendor: { displayName: { contains: q, mode: 'insensitive' } } } },
              { user: { fullName: { contains: q, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };
    const [rows, total, counts] = await Promise.all([
      this.prisma.returnRequest.findMany({
        where,
        orderBy: { requestedAt: 'desc' },
        skip: skip(query),
        take: query.pageSize,
        include: {
          user: { select: { fullName: true } },
          subOrder: {
            select: {
              subOrderNumber: true,
              orderId: true,
              vendor: { select: { displayName: true } },
            },
          },
          _count: { select: { photos: true, items: true } },
        },
      }),
      this.prisma.returnRequest.count({ where }),
      this.prisma.returnRequest.groupBy({ by: ['status'], _count: { _all: true } }),
    ]);
    const items = rows.map((r) => ({
      id: r.id,
      returnNumber: r.returnNumber,
      status: r.status,
      reason: RETURN_REASON_LABELS[r.reason] ?? r.reason,
      customer: r.user.fullName,
      dealer: r.subOrder.vendor.displayName,
      subOrderNumber: r.subOrder.subOrderNumber,
      orderId: r.subOrder.orderId,
      refundMethod: r.refundMethod,
      refundAmountPaise: r.refundAmountPaise,
      photos: r._count.photos,
      items: r._count.items,
      requestedAt: r.requestedAt,
    }));
    return {
      ...toPage(items, total, query.page, query.pageSize),
      counts: Object.fromEntries(counts.map((c) => [c.status, c._count._all])),
    };
  }

  async detail(id: string) {
    const r = await this.prisma.returnRequest.findUnique({
      where: { id },
      include: {
        user: { select: { id: true, fullName: true, mobile: true, email: true } },
        subOrder: {
          select: {
            subOrderNumber: true,
            orderId: true,
            deliveredAt: true,
            order: { select: { orderNumber: true, paymentMethod: true } },
            vendor: { select: { id: true, displayName: true } },
          },
        },
        items: {
          include: {
            orderItem: { select: { productName: true, imageUrl: true, brand: true } },
          },
        },
        photos: { select: { id: true }, orderBy: { createdAt: 'asc' } },
        events: { orderBy: { occurredAt: 'asc' } },
      },
    });
    if (!r) throw new NotFoundException('Return not found');
    return {
      id: r.id,
      returnNumber: r.returnNumber,
      status: r.status,
      reason: RETURN_REASON_LABELS[r.reason] ?? r.reason,
      comments: r.comments,
      rejectionReason: r.rejectionReason,
      customer: r.user,
      dealer: r.subOrder.vendor,
      order: {
        id: r.subOrder.orderId,
        orderNumber: r.subOrder.order.orderNumber,
        subOrderNumber: r.subOrder.subOrderNumber,
        paymentMethod: r.subOrder.order.paymentMethod,
        deliveredAt: r.subOrder.deliveredAt,
      },
      pickupAddress: r.pickupAddress,
      pickupScheduledFor: r.pickupScheduledFor,
      refund: {
        method: r.refundMethod,
        amountPaise: r.refundAmountPaise,
        reference: r.refundReference,
        at: r.refundedAt,
      },
      items: r.items.map((i) => ({
        id: i.id,
        name: i.orderItem.productName,
        image: i.orderItem.imageUrl,
        brand: i.orderItem.brand,
        quantity: i.quantity,
        unitPricePaise: i.unitPricePaise,
      })),
      photos: r.photos.map((p) => p.id),
      events: r.events.map((e) => ({
        status: e.status,
        title: e.title,
        note: e.note,
        at: e.occurredAt,
      })),
      requestedAt: r.requestedAt,
      /** What staff can do next from this status. */
      actions: RETURN_TRANSITIONS[r.status].filter((s) =>
        (ADMIN_RETURN_ACTIONS as readonly ReturnStatus[]).includes(s),
      ),
    };
  }

  async photo(id: string, photoId: string) {
    const photo = await this.prisma.returnPhoto.findFirst({
      where: { id: photoId, returnId: id },
      select: { storageKey: true, contentType: true },
    });
    if (!photo) throw new NotFoundException('Photo not found');
    return { content: await this.storage.read(photo.storageKey), contentType: photo.contentType };
  }

  async transition(id: string, dto: ReturnTransitionDto, actor: Actor) {
    const ret = await this.prisma.returnRequest.findUnique({
      where: { id },
      select: { status: true, returnNumber: true, refundAmountPaise: true },
    });
    if (!ret) throw new NotFoundException('Return not found');
    if (dto.to === ReturnStatus.REFUNDED) {
      const policy = await this.approvals.policyFor('refund.above_limit', ret.refundAmountPaise);
      if (policy) {
        if (!RETURN_TRANSITIONS[ret.status]?.includes(dto.to)) return this.apply(id, dto, actor); // let the normal rules explain why it can't move
        return this.approvals.request(
          {
            action: policy.action,
            entity: 'return',
            entityId: id,
            summary: `Refund ₹${(ret.refundAmountPaise / 100).toLocaleString('en-IN')} for ${ret.returnNumber}`,
            oldValue: { status: ret.status },
            newValue: { ...dto },
            proof: dto.refundReference,
          },
          actor,
        );
      }
    }
    return this.apply(id, dto, actor);
  }

  private async apply(id: string, dto: ReturnTransitionDto, actor: Actor) {
    const before = await this.prisma.returnRequest.findUnique({
      where: { id },
      select: { status: true, returnNumber: true },
    });
    if (!before) throw new NotFoundException('Return not found');
    await this.returns.transition(id, dto.to, {
      note: dto.note,
      rejectionReason: dto.reason,
      refundReference: dto.refundReference,
    });
    await this.audit.log(actor, {
      action: `return.${dto.to.toLowerCase()}`,
      entity: 'return',
      entityId: id,
      summary: `${before.returnNumber}: ${before.status} → ${dto.to}`,
      reason: dto.reason ?? dto.note,
      before: { status: before.status },
      after: { status: dto.to, refundReference: dto.refundReference ?? null },
    });
    return this.detail(id);
  }
}
