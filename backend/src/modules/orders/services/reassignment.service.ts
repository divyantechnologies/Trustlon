import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  Prisma,
  ProductStatus,
  ReassignmentKind,
  SubOrderStatus,
  VendorStatus,
} from '@prisma/client';
import { PrismaService } from '../../../infrastructure/database/prisma.service';
import { Actor, AuditService } from '../../../common/admin/audit.service';
import { toPage } from '../../../utils/pagination';
import { SiteSettingsService } from '../../site/services/site-settings.service';
import { ReassignDto, ReassignmentHistoryQuery, ReassignmentQueueQuery } from '../../support/dto/admin-support-ops.dto';
import { maskMobile } from '../../support/services/support-ops.service';

/** Orders can move to another seller only before the seller has packed them. */
const MOVABLE: SubOrderStatus[] = [SubOrderStatus.PLACED, SubOrderStatus.CONFIRMED];

const nameKey = (name: string) => name.trim().toLowerCase().replace(/\s+/g, ' ');

/** Great-circle distance in km. */
function distanceKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return Math.round(6371 * 2 * Math.asin(Math.sqrt(h)) * 10) / 10;
}

/**
 * Order reassignment (SRS 3.4.2 and 3.4.3; panel design page 7): move an order a dealer can't
 * fulfil to another nearby dealer or to the official brand store, and keep a log of every move.
 */
@Injectable()
export class ReassignmentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly site: SiteSettingsService,
  ) {}

  /** Orders that can still move; "missed" = not accepted within the SLA. */
  async queue(query: ReassignmentQueueQuery) {
    const { sla } = await this.site.get('routing');
    const acceptBy = new Date(Date.now() - sla.acceptMinutes * 60_000);
    const q = query.q?.trim();
    const where: Prisma.SubOrderWhereInput = {
      ...(query.view === 'missed'
        ? { status: SubOrderStatus.PLACED, createdAt: { lt: acceptBy } }
        : { status: { in: MOVABLE } }),
      ...(q
        ? {
            OR: [
              { subOrderNumber: { contains: q.toUpperCase() } },
              { order: { orderNumber: { contains: q.toUpperCase() } } },
              { vendor: { displayName: { contains: q, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };
    const [rows, total, missed] = await Promise.all([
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
          createdAt: true,
          order: {
            select: {
              id: true,
              orderNumber: true,
              shippingAddress: true,
              user: { select: { fullName: true, mobile: true } },
            },
          },
          vendor: { select: { id: true, displayName: true, isPlatformOwned: true } },
          _count: { select: { items: true } },
        },
      }),
      this.prisma.subOrder.count({ where }),
      this.prisma.subOrder.count({
        where: { status: SubOrderStatus.PLACED, createdAt: { lt: acceptBy } },
      }),
    ]);
    const moves = await this.prisma.orderReassignment.groupBy({
      by: ['subOrderId'],
      where: { subOrderId: { in: rows.map((r) => r.id) } },
      _count: { _all: true },
    });
    const movesBy = new Map(moves.map((m) => [m.subOrderId, m._count._all]));
    return {
      ...toPage(
        rows.map((s) => {
          const address = (s.order.shippingAddress ?? {}) as { city?: string; pincode?: string };
          return {
            id: s.id,
            subOrderNumber: s.subOrderNumber,
            orderId: s.order.id,
            orderNumber: s.order.orderNumber,
            status: s.status,
            totalPaise: s.totalPaise,
            items: s._count.items,
            placedAt: s.createdAt,
            missedSla: s.status === SubOrderStatus.PLACED && s.createdAt < acceptBy,
            minutesWaiting: Math.round((Date.now() - s.createdAt.getTime()) / 60_000),
            reassignedTimes: movesBy.get(s.id) ?? 0,
            seller: {
              id: s.vendor.id,
              name: s.vendor.displayName,
              official: s.vendor.isPlatformOwned,
            },
            customer: {
              name: s.order.user.fullName,
              mobile: maskMobile(s.order.user.mobile),
              city: address.city ?? null,
              pincode: address.pincode ?? null,
            },
          };
        }),
        total,
        query.page,
        query.pageSize,
      ),
      missed,
      acceptMinutes: sla.acceptMinutes,
    };
  }

  private async subOrder(id: string) {
    const sub = await this.prisma.subOrder.findUnique({
      where: { id },
      include: {
        items: true,
        vendor: { select: { id: true, displayName: true, isPlatformOwned: true } },
        order: { select: { id: true, orderNumber: true, shippingAddress: true } },
      },
    });
    if (!sub) throw new NotFoundException('Order not found');
    return sub;
  }

  /**
   * Sellers who can take the order: active, and listing every item (same product name) live
   * with enough stock. Nearest first; the official brand store is marked.
   */
  async candidates(subOrderId: string) {
    const sub = await this.subOrder(subOrderId);
    const names = [...new Set(sub.items.map((i) => nameKey(i.productName)))];
    const products = await this.prisma.product.findMany({
      where: {
        status: ProductStatus.LIVE,
        deletedAt: null,
        vendorId: { not: sub.vendorId },
        vendor: { status: VendorStatus.ACTIVE, deletedAt: null },
        OR: sub.items.map((i) => ({
          name: { equals: i.productName.trim(), mode: 'insensitive' as const },
        })),
      },
      select: {
        id: true,
        name: true,
        stock: true,
        pricePaise: true,
        vendor: {
          select: {
            id: true,
            displayName: true,
            isPlatformOwned: true,
            pickupLat: true,
            pickupLng: true,
            pickupPincode: true,
          },
        },
      },
      take: 2000,
    });
    const address = (sub.order.shippingAddress ?? {}) as { pincode?: string };
    const destination = address.pincode
      ? await this.prisma.pincode.findUnique({
          where: { pincode: address.pincode },
          select: { latitude: true, longitude: true },
        })
      : null;
    const byVendor = new Map<string, typeof products>();
    for (const p of products) byVendor.set(p.vendor.id, [...(byVendor.get(p.vendor.id) ?? []), p]);
    const items = [...byVendor.values()]
      .map((list) => {
        const vendor = list[0].vendor;
        const lines = sub.items.map((item) => {
          const match = list.find(
            (p) => nameKey(p.name) === nameKey(item.productName) && p.stock >= item.quantity,
          );
          return { item, match };
        });
        if (lines.some((l) => !l.match) || names.length === 0) return null;
        const km =
          destination?.latitude != null &&
          destination.longitude != null &&
          vendor.pickupLat != null &&
          vendor.pickupLng != null
            ? distanceKm(
                { lat: destination.latitude, lng: destination.longitude },
                { lat: vendor.pickupLat, lng: vendor.pickupLng },
              )
            : null;
        return {
          vendorId: vendor.id,
          name: vendor.displayName,
          official: vendor.isPlatformOwned,
          pincode: vendor.pickupPincode,
          distanceKm: km,
          theirPricePaise: lines.reduce(
            (t, l) => t + (l.match?.pricePaise ?? 0) * l.item.quantity,
            0,
          ),
        };
      })
      .filter((c): c is NonNullable<typeof c> => c !== null)
      .sort((a, b) => (a.distanceKm ?? 9999) - (b.distanceKm ?? 9999));
    return {
      subOrder: {
        id: sub.id,
        subOrderNumber: sub.subOrderNumber,
        status: sub.status,
        orderNumber: sub.order.orderNumber,
        totalPaise: sub.totalPaise,
        seller: {
          id: sub.vendor.id,
          name: sub.vendor.displayName,
          official: sub.vendor.isPlatformOwned,
        },
        items: sub.items.map((i) => ({
          name: i.productName,
          quantity: i.quantity,
          unitPricePaise: i.unitPricePaise,
        })),
      },
      candidates: items,
    };
  }

  /** Moves the order to another seller. The customer keeps the price they paid. */
  async reassign(subOrderId: string, dto: ReassignDto, actor: Actor) {
    const sub = await this.subOrder(subOrderId);
    if (!MOVABLE.includes(sub.status))
      throw new ConflictException(
        'This order has been packed or shipped; it can’t move to another seller now',
      );
    if (dto.vendorId === sub.vendorId) throw new BadRequestException('Choose a different seller');
    const target = await this.prisma.vendor.findFirst({
      where: { id: dto.vendorId, status: VendorStatus.ACTIVE, deletedAt: null },
      select: { id: true, displayName: true, isPlatformOwned: true },
    });
    if (!target) throw new BadRequestException('That seller isn’t active');
    const products = await this.prisma.product.findMany({
      where: { vendorId: target.id, status: ProductStatus.LIVE, deletedAt: null },
      select: { id: true, name: true, slug: true, stock: true },
    });
    const plan = sub.items.map((item) => {
      const match = products.find(
        (p) => nameKey(p.name) === nameKey(item.productName) && p.stock >= item.quantity,
      );
      if (!match)
        throw new BadRequestException(
          `${target.displayName} doesn’t have “${item.productName}” in stock`,
        );
      return { item, match };
    });
    const staff = await this.prisma.user.findUnique({
      where: { id: actor.id },
      select: { fullName: true },
    });
    await this.prisma.$transaction(async (tx) => {
      for (const { item, match } of plan) {
        const taken = await tx.product.updateMany({
          where: { id: match.id, stock: { gte: item.quantity } },
          data: { stock: { decrement: item.quantity } },
        });
        if (taken.count === 0)
          throw new ConflictException(
            `${target.displayName} just ran out of “${item.productName}”`,
          );
        if (item.productId)
          await tx.product.updateMany({
            where: { id: item.productId },
            data: { stock: { increment: item.quantity } },
          });
        await tx.orderItem.update({
          where: { id: item.id },
          data: { productId: match.id, productSlug: match.slug },
        });
      }
      // A new seller starts the acceptance clock again.
      await tx.subOrder.update({
        where: { id: sub.id },
        data: { vendorId: target.id, status: SubOrderStatus.PLACED, createdAt: new Date() },
      });
      await tx.orderReassignment.create({
        data: {
          subOrderId: sub.id,
          subOrderNumber: sub.subOrderNumber,
          kind: target.isPlatformOwned
            ? ReassignmentKind.TO_OFFICIAL_STORE
            : ReassignmentKind.MANUAL,
          fromVendorId: sub.vendor.id,
          fromVendorName: sub.vendor.displayName,
          toVendorId: target.id,
          toVendorName: target.displayName,
          reason: dto.reason,
          byId: actor.id,
          byName: staff?.fullName ?? null,
        },
      });
      await this.audit.log(
        actor,
        {
          action: 'order.reassign',
          entity: 'order',
          entityId: sub.order.id,
          summary: `${sub.subOrderNumber}: ${sub.vendor.displayName} → ${target.displayName}`,
          reason: dto.reason,
          before: { vendorId: sub.vendor.id },
          after: { vendorId: target.id },
        },
        tx,
      );
    });
    return { moved: true, to: target.displayName };
  }

  async history(query: ReassignmentHistoryQuery) {
    const q = query.q?.trim();
    const where: Prisma.OrderReassignmentWhereInput = {
      ...(query.kind ? { kind: query.kind } : {}),
      ...(q
        ? {
            OR: [
              { subOrderNumber: { contains: q.toUpperCase() } },
              { fromVendorName: { contains: q, mode: 'insensitive' } },
              { toVendorName: { contains: q, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.orderReassignment.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.prisma.orderReassignment.count({ where }),
    ]);
    return toPage(rows, total, query.page, query.pageSize);
  }
}
