import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { EventEmitter2, OnEvent } from '@nestjs/event-emitter';
import {
  CodStatus,
  CourierKind,
  FulfilledBy,
  PaymentMethod,
  PaymentStatus,
  Prisma,
  SelfShipMethod,
  SelfShipStage,
  SubOrderStatus,
} from '@prisma/client';
import { randomInt } from 'node:crypto';
import { PrismaService } from '../../../infrastructure/database/prisma.service';
import { Actor, AuditService } from '../../../common/admin/audit.service';
import { toShippingAddress } from '../../orders/presenters/order.presenter';
import {
  OrdersService,
  SUB_ORDER_CANCELLED,
  SUB_ORDER_DELIVERED,
  SubOrderCancelledEvent,
  SubOrderDeliveredEvent,
} from '../../orders/services/orders.service';
import { productCodeSelect, productSearchWhere } from '../helpers/product-search';
import {
  AdminSelfShipSellerDto,
  SELLER_CANCEL_REASONS,
  SelfShipCancelDto,
  SelfShipPackDto,
  SelfShipQuery,
  SelfShipShipDto,
  SelfShipTab,
  SelfShipTrackDto,
  SellerProductDto,
  SellerProductsQuery,
  SellerSelfShipSettingsDto,
  TrackingStatus,
} from '../dto/self-ship.dto';
import { freightFor, trackingLink, zoneFor } from '../helpers/shipping-rules';

const DAY = 86_400_000;
const IST = 330 * 60_000;
const S = SelfShipStage;

/** Who is acting: a seller (only their own stores) or Trustlon staff (every seller). */
export interface SelfShipScope {
  vendorIds: string[] | null;
  actor: Actor;
}

export const STAGE_LABELS: Record<SelfShipStage, string> = {
  NEW: 'New order',
  ACCEPTED: 'Confirmed, to pack',
  PACKED: 'Packed, to ship',
  PICKUP_SCHEDULED: 'Waiting for courier pickup',
  SHIPPED: 'In transit',
  OUT_FOR_DELIVERY: 'Out for delivery',
  DELIVERED: 'Delivered',
  FAILED_ATTEMPT: 'Delivery attempt failed',
  RTO_IN_TRANSIT: 'Returning to seller',
  RTO_DELIVERED: 'Returned to seller',
  LOST: 'Lost in transit',
  CANCELLED: 'Cancelled',
};

const TAB_STAGES: Record<Exclude<SelfShipTab, 'all' | 'problems'>, SelfShipStage[]> = {
  to_accept: [S.NEW],
  to_pack: [S.ACCEPTED],
  to_ship: [S.PACKED, S.PICKUP_SCHEDULED],
  in_transit: [S.SHIPPED, S.OUT_FOR_DELIVERY, S.FAILED_ATTEMPT],
  delivered: [S.DELIVERED],
  returns: [S.RTO_IN_TRANSIT, S.RTO_DELIVERED, S.LOST],
  cancelled: [S.CANCELLED],
};

const BEFORE_SHIPPING: SelfShipStage[] = [S.NEW, S.ACCEPTED, S.PACKED, S.PICKUP_SCHEDULED];
const MOVING: SelfShipStage[] = [S.SHIPPED, S.OUT_FOR_DELIVERY];

/** Tracking updates allowed from each stage. */
const NEXT: Partial<Record<SelfShipStage, TrackingStatus[]>> = {
  SHIPPED: ['IN_TRANSIT', 'OUT_FOR_DELIVERY', 'DELIVERED', 'FAILED_ATTEMPT', 'RTO_INITIATED', 'LOST'],
  OUT_FOR_DELIVERY: ['IN_TRANSIT', 'DELIVERED', 'FAILED_ATTEMPT', 'RTO_INITIATED', 'LOST'],
  FAILED_ATTEMPT: ['IN_TRANSIT', 'OUT_FOR_DELIVERY', 'DELIVERED', 'FAILED_ATTEMPT', 'RTO_INITIATED'],
  RTO_IN_TRANSIT: ['IN_TRANSIT', 'RTO_DELIVERED', 'LOST'],
};

/** Seller performance targets (last 30 days), the way large marketplaces measure self-ship. */
export const TARGETS = {
  cancelRate: { max: 0.025, label: 'Seller cancellations below 2.5%' },
  lateDispatchRate: { max: 0.04, label: 'Late dispatch below 4%' },
  validTrackingRate: { min: 0.95, label: 'Valid tracking on 95% or more' },
  onTimeDeliveryRate: { min: 0.9, label: 'Delivered on time 90% or more' },
} as const;

/* India-time calendar helpers. Sunday is the courier holiday. */
const istStart = (d: Date) => new Date(Math.floor((d.getTime() + IST) / DAY) * DAY - IST);
const isSunday = (d: Date) => new Date(d.getTime() + IST).getUTCDay() === 0;
function addBusinessDays(from: Date, days: number): Date {
  let d = from;
  let added = 0;
  while (added < days) {
    d = new Date(d.getTime() + DAY);
    if (!isSunday(d)) added++;
  }
  return d;
}

/** Last minute (India) of the day the parcel must be with the courier. */
export function dispatchDeadline(placedAt: Date, handlingDays: number, cutoff?: string | null): Date {
  let day = istStart(placedAt);
  if (cutoff && /^\d{2}:\d{2}$/.test(cutoff)) {
    const [h, m] = cutoff.split(':').map(Number);
    if (placedAt.getTime() > day.getTime() + (h * 60 + m) * 60_000) day = new Date(day.getTime() + DAY);
  }
  return new Date(addBusinessDays(day, handlingDays).getTime() + DAY - 60_000);
}

/** Courier pickup day: today before 2 pm (India) on a working day, otherwise the next working day. */
function pickupDay(now: Date): Date {
  const local = new Date(now.getTime() + IST);
  let day = istStart(now);
  if (isSunday(now) || local.getUTCHours() >= 14) day = addBusinessDays(day, 1);
  const d = new Date(day.getTime() + IST);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

const rate = (part: number, whole: number) => (whole > 0 ? part / whole : null);
const daysSince = (d: Date | null | undefined, now: number) =>
  d ? Math.floor((now - d.getTime()) / DAY) : null;

type Row = Prisma.SellerShipmentGetPayload<{ include: typeof rowInclude }>;
const rowInclude = {
  vendor: { select: { id: true, displayName: true } },
  subOrder: {
    select: {
      id: true,
      subOrderNumber: true,
      status: true,
      totalPaise: true,
      refundPaise: true,
      cancelledBy: true,
      order: { select: { orderNumber: true, placedAt: true, shippingAddress: true } },
      items: {
        select: { productId: true, productName: true, quantity: true, brand: true },
        orderBy: { productName: 'asc' as const },
      },
    },
  },
} satisfies Prisma.SellerShipmentInclude;

/**
 * Self-ship (SRS Module 5): the seller confirms, packs, prints the label and invoice, hands the
 * parcel to a Trustlon partner courier or their own courier, and keeps tracking current. Trustlon
 * watches every deadline, the cash on delivery and each seller's performance.
 */
@Injectable()
export class SelfShipService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly orders: OrdersService,
    private readonly events: EventEmitter2,
  ) {}

  /* Sellers */

  /** Stores the signed-in user owns; a seller can only see and act on these. */
  async ownedVendors(userId: string) {
    return this.prisma.vendor.findMany({
      where: { ownerId: userId, deletedAt: null },
      select: { id: true, displayName: true, selfShip: true },
      orderBy: { displayName: 'asc' },
    });
  }

  async sellerScope(userId: string, actor: Actor, vendorId?: string): Promise<SelfShipScope> {
    const owned = await this.ownedVendors(userId);
    if (!owned.length) throw new ForbiddenException('This account does not own a seller store on Trustlon');
    if (vendorId && !owned.some((v) => v.id === vendorId)) throw new ForbiddenException('This store is not yours');
    return { vendorIds: vendorId ? [vendorId] : owned.map((v) => v.id), actor };
  }

  private inScope(scope: SelfShipScope, vendorId: string) {
    if (scope.vendorIds && !scope.vendorIds.includes(vendorId)) throw new NotFoundException('Order not found');
  }

  /* Opening the self-ship record for each new order */

  /**
   * Gives every paid (or cash on delivery) self-ship order its record and deadlines: confirm
   * within the seller's hours, hand over by the end of the handling day.
   */
  async ensure(vendorIds: string[] | null = null) {
    const subs = await this.prisma.subOrder.findMany({
      where: {
        fulfilledBy: FulfilledBy.SELLER,
        sellerShipment: { is: null },
        status: { not: SubOrderStatus.CANCELLED },
        ...(vendorIds ? { vendorId: { in: vendorIds } } : {}),
        order: {
          OR: [
            { paymentMethod: PaymentMethod.COD },
            { paymentStatus: { in: [PaymentStatus.PAID, PaymentStatus.PARTIALLY_REFUNDED] } },
          ],
        },
      },
      select: {
        id: true,
        vendorId: true,
        status: true,
        totalPaise: true,
        refundPaise: true,
        expectedDeliveryAt: true,
        shippedAt: true,
        deliveredAt: true,
        courierName: true,
        awb: true,
        createdAt: true,
        order: { select: { placedAt: true, paymentMethod: true } },
        vendor: { select: { handlingDays: true, acceptWithinHours: true, deliveryCutoffTime: true } },
      },
      take: 500,
    });
    if (!subs.length) return 0;
    const stageOf: Partial<Record<SubOrderStatus, SelfShipStage>> = {
      PLACED: S.NEW,
      CONFIRMED: S.ACCEPTED,
      PACKED: S.PACKED,
      SHIPPED: S.SHIPPED,
      OUT_FOR_DELIVERY: S.OUT_FOR_DELIVERY,
      DELIVERED: S.DELIVERED,
      RETURN_REQUESTED: S.DELIVERED,
      RETURNED: S.DELIVERED,
    };
    await this.prisma.sellerShipment.createMany({
      skipDuplicates: true,
      data: subs.map((s) => {
        const placed = s.order.placedAt ?? s.createdAt;
        const cod = s.order.paymentMethod === PaymentMethod.COD;
        const stage = stageOf[s.status] ?? S.NEW;
        const dispatchBy = dispatchDeadline(placed, s.vendor.handlingDays, s.vendor.deliveryCutoffTime);
        return {
          subOrderId: s.id,
          vendorId: s.vendorId,
          stage,
          acceptBy: new Date(placed.getTime() + s.vendor.acceptWithinHours * 3_600_000),
          dispatchBy,
          promisedBy: s.expectedDeliveryAt ?? new Date(dispatchBy.getTime() + 5 * DAY),
          paymentMode: cod ? 'COD' : 'PREPAID',
          codPaise: cod ? Math.max(0, s.totalPaise - s.refundPaise) : 0,
          codStatus: !cod ? CodStatus.NONE : stage === S.DELIVERED ? CodStatus.COLLECTED : CodStatus.PENDING,
          codCollectedAt: cod && stage === S.DELIVERED ? s.deliveredAt : null,
          courierName: s.courierName,
          awb: s.awb,
          shippedAt: s.shippedAt,
          deliveredAt: s.deliveredAt,
          method: s.awb ? SelfShipMethod.OWN_COURIER : null,
        };
      }),
    });
    return subs.length;
  }

  /** A customer cancelled before the parcel left: close the seller's task too. */
  @OnEvent(SUB_ORDER_CANCELLED, { async: true })
  async onCancelled(event: SubOrderCancelledEvent) {
    const sub = await this.prisma.subOrder.findUnique({
      where: { id: event.subOrderId },
      select: { cancelReason: true, cancelledAt: true },
    });
    await this.prisma.sellerShipment.updateMany({
      where: { subOrderId: event.subOrderId, stage: { in: BEFORE_SHIPPING } },
      data: {
        stage: S.CANCELLED,
        cancelledAt: sub?.cancelledAt ?? new Date(),
        cancelReason: sub?.cancelReason ?? 'Cancelled',
        codStatus: CodStatus.NONE,
      },
    });
  }

  /* Lists */

  private problemsWhere(now: Date): Prisma.SellerShipmentWhereInput {
    const stale = new Date(now.getTime() - 3 * DAY);
    return {
      OR: [
        { stage: S.NEW, acceptBy: { lt: now } },
        { stage: { in: [S.ACCEPTED, S.PACKED, S.PICKUP_SCHEDULED] }, dispatchBy: { lt: now } },
        { stage: S.FAILED_ATTEMPT },
        {
          stage: { in: MOVING },
          OR: [{ lastTrackingAt: { lt: stale } }, { lastTrackingAt: null, shippedAt: { lt: stale } }],
        },
        { stage: { in: [S.RTO_IN_TRANSIT, S.LOST] } },
      ],
    };
  }

  /** What is wrong with an order right now, in words, or null. */
  private problemOf(r: Row, now: number): string | null {
    if (r.stage === S.NEW && r.acceptBy.getTime() < now) return 'Not confirmed in time';
    if ((r.stage === S.ACCEPTED || r.stage === S.PACKED || r.stage === S.PICKUP_SCHEDULED) && r.dispatchBy.getTime() < now)
      return 'Late for dispatch';
    if (r.stage === S.FAILED_ATTEMPT) return r.failureReason ? `Delivery failed: ${r.failureReason}` : 'Delivery failed';
    if (MOVING.includes(r.stage)) {
      const quiet = daysSince(r.lastTrackingAt ?? r.shippedAt, now);
      if (quiet !== null && quiet >= 3) return `No tracking update for ${quiet} days`;
    }
    if (r.stage === S.RTO_IN_TRANSIT) return 'Returning to seller';
    if (r.stage === S.LOST) return 'Lost in transit';
    return null;
  }

  private nextAction(r: Row): string {
    switch (r.stage) {
      case S.NEW:
        return 'Confirm the order';
      case S.ACCEPTED:
        return 'Pack, weigh and print the label';
      case S.PACKED:
        return 'Book a courier or enter the tracking number';
      case S.PICKUP_SCHEDULED:
        return 'Hand the parcel to the courier';
      case S.SHIPPED:
      case S.OUT_FOR_DELIVERY:
        return 'Keep tracking current';
      case S.FAILED_ATTEMPT:
        return 'Re-attempt delivery or start the return';
      case S.RTO_IN_TRANSIT:
        return 'Receive the parcel back';
      case S.DELIVERED:
        return r.codStatus === CodStatus.COLLECTED ? 'Cash to reach Trustlon' : 'Done';
      default:
        return 'Done';
    }
  }

  private toRow(r: Row, now: number) {
    const a = toShippingAddress(r.subOrder.order.shippingAddress);
    return {
      id: r.subOrderId,
      subOrderNumber: r.subOrder.subOrderNumber,
      orderNumber: r.subOrder.order.orderNumber,
      placedAt: r.subOrder.order.placedAt,
      seller: { id: r.vendor.id, name: r.vendor.displayName },
      customer: { name: a.name, city: a.city, pincode: a.pincode },
      items: r.subOrder.items.map((i) => ({ name: i.productName, quantity: i.quantity, brand: i.brand })),
      units: r.subOrder.items.reduce((t, i) => t + i.quantity, 0),
      totalPaise: r.subOrder.totalPaise - r.subOrder.refundPaise,
      paymentMode: r.paymentMode,
      codPaise: r.codPaise,
      codStatus: r.codStatus,
      stage: r.stage,
      stageLabel: STAGE_LABELS[r.stage],
      acceptBy: r.acceptBy,
      dispatchBy: r.dispatchBy,
      shippedAt: r.shippedAt,
      deliveredAt: r.deliveredAt,
      lateAccept: r.lateAccept,
      lateDispatch: r.lateDispatch,
      method: r.method,
      courierName: r.courierName,
      awb: r.awb,
      trackingUrl: r.trackingUrl,
      lastTrackingAt: r.lastTrackingAt,
      problem: this.problemOf(r, now),
      nextAction: this.nextAction(r),
    };
  }

  async list(scope: SelfShipScope, query: SelfShipQuery) {
    await this.ensure(scope.vendorIds);
    const now = new Date();
    const vendorFilter: Prisma.SellerShipmentWhereInput =
      query.vendorId && !scope.vendorIds
        ? { vendorId: query.vendorId }
        : scope.vendorIds
          ? { vendorId: { in: scope.vendorIds } }
          : {};
    const base: Prisma.SellerShipmentWhereInput = {
      ...vendorFilter,
      ...(query.payment ? { paymentMode: query.payment } : {}),
    };
    const term = query.q?.trim();
    if (term) {
      const products = productSearchWhere(term, query.by ?? 'all');
      const ids = products
        ? (await this.prisma.product.findMany({ where: products, select: { id: true }, take: 2_000 })).map((p) => p.id)
        : [];
      const code = term.replace(/\s+/g, '').toUpperCase();
      base.OR = [
        { subOrder: { subOrderNumber: { contains: code } } },
        { subOrder: { order: { orderNumber: { contains: code } } } },
        { awb: { contains: code } },
        ...((query.by ?? 'all') === 'all' || query.by === 'title'
          ? [{ subOrder: { items: { some: { productName: { contains: term, mode: 'insensitive' as const } } } } }]
          : []),
        ...(ids.length ? [{ subOrder: { items: { some: { productId: { in: ids } } } } }] : []),
      ];
    }
    const tab = query.tab ?? 'all';
    const where: Prisma.SellerShipmentWhereInput =
      tab === 'all'
        ? base
        : tab === 'problems'
          ? { AND: [base, this.problemsWhere(now)] }
          : { ...base, stage: { in: TAB_STAGES[tab] } };
    const [rows, total, byStage, problems] = await Promise.all([
      this.prisma.sellerShipment.findMany({
        where,
        include: rowInclude,
        orderBy: tab === 'delivered' || tab === 'cancelled' ? [{ updatedAt: 'desc' }] : [{ dispatchBy: 'asc' }, { createdAt: 'asc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.prisma.sellerShipment.count({ where }),
      this.prisma.sellerShipment.groupBy({ by: ['stage'], where: base, _count: { _all: true } }),
      this.prisma.sellerShipment.count({ where: { AND: [base, this.problemsWhere(now)] } }),
    ]);
    const stageCount = (stages: SelfShipStage[]) =>
      byStage.filter((g) => stages.includes(g.stage)).reduce((t, g) => t + g._count._all, 0);
    const counts = {
      all: byStage.reduce((t, g) => t + g._count._all, 0),
      problems,
      ...Object.fromEntries(Object.entries(TAB_STAGES).map(([k, v]) => [k, stageCount(v)])),
    } as Record<SelfShipTab, number>;
    const at = now.getTime();
    return {
      items: rows.map((r) => this.toRow(r, at)),
      total,
      page: query.page,
      pageSize: query.pageSize,
      counts,
    };
  }

  /** Numbers for the overview cards. */
  async summary(scope: SelfShipScope) {
    await this.ensure(scope.vendorIds);
    const now = new Date();
    const vendor: Prisma.SellerShipmentWhereInput = scope.vendorIds ? { vendorId: { in: scope.vendorIds } } : {};
    const [byStage, problems, dueToday, cod, sellers] = await Promise.all([
      this.prisma.sellerShipment.groupBy({ by: ['stage'], where: vendor, _count: { _all: true } }),
      this.prisma.sellerShipment.count({ where: { AND: [vendor, this.problemsWhere(now)] } }),
      this.prisma.sellerShipment.count({
        where: {
          ...vendor,
          stage: { in: [S.NEW, S.ACCEPTED, S.PACKED, S.PICKUP_SCHEDULED] },
          dispatchBy: { gte: now, lt: new Date(istStart(now).getTime() + DAY) },
        },
      }),
      this.prisma.sellerShipment.groupBy({
        by: ['codStatus'],
        where: { ...vendor, codStatus: { in: [CodStatus.PENDING, CodStatus.COLLECTED] }, stage: { not: S.CANCELLED } },
        _sum: { codPaise: true },
        _count: { _all: true },
      }),
      scope.vendorIds ? Promise.resolve(scope.vendorIds.length) : this.prisma.vendor.count({ where: { selfShip: true, deletedAt: null } }),
    ]);
    const n = (stages: SelfShipStage[]) =>
      byStage.filter((g) => stages.includes(g.stage)).reduce((t, g) => t + g._count._all, 0);
    const c = (status: CodStatus) => cod.find((g) => g.codStatus === status);
    return {
      sellers,
      toAccept: n([S.NEW]),
      toPack: n([S.ACCEPTED]),
      toShip: n([S.PACKED, S.PICKUP_SCHEDULED]),
      inTransit: n([S.SHIPPED, S.OUT_FOR_DELIVERY, S.FAILED_ATTEMPT]),
      delivered: n([S.DELIVERED]),
      returns: n([S.RTO_IN_TRANSIT, S.RTO_DELIVERED, S.LOST]),
      problems,
      dueToday,
      codToCollectPaise: c(CodStatus.PENDING)?._sum.codPaise ?? 0,
      codToCollectCount: c(CodStatus.PENDING)?._count._all ?? 0,
      codWithCourierPaise: c(CodStatus.COLLECTED)?._sum.codPaise ?? 0,
      codWithCourierCount: c(CodStatus.COLLECTED)?._count._all ?? 0,
    };
  }

  /* One order */

  private async load(subOrderId: string, scope: SelfShipScope) {
    await this.ensure(scope.vendorIds);
    const r = await this.prisma.sellerShipment.findUnique({ where: { subOrderId }, include: rowInclude });
    if (!r) throw new NotFoundException('Self-ship order not found');
    this.inScope(scope, r.vendorId);
    return r;
  }

  async detail(subOrderId: string, scope: SelfShipScope) {
    const r = await this.load(subOrderId, scope);
    const [sub, vendor, timeline] = await Promise.all([
      this.prisma.subOrder.findUniqueOrThrow({
        where: { id: subOrderId },
        select: {
          itemsTotalPaise: true,
          deliveryPaise: true,
          totalPaise: true,
          refundPaise: true,
          invoiceNumber: true,
          invoicedAt: true,
          cancelledBy: true,
          cancelReason: true,
          cancelledAt: true,
          order: { select: { shippingAddress: true, paymentMethod: true } },
          items: {
            select: { productId: true, productName: true, quantity: true, unitPricePaise: true, brand: true, imageUrl: true },
            orderBy: { productName: 'asc' },
          },
        },
      }),
      this.prisma.vendor.findUniqueOrThrow({
        where: { id: r.vendorId },
        select: {
          id: true,
          displayName: true,
          legalName: true,
          gstin: true,
          pickupAddress: true,
          pickupPincode: true,
          pickupContactName: true,
          pickupPhone: true,
          pickup: { select: { city: true, state: true } },
        },
      }),
      this.prisma.shipmentEvent.findMany({ where: { subOrderId }, orderBy: { occurredAt: 'asc' } }),
    ]);
    const codes = await this.prisma.product.findMany({
      where: { id: { in: sub.items.map((i) => i.productId).filter((x): x is string => Boolean(x)) } },
      select: { id: true, sku: true, tuin: true, stock: true },
    });
    const a = toShippingAddress(sub.order.shippingAddress);
    const chargeable = this.chargeableGrams(r);
    const step = (key: string, label: string, at: Date | null, done = Boolean(at)) => ({ key, label, at, done });
    const shippedStages: SelfShipStage[] = [S.SHIPPED, S.OUT_FOR_DELIVERY, S.DELIVERED, S.FAILED_ATTEMPT, S.RTO_IN_TRANSIT, S.RTO_DELIVERED, S.LOST];
    return {
      ...this.toRow(r, Date.now()),
      seller: {
        id: vendor.id,
        name: vendor.displayName,
        legalName: vendor.legalName,
        gstin: vendor.gstin,
        pickupAddress: vendor.pickupAddress,
        pickupPincode: vendor.pickupPincode,
        pickupCity: vendor.pickup?.city ?? null,
        pickupState: vendor.pickup?.state ?? null,
        contactName: vendor.pickupContactName,
        phone: vendor.pickupPhone,
      },
      customer: { ...a },
      items: sub.items.map((i) => {
        const p = codes.find((x) => x.id === i.productId);
        return { ...i, sku: p?.sku ?? null, tuin: p?.tuin ?? null };
      }),
      totals: {
        itemsPaise: sub.itemsTotalPaise,
        deliveryPaise: sub.deliveryPaise,
        totalPaise: sub.totalPaise,
        refundPaise: sub.refundPaise,
      },
      payment: {
        mode: r.paymentMode,
        method: sub.order.paymentMethod,
        codPaise: r.codPaise,
        codStatus: r.codStatus,
        codCollectedAt: r.codCollectedAt,
        codRemittedAt: r.codRemittedAt,
        codRemittanceRef: r.codRemittanceRef,
      },
      deadlines: {
        acceptBy: r.acceptBy,
        acceptedAt: r.acceptedAt,
        lateAccept: r.lateAccept,
        dispatchBy: r.dispatchBy,
        shippedAt: r.shippedAt,
        lateDispatch: r.lateDispatch,
        promisedBy: r.promisedBy,
        deliveredAt: r.deliveredAt,
      },
      parcel: {
        weightGrams: r.weightGrams,
        lengthCm: r.lengthCm,
        widthCm: r.widthCm,
        heightCm: r.heightCm,
        boxes: r.boxes,
        chargeableGrams: chargeable,
      },
      shipping: {
        method: r.method,
        courierName: r.courierName,
        awb: r.awb,
        trackingUrl: r.trackingUrl,
        freightPaise: r.freightPaise,
        pickupOn: r.pickupOn,
        attempts: r.attempts,
        failureReason: r.failureReason,
        receivedBy: r.receivedBy,
        lastTrackingAt: r.lastTrackingAt,
        trackingUpdates: r.trackingUpdates,
        rtoAt: r.rtoAt,
      },
      invoice: { number: sub.invoiceNumber, issuedAt: sub.invoicedAt },
      cancel: r.stage === S.CANCELLED ? { by: sub.cancelledBy, reason: r.cancelReason ?? sub.cancelReason, at: r.cancelledAt ?? sub.cancelledAt } : null,
      steps: [
        step('placed', 'Order placed', r.subOrder.order.placedAt),
        step('accepted', 'Confirmed by seller', r.acceptedAt),
        step('packed', 'Packed, label and invoice printed', r.packedAt),
        step('handed', 'Handed to courier', r.shippedAt, shippedStages.includes(r.stage)),
        step('delivered', 'Delivered', r.deliveredAt),
      ],
      timeline: timeline.map((e) => ({ status: e.status, title: e.title, location: e.location, occurredAt: e.occurredAt })),
      couriers: r.stage === S.PACKED ? await this.courierOptions(r, vendor.pickupPincode, a.pincode) : [],
      allowedTracking: NEXT[r.stage] ?? [],
      cancelReasons: BEFORE_SHIPPING.includes(r.stage) ? SELLER_CANCEL_REASONS : null,
    };
  }

  private chargeableGrams(r: { weightGrams: number | null; lengthCm: number | null; widthCm: number | null; heightCm: number | null }) {
    if (!r.weightGrams) return null;
    const volumetric = r.lengthCm && r.widthCm && r.heightCm ? Math.ceil((r.lengthCm * r.widthCm * r.heightCm) / 5) : 0;
    return Math.max(r.weightGrams, volumetric);
  }

  /** Trustlon partner couriers for this parcel: can they pick up here and deliver there, and the price. */
  private async courierOptions(
    r: Pick<Row, 'paymentMode' | 'codPaise' | 'weightGrams' | 'lengthCm' | 'widthCm' | 'heightCm'>,
    from: string | null,
    to: string | null,
  ) {
    const couriers = await this.prisma.courierPartner.findMany({
      where: { active: true, kind: CourierKind.COURIER },
      include: {
        rateCards: true,
        pincodes: { where: { pincode: { in: [from ?? '', to ?? ''] } } },
        _count: { select: { pincodes: true } },
      },
      orderBy: [{ priority: 'asc' }, { name: 'asc' }],
    });
    const zone = zoneFor(from, to);
    const grams = this.chargeableGrams(r) ?? 500;
    const cod = r.paymentMode === 'COD';
    return couriers.map((c) => {
      const listed = c._count.pincodes > 0;
      const dest = c.pincodes.find((p) => p.pincode === to);
      const origin = c.pincodes.find((p) => p.pincode === from);
      const reasons: string[] = [];
      if (cod && !c.supportsCod) reasons.push('No cash on delivery');
      if (listed && !dest) reasons.push('Does not deliver to this PIN code');
      if (listed && dest && cod && !dest.cod) reasons.push('No cash on delivery at this PIN code');
      if (listed && !origin?.pickup) reasons.push('No pickup from your PIN code');
      const card = c.rateCards.find((x) => x.zone === zone);
      const price = card ? freightFor(card, grams, cod ? r.codPaise : 0) : null;
      return {
        id: c.id,
        code: c.code,
        name: c.name,
        zone,
        tatDays: dest?.tatDays ?? 4,
        freightPaise: price?.totalPaise ?? null,
        available: reasons.length === 0,
        reasons,
      };
    });
  }

  /* Actions */

  private async event(
    tx: Prisma.TransactionClient,
    subOrderId: string,
    status: SubOrderStatus,
    title: string,
    location?: string | null,
  ) {
    await tx.shipmentEvent.create({
      data: { subOrderId, status, title: title.slice(0, 120), location: location?.slice(0, 120) ?? null, occurredAt: new Date() },
    });
  }

  /** Moves the self-ship record only if it is still where the caller saw it. */
  private async move(tx: Prisma.TransactionClient, subOrderId: string, from: SelfShipStage[], data: Prisma.SellerShipmentUncheckedUpdateManyInput) {
    const done = await tx.sellerShipment.updateMany({ where: { subOrderId, stage: { in: from } }, data });
    if (done.count !== 1) throw new ConflictException('This order has moved on. Refresh the page and try again.');
  }

  private async log(scope: SelfShipScope, subOrderId: string, action: string, summary: string) {
    if (scope.vendorIds) return; // sellers' own actions are on the order timeline
    await this.audit.log(scope.actor, { action: `self_ship.${action}`, entity: 'sub_order', entityId: subOrderId, summary });
  }

  async accept(subOrderId: string, scope: SelfShipScope) {
    const r = await this.load(subOrderId, scope);
    if (r.stage !== S.NEW) throw new ConflictException('Only a new order can be confirmed');
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      await this.move(tx, subOrderId, [S.NEW], { stage: S.ACCEPTED, acceptedAt: now, lateAccept: now > r.acceptBy });
      const sub = await tx.subOrder.updateMany({
        where: { id: subOrderId, status: SubOrderStatus.PLACED },
        data: { status: SubOrderStatus.CONFIRMED },
      });
      if (sub.count !== 1) throw new ConflictException('This order was cancelled or changed. Refresh the page.');
      await this.event(tx, subOrderId, SubOrderStatus.CONFIRMED, 'Order confirmed by the seller');
    });
    await this.log(scope, subOrderId, 'accept', `${r.subOrder.subOrderNumber} confirmed for the seller`);
    return this.detail(subOrderId, scope);
  }

  async cancel(subOrderId: string, dto: SelfShipCancelDto, scope: SelfShipScope) {
    const r = await this.load(subOrderId, scope);
    if (!BEFORE_SHIPPING.includes(r.stage)) throw new ConflictException('The parcel has left; it can no longer be cancelled');
    const reason = `${SELLER_CANCEL_REASONS[dto.reason]}${dto.note ? `: ${dto.note}` : ''}`;
    await this.orders.cancelForSeller(subOrderId, scope.vendorIds ? 'SELLER' : 'ADMIN', reason);
    await this.prisma.sellerShipment.updateMany({
      where: { subOrderId, stage: { in: BEFORE_SHIPPING } },
      data: { stage: S.CANCELLED, cancelledAt: new Date(), cancelReason: reason, codStatus: CodStatus.NONE },
    });
    await this.log(scope, subOrderId, 'cancel', `${r.subOrder.subOrderNumber} cancelled: ${reason}`);
    return this.detail(subOrderId, scope);
  }

  async pack(subOrderId: string, dto: SelfShipPackDto, scope: SelfShipScope) {
    const r = await this.load(subOrderId, scope);
    if (r.stage !== S.ACCEPTED && r.stage !== S.PACKED)
      throw new ConflictException(r.stage === S.NEW ? 'Confirm the order before packing it' : 'This order is past packing');
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      await this.move(tx, subOrderId, [S.ACCEPTED, S.PACKED], {
        stage: S.PACKED,
        packedAt: r.packedAt ?? now,
        weightGrams: dto.weightGrams,
        lengthCm: dto.lengthCm,
        widthCm: dto.widthCm,
        heightCm: dto.heightCm,
        boxes: dto.boxes ?? 1,
      });
      if (r.stage === S.ACCEPTED) {
        const sub = await tx.subOrder.findUniqueOrThrow({ where: { id: subOrderId }, select: { invoiceNumber: true, subOrderNumber: true } });
        await tx.subOrder.updateMany({
          where: { id: subOrderId, status: SubOrderStatus.CONFIRMED },
          data: {
            status: SubOrderStatus.PACKED,
            // The tax invoice is issued as the parcel is packed, so a copy goes in the box.
            ...(sub.invoiceNumber ? {} : { invoiceNumber: `INV-${sub.subOrderNumber}`.slice(0, 30), invoicedAt: now }),
          },
        });
        await this.event(tx, subOrderId, SubOrderStatus.PACKED, 'Packed by the seller');
      }
    });
    await this.log(scope, subOrderId, 'pack', `${r.subOrder.subOrderNumber} packed, ${dto.weightGrams} g`);
    return this.detail(subOrderId, scope);
  }

  /** A tracking number no other order uses. */
  private async newAwb(prefix: string): Promise<string> {
    for (let i = 0; i < 5; i++) {
      const awb = `${prefix.replace(/[^A-Z0-9]/gi, '').slice(0, 3).toUpperCase() || 'TL'}${String(randomInt(1e9, 1e10))}`;
      const [a, b] = await Promise.all([
        this.prisma.sellerShipment.count({ where: { awb } }),
        this.prisma.subOrder.count({ where: { awb } }),
      ]);
      if (!a && !b) return awb;
    }
    throw new ConflictException('Could not create a tracking number. Try again.');
  }

  async ship(subOrderId: string, dto: SelfShipShipDto, scope: SelfShipScope) {
    const r = await this.load(subOrderId, scope);
    if (r.stage !== S.PACKED)
      throw new ConflictException(r.stage === S.ACCEPTED ? 'Pack the order and enter its weight first' : 'This order is not waiting to ship');
    const now = new Date();
    if (dto.method === SelfShipMethod.TRUSTLON_COURIER) {
      const vendor = await this.prisma.vendor.findUniqueOrThrow({ where: { id: r.vendorId }, select: { pickupPincode: true, pickupAddress: true, pickupPhone: true } });
      if (!vendor.pickupAddress || !vendor.pickupPincode || !vendor.pickupPhone)
        throw new BadRequestException('Add your pickup address, PIN code and phone in Self-ship settings first');
      const a = toShippingAddress(r.subOrder.order.shippingAddress);
      const options = await this.courierOptions(r, vendor.pickupPincode, a.pincode);
      const choice = options.find((c) => c.id === dto.courierId);
      if (!choice) throw new BadRequestException('Choose an active Trustlon courier');
      if (!choice.available) throw new BadRequestException(`${choice.name} cannot take this parcel: ${choice.reasons.join(', ')}`);
      const courier = await this.prisma.courierPartner.findUniqueOrThrow({ where: { id: choice.id }, select: { code: true, name: true, trackingUrl: true } });
      const awb = await this.newAwb(courier.code);
      const pickupOn = pickupDay(now);
      await this.prisma.$transaction(async (tx) => {
        await this.move(tx, subOrderId, [S.PACKED], {
          stage: S.PICKUP_SCHEDULED,
          method: SelfShipMethod.TRUSTLON_COURIER,
          courierId: choice.id,
          courierName: courier.name,
          awb,
          trackingUrl: trackingLink(courier.trackingUrl, awb),
          freightPaise: choice.freightPaise,
          pickupOn,
          promisedBy: new Date(Math.max(r.dispatchBy.getTime(), pickupOn.getTime()) + choice.tatDays * DAY),
        });
        await tx.subOrder.update({ where: { id: subOrderId }, data: { courierName: courier.name, awb } });
        await this.event(tx, subOrderId, SubOrderStatus.PACKED, `Courier booked: ${courier.name}, pickup on ${pickupOn.toISOString().slice(0, 10)}`);
      });
      await this.log(scope, subOrderId, 'book', `${r.subOrder.subOrderNumber} booked with ${courier.name}, AWB ${awb}`);
      return this.detail(subOrderId, scope);
    }
    const awb = dto.awb!;
    const taken = await this.prisma.subOrder.count({ where: { awb, id: { not: subOrderId } } });
    if (taken) throw new ConflictException('This tracking number is already used on another order');
    await this.prisma.$transaction(async (tx) => {
      await this.move(tx, subOrderId, [S.PACKED], {
        stage: S.SHIPPED,
        method: SelfShipMethod.OWN_COURIER,
        courierId: null,
        courierName: dto.courierName!,
        awb,
        trackingUrl: dto.trackingUrl ?? null,
        shippedAt: now,
        lateDispatch: now > r.dispatchBy,
        lastTrackingAt: now,
      });
      await this.handOver(tx, subOrderId, now, `Shipped with ${dto.courierName} (AWB ${awb})`, { courierName: dto.courierName!, awb });
    });
    await this.log(scope, subOrderId, 'ship', `${r.subOrder.subOrderNumber} shipped with ${dto.courierName}, AWB ${awb}`);
    return this.detail(subOrderId, scope);
  }

  private async handOver(tx: Prisma.TransactionClient, subOrderId: string, at: Date, title: string, data: { courierName?: string; awb?: string } = {}) {
    const sub = await tx.subOrder.updateMany({
      where: { id: subOrderId, status: { in: [SubOrderStatus.CONFIRMED, SubOrderStatus.PACKED] } },
      data: { status: SubOrderStatus.SHIPPED, shippedAt: at, ...data },
    });
    if (sub.count !== 1) throw new ConflictException('This order was cancelled or changed. Refresh the page.');
    await this.event(tx, subOrderId, SubOrderStatus.SHIPPED, title);
  }

  /** The courier collected a booked parcel from the seller. */
  async pickedUp(subOrderId: string, scope: SelfShipScope) {
    const r = await this.load(subOrderId, scope);
    if (r.stage !== S.PICKUP_SCHEDULED) throw new ConflictException('This parcel is not waiting for pickup');
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      await this.move(tx, subOrderId, [S.PICKUP_SCHEDULED], { stage: S.SHIPPED, shippedAt: now, lateDispatch: now > r.dispatchBy, lastTrackingAt: now });
      await this.handOver(tx, subOrderId, now, `Picked up by ${r.courierName ?? 'the courier'} (AWB ${r.awb})`);
    });
    await this.log(scope, subOrderId, 'picked_up', `${r.subOrder.subOrderNumber} picked up by ${r.courierName}`);
    return this.detail(subOrderId, scope);
  }

  async track(subOrderId: string, dto: SelfShipTrackDto, scope: SelfShipScope) {
    const r = await this.load(subOrderId, scope);
    const allowed = NEXT[r.stage] ?? [];
    if (!allowed.includes(dto.status))
      throw new BadRequestException(`From "${STAGE_LABELS[r.stage]}" the next update can be: ${allowed.join(', ') || 'none'}`);
    const now = new Date();
    const stage: SelfShipStage =
      dto.status === 'IN_TRANSIT'
        ? r.stage === S.RTO_IN_TRANSIT
          ? S.RTO_IN_TRANSIT
          : S.SHIPPED
        : dto.status === 'RTO_INITIATED'
          ? S.RTO_IN_TRANSIT
          : (dto.status as SelfShipStage);
    const delivered = dto.status === 'DELIVERED';
    let deliveredEvent: SubOrderDeliveredEvent | null = null;
    await this.prisma.$transaction(async (tx) => {
      await this.move(tx, subOrderId, [r.stage], {
        stage,
        lastTrackingAt: now,
        trackingUpdates: { increment: 1 },
        ...(dto.status === 'FAILED_ATTEMPT' ? { attempts: { increment: 1 }, failureReason: dto.note ?? 'Customer not available' } : {}),
        ...(delivered
          ? {
              deliveredAt: now,
              receivedBy: dto.receivedBy ?? null,
              ...(r.paymentMode === 'COD' ? { codStatus: CodStatus.COLLECTED, codCollectedAt: now } : {}),
            }
          : {}),
        ...(dto.status === 'RTO_INITIATED' ? { rtoAt: now } : {}),
      });
      const sub = await tx.subOrder.findUniqueOrThrow({
        where: { id: subOrderId },
        select: { status: true, orderId: true, order: { select: { userId: true } }, items: { select: { productId: true, quantity: true } } },
      });
      const where = dto.location ? ` (${dto.location})` : '';
      if (dto.status === 'IN_TRANSIT') {
        await this.event(tx, subOrderId, sub.status, `In transit${where}`, dto.location);
      } else if (dto.status === 'OUT_FOR_DELIVERY') {
        await tx.subOrder.update({ where: { id: subOrderId }, data: { status: SubOrderStatus.OUT_FOR_DELIVERY } });
        await this.event(tx, subOrderId, SubOrderStatus.OUT_FOR_DELIVERY, 'Out for delivery', dto.location);
      } else if (delivered) {
        const ids = sub.items.map((i) => i.productId).filter((x): x is string => Boolean(x));
        const products = ids.length
          ? await tx.product.findMany({ where: { id: { in: ids } }, select: { category: { select: { returnWindowDays: true } } } })
          : [];
        const days = Math.max(0, ...products.map((p) => p.category?.returnWindowDays ?? 7), products.length ? 0 : 7);
        await tx.subOrder.update({
          where: { id: subOrderId },
          data: { status: SubOrderStatus.DELIVERED, deliveredAt: now, returnWindowEndsAt: new Date(now.getTime() + days * DAY) },
        });
        await this.event(tx, subOrderId, SubOrderStatus.DELIVERED, dto.receivedBy ? `Delivered, received by ${dto.receivedBy}` : 'Delivered', dto.location);
        deliveredEvent = { userId: sub.order.userId, orderId: sub.orderId, subOrderId };
      } else if (dto.status === 'FAILED_ATTEMPT') {
        await this.event(tx, subOrderId, sub.status, `Delivery attempt failed${dto.note ? `: ${dto.note}` : ''}`, dto.location);
      } else if (dto.status === 'RTO_INITIATED') {
        await this.event(tx, subOrderId, sub.status, 'Could not be delivered; returning to the seller', dto.location);
      } else if (dto.status === 'RTO_DELIVERED') {
        await this.event(tx, subOrderId, sub.status, 'Returned to the seller', dto.location);
        // Self-ship stock is the seller's own: the returned units can be sold again.
        for (const i of sub.items)
          if (i.productId) await tx.product.updateMany({ where: { id: i.productId }, data: { stock: { increment: i.quantity } } });
      } else if (dto.status === 'LOST') {
        await this.event(tx, subOrderId, sub.status, 'Shipment lost in transit; support will contact you', dto.location);
      }
    });
    if (deliveredEvent) this.events.emit(SUB_ORDER_DELIVERED, deliveredEvent);
    await this.log(scope, subOrderId, 'track', `${r.subOrder.subOrderNumber}: ${dto.status.replace(/_/g, ' ').toLowerCase()}`);
    return this.detail(subOrderId, scope);
  }

  /** Cash collected on delivery has reached Trustlon's bank (staff only). */
  async remitCod(ids: string[], reference: string, actor: Actor) {
    const rows = await this.prisma.sellerShipment.findMany({
      where: { subOrderId: { in: ids } },
      select: { subOrderId: true, codStatus: true, codPaise: true },
    });
    const ready = rows.filter((r) => r.codStatus === CodStatus.COLLECTED);
    if (!ready.length) throw new BadRequestException('None of these orders has collected cash waiting to be remitted');
    const now = new Date();
    await this.prisma.sellerShipment.updateMany({
      where: { subOrderId: { in: ready.map((r) => r.subOrderId) }, codStatus: CodStatus.COLLECTED },
      data: { codStatus: CodStatus.REMITTED, codRemittedAt: now, codRemittanceRef: reference },
    });
    const total = ready.reduce((t, r) => t + r.codPaise, 0);
    await this.audit.log(actor, {
      action: 'self_ship.cod_remit',
      entity: 'sub_order',
      entityId: reference,
      summary: `${ready.length} self-ship COD orders remitted, ₹${(total / 100).toFixed(2)}, ref ${reference}`,
    });
    return { remitted: ready.length, skipped: ids.length - ready.length, totalPaise: total };
  }

  /* Seller performance */

  async scorecards(scope: SelfShipScope, vendorId?: string) {
    const since = new Date(Date.now() - 30 * DAY);
    const ids = scope.vendorIds ?? (vendorId ? [vendorId] : null);
    await this.ensure(ids);
    const vendors = await this.prisma.vendor.findMany({
      where: {
        deletedAt: null,
        ...(ids ? { id: { in: ids } } : { OR: [{ selfShip: true }, { sellerShipments: { some: { createdAt: { gte: since } } } }] }),
      },
      select: {
        id: true,
        displayName: true,
        selfShip: true,
        handlingDays: true,
        acceptWithinHours: true,
        selfShipMethod: true,
        selfShipCod: true,
        pickupPincode: true,
        pickup: { select: { city: true } },
      },
      orderBy: { displayName: 'asc' },
    });
    const rows = await this.prisma.sellerShipment.findMany({
      where: { vendorId: { in: vendors.map((v) => v.id) }, createdAt: { gte: since } },
      select: {
        vendorId: true,
        stage: true,
        lateAccept: true,
        lateDispatch: true,
        shippedAt: true,
        awb: true,
        trackingUpdates: true,
        deliveredAt: true,
        promisedBy: true,
        codStatus: true,
        codPaise: true,
        subOrder: { select: { cancelledBy: true } },
      },
      take: 50_000,
    });
    return {
      targets: TARGETS,
      items: vendors.map((v) => {
        const mine = rows.filter((r) => r.vendorId === v.id);
        const orders = mine.length;
        const sellerCancels = mine.filter((r) => r.stage === S.CANCELLED && r.subOrder.cancelledBy === 'SELLER').length;
        const shipped = mine.filter((r) => r.shippedAt);
        const delivered = mine.filter((r) => r.deliveredAt);
        const metrics = {
          cancelRate: rate(sellerCancels, orders),
          lateDispatchRate: rate(shipped.filter((r) => r.lateDispatch).length, shipped.length),
          validTrackingRate: rate(shipped.filter((r) => r.awb && (r.trackingUpdates > 0 || r.deliveredAt)).length, shipped.length),
          onTimeDeliveryRate: rate(delivered.filter((r) => !r.promisedBy || r.deliveredAt! <= r.promisedBy).length, delivered.length),
          lateAcceptRate: rate(mine.filter((r) => r.lateAccept).length, orders),
          rtoRate: rate(mine.filter((r) => r.stage === S.RTO_IN_TRANSIT || r.stage === S.RTO_DELIVERED).length, shipped.length),
        };
        const breaches = [
          metrics.cancelRate !== null && metrics.cancelRate > TARGETS.cancelRate.max ? 'cancelRate' : null,
          metrics.lateDispatchRate !== null && metrics.lateDispatchRate > TARGETS.lateDispatchRate.max ? 'lateDispatchRate' : null,
          metrics.validTrackingRate !== null && metrics.validTrackingRate < TARGETS.validTrackingRate.min ? 'validTrackingRate' : null,
          metrics.onTimeDeliveryRate !== null && metrics.onTimeDeliveryRate < TARGETS.onTimeDeliveryRate.min ? 'onTimeDeliveryRate' : null,
        ].filter((x): x is string => Boolean(x));
        return {
          vendorId: v.id,
          name: v.displayName,
          city: v.pickup?.city ?? null,
          selfShip: v.selfShip,
          handlingDays: v.handlingDays,
          acceptWithinHours: v.acceptWithinHours,
          method: v.selfShipMethod,
          cod: v.selfShipCod,
          orders,
          shipped: shipped.length,
          delivered: delivered.length,
          sellerCancels,
          open: mine.filter((r) => BEFORE_SHIPPING.includes(r.stage)).length,
          codPendingPaise: mine.filter((r) => r.codStatus === CodStatus.COLLECTED).reduce((t, r) => t + r.codPaise, 0),
          ...metrics,
          breaches,
          health: orders === 0 ? 'NEW' : breaches.length === 0 ? 'GOOD' : breaches.length === 1 ? 'AT_RISK' : 'POOR',
        };
      }),
    };
  }

  async saveSellerByAdmin(vendorId: string, dto: AdminSelfShipSellerDto, actor: Actor) {
    const v = await this.prisma.vendor.findFirst({ where: { id: vendorId, deletedAt: null }, select: { displayName: true, selfShip: true } });
    if (!v) throw new NotFoundException('Seller not found');
    await this.prisma.vendor.update({
      where: { id: vendorId },
      data: { selfShip: dto.selfShip, handlingDays: dto.handlingDays, acceptWithinHours: dto.acceptWithinHours },
    });
    await this.audit.log(actor, {
      action: 'self_ship.seller',
      entity: 'vendor',
      entityId: vendorId,
      summary: `${v.displayName}: self-ship ${dto.selfShip ? 'on' : 'off'}, ${dto.handlingDays} handling days, confirm within ${dto.acceptWithinHours} h`,
    });
    return (await this.scorecards({ vendorIds: null, actor }, vendorId)).items[0];
  }

  /** Every seller, for switching self-ship on from the performance page. */
  async sellers(q: string) {
    return this.prisma.vendor.findMany({
      where: { deletedAt: null, ...(q ? { displayName: { contains: q, mode: 'insensitive' } } : {}) },
      select: { id: true, displayName: true, selfShip: true },
      orderBy: { displayName: 'asc' },
      take: 20,
    });
  }

  /* Seller settings and readiness */

  async settings(vendorId: string) {
    const v = await this.prisma.vendor.findFirstOrThrow({
      where: { id: vendorId },
      select: {
        id: true,
        displayName: true,
        gstin: true,
        selfShip: true,
        handlingDays: true,
        acceptWithinHours: true,
        selfShipCod: true,
        selfShipMethod: true,
        pickupAddress: true,
        pickupPincode: true,
        pickupContactName: true,
        pickupPhone: true,
        deliveryCutoffTime: true,
        pickup: { select: { city: true, state: true } },
      },
    });
    const [products, noSku, inStock, couriers] = await Promise.all([
      this.prisma.product.count({ where: { vendorId, deletedAt: null } }),
      this.prisma.product.count({ where: { vendorId, deletedAt: null, sku: null } }),
      this.prisma.product.count({ where: { vendorId, deletedAt: null, status: 'LIVE', stock: { gt: 0 } } }),
      v.pickupPincode
        ? this.prisma.courierPartner.findMany({
            where: {
              active: true,
              kind: CourierKind.COURIER,
              OR: [{ pincodes: { none: {} } }, { pincodes: { some: { pincode: v.pickupPincode, pickup: true } } }],
            },
            select: { name: true },
          })
        : Promise.resolve([] as { name: string }[]),
    ]);
    const own = v.selfShipMethod === SelfShipMethod.OWN_COURIER;
    const check = (key: string, label: string, done: boolean, help: string) => ({ key, label, done, help });
    const checklist = [
      check('enabled', 'Self-ship switched on by Trustlon', v.selfShip, 'Trustlon turns this on after checking your pickup address. Ask your account manager.'),
      check('pickup', 'Pickup address and PIN code', Boolean(v.pickupAddress && v.pickupPincode), 'Where the courier collects parcels. Printed as the “From” address on every label.'),
      check('contact', 'Pickup contact and phone', Boolean(v.pickupContactName && v.pickupPhone), 'The courier calls this number at pickup.'),
      check('gstin', 'GSTIN on your seller account', Boolean(v.gstin), 'Needed on the tax invoice that goes inside each parcel.'),
      check(
        'courier',
        own ? 'Your own courier account' : 'A Trustlon courier picks up from your PIN code',
        own || couriers.length > 0,
        own
          ? 'You book with your courier and enter the tracking number (AWB) here.'
          : couriers.length
            ? `Available: ${couriers.map((c) => c.name).join(', ')}`
            : 'No Trustlon courier picks up from this PIN code yet; use your own courier.',
      ),
      check('handling', `Handling time set (${v.handlingDays} working day${v.handlingDays > 1 ? 's' : ''})`, v.handlingDays >= 1, 'Days you have to hand each parcel to the courier. Sunday is not counted.'),
      check('sku', 'Every product has a SKU', products > 0 && noSku === 0, noSku ? `${noSku} of ${products} products have no SKU yet` : 'Your own code for each product, printed on the packing slip.'),
      check('stock', 'Products in stock', inStock > 0, `${inStock} live products with stock`),
    ];
    return {
      ...v,
      pickupCity: v.pickup?.city ?? null,
      pickupState: v.pickup?.state ?? null,
      checklist,
      ready: checklist.every((c) => c.done),
      couriers: couriers.map((c) => c.name),
    };
  }

  async saveSettings(vendorId: string, dto: SellerSelfShipSettingsDto) {
    const pin = await this.prisma.pincode.findUnique({ where: { pincode: dto.pickupPincode }, select: { pincode: true } });
    if (!pin) throw new BadRequestException('This PIN code is not in the India Post list');
    await this.prisma.vendor.update({
      where: { id: vendorId },
      data: {
        pickupAddress: dto.pickupAddress,
        pickupPincode: dto.pickupPincode,
        pickupContactName: dto.pickupContactName,
        pickupPhone: dto.pickupPhone.replace(/^\+91/, ''),
        handlingDays: dto.handlingDays,
        selfShipMethod: dto.selfShipMethod,
        selfShipCod: dto.selfShipCod,
        deliveryCutoffTime: dto.deliveryCutoffTime ?? null,
      },
    });
    return this.settings(vendorId);
  }

  /* Seller products: SKU, TUIN and the seller's own stock */

  async products(vendorIds: string[], query: SellerProductsQuery) {
    const search = productSearchWhere(query.q, query.by ?? 'all');
    const where: Prisma.ProductWhereInput = {
      vendorId: { in: query.vendorId ? [query.vendorId] : vendorIds },
      deletedAt: null,
      ...(search ?? {}),
      ...(query.filter === 'out' ? { stock: 0 } : query.filter === 'low' ? { stock: { gt: 0, lte: 5 } } : query.filter === 'no_sku' ? { sku: null } : {}),
    };
    const all: Prisma.ProductWhereInput = { vendorId: { in: query.vendorId ? [query.vendorId] : vendorIds }, deletedAt: null };
    const [rows, total, counts] = await Promise.all([
      this.prisma.product.findMany({
        where,
        select: productCodeSelect,
        orderBy: [{ name: 'asc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.prisma.product.count({ where }),
      Promise.all([
        this.prisma.product.count({ where: all }),
        this.prisma.product.count({ where: { ...all, stock: 0 } }),
        this.prisma.product.count({ where: { ...all, stock: { gt: 0, lte: 5 } } }),
        this.prisma.product.count({ where: { ...all, sku: null } }),
      ]),
    ]);
    const ids = rows.map((r) => r.id);
    const [synced, open] = await Promise.all([
      this.prisma.fulfilmentSku.findMany({ where: { productId: { in: ids }, syncEnabled: true }, select: { productId: true } }),
      this.prisma.orderItem.groupBy({
        by: ['productId'],
        where: {
          productId: { in: ids },
          subOrder: { fulfilledBy: FulfilledBy.SELLER, status: { in: [SubOrderStatus.PLACED, SubOrderStatus.CONFIRMED, SubOrderStatus.PACKED] } },
        },
        _sum: { quantity: true },
      }),
    ]);
    return {
      items: rows.map((r) => ({
        ...r,
        warehouseManaged: synced.some((s) => s.productId === r.id),
        toShip: open.find((o) => o.productId === r.id)?._sum.quantity ?? 0,
      })),
      total,
      page: query.page,
      pageSize: query.pageSize,
      counts: { all: counts[0], out: counts[1], low: counts[2], noSku: counts[3] },
    };
  }

  async saveProduct(vendorIds: string[], productId: string, dto: SellerProductDto) {
    const p = await this.prisma.product.findFirst({ where: { id: productId, vendorId: { in: vendorIds }, deletedAt: null }, select: { id: true, vendorId: true } });
    if (!p) throw new NotFoundException('Product not found');
    const data: Prisma.ProductUpdateInput = {};
    if (dto.sku !== undefined) {
      const sku = dto.sku.trim() || null;
      if (sku) {
        const taken = await this.prisma.product.findFirst({
          where: { vendorId: p.vendorId, sku: { equals: sku, mode: 'insensitive' }, id: { not: productId } },
          select: { name: true },
        });
        if (taken) throw new ConflictException(`SKU ${sku} is already used for ${taken.name}`);
      }
      data.sku = sku;
    }
    if (dto.stock !== undefined) {
      const managed = await this.prisma.fulfilmentSku.count({ where: { productId, syncEnabled: true } });
      if (managed) throw new ConflictException('This product’s stock follows the Trustlon warehouse; change it there');
      data.stock = dto.stock;
    }
    if (!Object.keys(data).length) throw new BadRequestException('Nothing to change');
    return this.prisma.product.update({ where: { id: productId }, data, select: productCodeSelect });
  }
}
