import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import {
  CodStatus,
  CourierKind,
  FulfilmentStatus,
  InboundSource,
  ManifestStatus,
  PaymentMethod,
  PickStatus,
  Prisma,
  PurchaseOrderStatus,
  ReturnStatus,
  ShipmentDirection,
  ShipmentMode,
  ShipmentStatus,
  SubOrderStatus,
} from '@prisma/client';
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'crypto';
import { PrismaService } from '../../../infrastructure/database/prisma.service';
import { Actor, AuditService } from '../../../common/admin/audit.service';
import { toPage } from '../../../utils/pagination';
import { Encryption } from '../../../infrastructure/security/security.module';
import { FileStorage } from '../../../infrastructure/storage/file-storage';
import { SUB_ORDER_DELIVERED, SubOrderDeliveredEvent } from '../../orders/services/orders.service';
import { ReturnsService } from '../../orders/services/returns.service';
import { istDayStart, istToday } from '../../../common/dto/admin-shared.dto';
import { DispatchDto } from '../dto/warehouse.dto';
import {
  CreateManifestDto,
  HandoverDto,
  ManifestQuery,
  ReattemptDto,
  ShipmentEventDto,
  ShipmentQuery,
} from '../dto/shipping.dto';
import {
  CANCELLABLE,
  CLOSED_STATUSES,
  freightFor,
  MOVING_STATUSES,
  SHIPMENT_TRANSITIONS,
  STATUS_TITLES,
  courierStatus,
  trackingLink,
  zoneFor,
} from '../helpers/shipping-rules';
import { Db, docNumber, staffName } from '../helpers/stock';

const S = ShipmentStatus;
const DAY = 86_400_000;
/** An e-way bill is needed for goods worth more than ₹50,000. */
const EWAY_LIMIT_PAISE = 5_000_000;
export const HYPERLOCAL_CODE = 'TRUSTLON_RIDERS';

export interface AdvanceOptions {
  source: 'WEBHOOK' | 'STAFF' | 'RIDER' | 'SYSTEM';
  note?: string | null;
  location?: string | null;
  externalId?: string | null;
  occurredAt?: Date;
  actorName?: string | null;
  /** Staff and riders get an error for a move that isn't allowed; webhooks just log it. */
  strict?: boolean;
  failureReason?: string | null;
  data?: Prisma.ShipmentUpdateInput;
}

interface Destination {
  name: string | null;
  phone: string | null;
  city: string | null;
  pincode: string | null;
  codPaise: number;
}

/**
 * Shipments (SRS Module 5): courier booking from a packed pick list, pickup manifests, tracking
 * from courier webhooks, staff or riders, the failed-delivery and RTO queues, and the e-way bill
 * closure list. Delivery marks the order delivered, which makes it due for payout.
 */
@Injectable()
export class ShipmentsService {
  private readonly logger = new Logger(ShipmentsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly events: EventEmitter2,
    private readonly encryption: Encryption,
    private readonly storage: FileStorage,
    private readonly returns: ReturnsService,
  ) {}

  /* Booking */

  destinationFor(sourceType: string, sourceId: string) {
    return this.destination(this.prisma, sourceType, sourceId);
  }

  /** Where a pick list goes, and how much cash is collected there. */
  private async destination(db: Db, sourceType: string, sourceId: string): Promise<Destination> {
    if (sourceType === 'ORDER') {
      const sub = await db.subOrder.findUnique({
        where: { id: sourceId },
        select: {
          totalPaise: true,
          refundPaise: true,
          order: { select: { shippingAddress: true, paymentMethod: true } },
        },
      });
      if (!sub) throw new NotFoundException('Order not found');
      const a = (sub.order.shippingAddress ?? {}) as Record<string, string | undefined>;
      return {
        name: a.name ?? null,
        phone: a.mobile ?? a.phone ?? null,
        city: a.city ?? null,
        pincode: a.pincode && /^\d{6}$/.test(a.pincode) ? a.pincode : null,
        codPaise:
          sub.order.paymentMethod === PaymentMethod.COD ? Math.max(0, sub.totalPaise - sub.refundPaise) : 0,
      };
    }
    if (sourceType === 'PO') {
      const po = await db.purchaseOrder.findUnique({
        where: { id: sourceId },
        select: { partner: { select: { name: true, city: true, contactMobile: true } } },
      });
      if (!po) throw new NotFoundException('Purchase order not found');
      return {
        name: po.partner.name,
        phone: po.partner.contactMobile,
        city: po.partner.city,
        pincode: null,
        codPaise: 0,
      };
    }
    if (sourceType === 'MCF') {
      const o = await db.fulfilmentOrder.findUnique({ where: { id: sourceId } });
      if (!o) throw new NotFoundException('Channel order not found');
      return {
        name: o.shipToName,
        phone: o.shipToPhone,
        city: o.shipToCity,
        pincode: o.shipToPincode,
        codPaise: o.paymentMode === 'COD' ? o.codPaise : 0,
      };
    }
    throw new BadRequestException('Unknown source');
  }

  /** Days to deliver: the courier's PIN code list, else the PIN code master, else 4. */
  async tatDays(db: Db, courierId: string, pincode: string | null): Promise<number> {
    if (!pincode) return 4;
    const row = await db.courierPincode.findUnique({
      where: { courierId_pincode: { courierId, pincode } },
      select: { tatDays: true },
    });
    if (row) return row.tatDays;
    const master = await db.pincode.findUnique({ where: { pincode }, select: { deliveryDays: true } });
    return master?.deliveryDays ?? 4;
  }

  /** Books the packed pick list with a courier (AWB from its portal) or Trustlon riders. */
  async book(pickListId: string, dto: DispatchDto, actor: Actor) {
    const pick = await this.prisma.pickList.findUnique({
      where: { id: pickListId },
      include: { lines: true, packages: true, warehouse: true },
    });
    if (!pick) throw new NotFoundException('Pick list not found');
    if (pick.status !== PickStatus.PACKED) throw new ConflictException('Pack every picked unit before dispatch');
    if (pick.valuePaise > EWAY_LIMIT_PAISE && !dto.ewayBill)
      throw new BadRequestException({
        message: 'Goods over ₹50,000 need an e-way bill before dispatch',
        field: 'ewayBill',
      });
    if (await this.prisma.shipment.findFirst({ where: { pickListId, status: { not: S.CANCELLED } } }))
      throw new ConflictException('This pick list already has a shipment');

    const courier =
      dto.mode === 'HYPERLOCAL'
        ? await this.prisma.courierPartner.findUnique({ where: { code: HYPERLOCAL_CODE } })
        : await this.prisma.courierPartner.findUnique({ where: { id: dto.courierId! } });
    if (!courier || !courier.active) throw new BadRequestException('Choose an active courier');
    if (dto.mode === 'COURIER' && courier.kind !== CourierKind.COURIER)
      throw new BadRequestException('Choose a courier company, or book for Trustlon riders');

    const dest = await this.destination(this.prisma, pick.sourceType, pick.sourceId);
    if (dest.codPaise > 0 && !courier.supportsCod)
      throw new BadRequestException(`${courier.name} does not collect cash on delivery`);
    const number = docNumber('SH');
    const awb = dto.mode === 'HYPERLOCAL' ? number : dto.awb!;
    if (dto.mode === 'COURIER') {
      const taken =
        (await this.prisma.shipment.findFirst({ where: { courierId: courier.id, awb } })) ||
        (pick.sourceType === 'ORDER' &&
          (await this.prisma.subOrder.findFirst({ where: { awb, id: { not: pick.sourceId } } })));
      if (taken) throw new ConflictException({ message: 'This AWB is already used', field: 'awb' });
    }

    const weight =
      pick.packages.reduce((t, p) => t + (p.weightGrams ?? 0), 0) || pick.packages.length * 500 || 500;
    const zone = zoneFor(pick.warehouse.pincode, dest.pincode);
    const rate = await this.prisma.rateCard.findUnique({
      where: { courierId_zone: { courierId: courier.id, zone } },
    });
    const freight = rate ? freightFor(rate, weight, dest.codPaise).totalPaise : null;
    const tat = dto.mode === 'HYPERLOCAL' ? 0 : await this.tatDays(this.prisma, courier.id, dest.pincode);
    const name = await staffName(this.prisma, actor);
    const now = new Date();
    const status = dto.mode === 'HYPERLOCAL' ? S.READY_FOR_RIDER : S.BOOKED;

    const shipment = await this.prisma.$transaction(async (tx) => {
      const created = await tx.shipment.create({
        data: {
          shipmentNumber: number,
          mode: dto.mode === 'HYPERLOCAL' ? ShipmentMode.HYPERLOCAL : ShipmentMode.COURIER,
          status,
          warehouseId: pick.warehouseId,
          courierId: courier.id,
          awb,
          pickListId,
          sourceType: pick.sourceType,
          sourceId: pick.sourceId,
          sourceNumber: pick.sourceNumber,
          shipTo: pick.shipTo,
          toPincode: dest.pincode,
          toCity: dest.city?.slice(0, 80) ?? null,
          contactPhone: dest.phone?.slice(0, 20) ?? null,
          packages: Math.max(1, pick.packages.length),
          weightGrams: weight,
          valuePaise: pick.valuePaise,
          codPaise: dest.codPaise,
          paymentMode: dest.codPaise > 0 ? 'COD' : 'PREPAID',
          codStatus: dest.codPaise > 0 ? CodStatus.PENDING : CodStatus.NONE,
          freightPaise: freight,
          ewayBill: dto.ewayBill ?? null,
          expectedBy: new Date(now.getTime() + Math.max(tat, 1) * DAY),
          lastEventAt: now,
        },
      });
      await tx.shipmentTracking.create({
        data: {
          shipmentId: created.id,
          status,
          note: dto.mode === 'HYPERLOCAL' ? 'Booked for Trustlon riders' : `Booked with ${courier.name}, AWB ${awb}`,
          source: 'STAFF',
          actorName: name,
          occurredAt: now,
        },
      });
      await tx.pickList.update({
        where: { id: pickListId },
        data: { status: PickStatus.DISPATCHED, dispatchedAt: now, ewayBill: dto.ewayBill ?? null },
      });
      for (const l of pick.lines.filter((x) => x.lotId && x.pickedQty > 0))
        await tx.stockMovement.create({
          data: {
            warehouseId: pick.warehouseId,
            lotId: l.lotId,
            kind: 'DISPATCH',
            quantity: l.pickedQty,
            reference: number,
            note: `To ${pick.shipTo ?? pick.sourceNumber}`.slice(0, 300),
            actorId: actor.id,
            actorName: name,
          },
        });
      if (pick.sourceType === 'ORDER')
        await tx.subOrder.update({
          where: { id: pick.sourceId },
          data: { courierName: courier.name, awb, expectedDeliveryAt: created.expectedBy },
        });
      await this.audit.log(
        actor,
        {
          action: 'shipment.book',
          entity: 'shipment',
          entityId: created.id,
          summary: `${number} for ${pick.sourceNumber} with ${courier.name}`,
        },
        tx,
      );
      return created;
    });
    return shipment;
  }

  /* The one place a shipment changes status */

  async advance(id: string, to: ShipmentStatus, opts: AdvanceOptions) {
    const occurredAt = opts.occurredAt ?? new Date();
    let delivered: SubOrderDeliveredEvent | null = null;
    let returnPickedUp: string | null = null;
    const result = await this.prisma.$transaction(async (tx) => {
      const s = await tx.shipment.findUnique({ where: { id } });
      if (!s) throw new NotFoundException('Shipment not found');
      if (opts.externalId) {
        const dup = await tx.shipmentTracking.findUnique({
          where: { shipmentId_externalId: { shipmentId: id, externalId: opts.externalId } },
        });
        if (dup) return { changed: false, duplicate: true };
      }
      const same = s.status === to;
      const allowed = same || SHIPMENT_TRANSITIONS[s.status].includes(to);
      if (!allowed) {
        if (opts.strict)
          throw new ConflictException(
            `A shipment that is ${STATUS_TITLES[s.status].toLowerCase()} can't be marked ${STATUS_TITLES[to].toLowerCase()}`,
          );
        await tx.shipmentTracking.create({
          data: {
            shipmentId: id,
            status: s.status,
            note: `Ignored "${STATUS_TITLES[to]}": the shipment is ${STATUS_TITLES[s.status].toLowerCase()}`,
            location: opts.location?.slice(0, 120) ?? null,
            source: opts.source,
            externalId: opts.externalId ?? null,
            actorName: opts.actorName ?? null,
            occurredAt,
          },
        });
        return { changed: false, duplicate: false };
      }
      await tx.shipmentTracking.create({
        data: {
          shipmentId: id,
          status: to,
          note: opts.note?.slice(0, 300) ?? null,
          location: opts.location?.slice(0, 120) ?? null,
          source: opts.source,
          externalId: opts.externalId ?? null,
          actorName: opts.actorName ?? null,
          occurredAt,
        },
      });
      if (same) {
        await tx.shipment.update({ where: { id }, data: { lastEventAt: occurredAt, ...(opts.data ?? {}) } });
        return { changed: false, duplicate: false };
      }
      await tx.shipment.update({
        where: { id },
        data: {
          status: to,
          lastEventAt: occurredAt,
          ...(MOVING_STATUSES.includes(to) && !s.pickedUpAt ? { pickedUpAt: occurredAt } : {}),
          ...(to === S.DELIVERED ? { deliveredAt: occurredAt, failureReason: null } : {}),
          ...(to === S.DELIVERED && s.codStatus === CodStatus.PENDING
            ? { codStatus: CodStatus.COLLECTED, codCollectedAt: occurredAt }
            : {}),
          ...(to === S.FAILED_ATTEMPT
            ? { attempts: { increment: 1 }, failureReason: (opts.failureReason ?? opts.note ?? null)?.slice(0, 300) }
            : {}),
          ...(to === S.RTO_INITIATED ? { rtoAt: occurredAt } : {}),
          ...(to === S.CANCELLED && s.manifestId ? { manifest: { disconnect: true } } : {}),
          ...(opts.data ?? {}),
        },
      });

      // Keep the order, purchase order or return in step.
      if (s.direction === ShipmentDirection.FORWARD && s.sourceType === 'ORDER')
        delivered = await this.syncSubOrder(tx, s.sourceId, to, occurredAt, opts.note ?? null);
      if (s.direction === ShipmentDirection.FORWARD && s.sourceType === 'PO' && MOVING_STATUSES.includes(to))
        await tx.purchaseOrder.updateMany({
          where: { id: s.sourceId, status: PurchaseOrderStatus.ACCEPTED },
          data: { status: PurchaseOrderStatus.DISPATCHED, dispatchedAt: occurredAt },
        });
      if (s.direction === ShipmentDirection.FORWARD && s.sourceType === 'MCF') {
        if (MOVING_STATUSES.includes(to))
          await tx.fulfilmentOrder.updateMany({
            where: { id: s.sourceId, status: FulfilmentStatus.PROCESSING },
            data: { status: FulfilmentStatus.SHIPPED, shippedAt: occurredAt },
          });
        if (to === S.DELIVERED)
          await tx.fulfilmentOrder.updateMany({
            where: { id: s.sourceId },
            data: { status: FulfilmentStatus.DELIVERED, deliveredAt: occurredAt },
          });
        if (to === S.RTO_DELIVERED)
          await tx.fulfilmentOrder.updateMany({ where: { id: s.sourceId }, data: { status: FulfilmentStatus.RETURNED } });
      }
      if (s.direction === ShipmentDirection.REVERSE && s.returnId && MOVING_STATUSES.includes(to))
        returnPickedUp = s.returnId;
      if (to === S.RTO_DELIVERED && s.direction === ShipmentDirection.FORWARD && s.pickListId)
        await this.receiptForRto(tx, s.id, s.shipmentNumber, s.awb, s.warehouseId, s.pickListId, occurredAt);
      if (to === S.CANCELLED && s.pickListId) {
        await tx.pickList.update({
          where: { id: s.pickListId },
          data: { status: PickStatus.PACKED, dispatchedAt: null },
        });
        if (s.sourceType === 'ORDER')
          await tx.subOrder.updateMany({
            where: { id: s.sourceId, awb: s.awb },
            data: { awb: null, courierName: null },
          });
      }
      return { changed: true, duplicate: false };
    });
    if (delivered) this.events.emit(SUB_ORDER_DELIVERED, delivered);
    if (returnPickedUp) {
      const ret = await this.prisma.returnRequest.findUnique({
        where: { id: returnPickedUp },
        select: { status: true },
      });
      if (ret?.status === ReturnStatus.APPROVED)
        await this.returns
          .transition(returnPickedUp, ReturnStatus.PICKED_UP, { note: 'Picked up by Trustlon logistics' })
          .catch((err) => this.logger.warn(`Return ${returnPickedUp} not moved to picked up: ${err}`));
    }
    return result;
  }

  /** Mirrors a forward shipment onto the customer's order timeline. */
  private async syncSubOrder(
    tx: Prisma.TransactionClient,
    subOrderId: string,
    to: ShipmentStatus,
    at: Date,
    note: string | null,
  ): Promise<SubOrderDeliveredEvent | null> {
    const sub = await tx.subOrder.findUnique({
      where: { id: subOrderId },
      select: {
        status: true,
        orderId: true,
        order: { select: { userId: true } },
        items: { select: { productId: true } },
      },
    });
    if (!sub) return null;
    const open: SubOrderStatus[] = [
      SubOrderStatus.CONFIRMED,
      SubOrderStatus.PACKED,
      SubOrderStatus.SHIPPED,
      SubOrderStatus.OUT_FOR_DELIVERY,
    ];
    if (!open.includes(sub.status)) return null;
    const event = (status: SubOrderStatus, title: string) =>
      tx.shipmentEvent.create({ data: { subOrderId, status, title, occurredAt: at } });

    if (to === S.PICKED_UP || to === S.IN_TRANSIT) {
      if (sub.status === SubOrderStatus.CONFIRMED || sub.status === SubOrderStatus.PACKED) {
        await tx.subOrder.update({
          where: { id: subOrderId },
          data: { status: SubOrderStatus.SHIPPED, shippedAt: at },
        });
        await event(SubOrderStatus.SHIPPED, 'Shipped');
      }
    } else if (to === S.OUT_FOR_DELIVERY) {
      await tx.subOrder.update({
        where: { id: subOrderId },
        data: {
          status: SubOrderStatus.OUT_FOR_DELIVERY,
          ...(sub.status !== SubOrderStatus.SHIPPED ? { shippedAt: at } : {}),
        },
      });
      await event(SubOrderStatus.OUT_FOR_DELIVERY, 'Out for delivery');
    } else if (to === S.DELIVERED) {
      // Return window: the longest of the items' categories.
      const productIds = sub.items.map((i) => i.productId).filter((x): x is string => Boolean(x));
      const products = productIds.length
        ? await tx.product.findMany({
            where: { id: { in: productIds } },
            select: { category: { select: { returnWindowDays: true } } },
          })
        : [];
      const days = Math.max(0, ...products.map((p) => p.category?.returnWindowDays ?? 7), products.length ? 0 : 7);
      await tx.subOrder.update({
        where: { id: subOrderId },
        data: {
          status: SubOrderStatus.DELIVERED,
          deliveredAt: at,
          returnWindowEndsAt: new Date(at.getTime() + days * DAY),
          ...(sub.status === SubOrderStatus.PACKED || sub.status === SubOrderStatus.CONFIRMED
            ? { shippedAt: at }
            : {}),
        },
      });
      await event(SubOrderStatus.DELIVERED, 'Delivered');
      return { userId: sub.order.userId, orderId: sub.orderId, subOrderId };
    } else if (to === S.FAILED_ATTEMPT) {
      await event(sub.status, note ? `Delivery attempt failed: ${note}`.slice(0, 120) : 'Delivery attempt failed');
    } else if (to === S.RTO_INITIATED) {
      await event(sub.status, 'Could not be delivered; returning to the seller');
    } else if (to === S.RTO_DELIVERED) {
      await event(sub.status, 'Returned to the seller');
    } else if (to === S.LOST) {
      await event(sub.status, 'Shipment lost in transit; support will contact you');
    }
    return null;
  }

  /** Goods coming back from a failed delivery go through Inbound like any other receipt. */
  private async receiptForRto(
    tx: Prisma.TransactionClient,
    shipmentId: string,
    shipmentNumber: string,
    awb: string | null,
    warehouseId: string,
    pickListId: string,
    at: Date,
  ) {
    const lines = await tx.pickLine.findMany({ where: { pickListId, pickedQty: { gt: 0 } } });
    if (!lines.length) return;
    const lots = await tx.stockLot.findMany({
      where: { id: { in: lines.map((l) => l.lotId).filter((x): x is string => Boolean(x)) } },
      select: { id: true, batch: true, expiryOn: true },
    });
    await tx.inboundReceipt.create({
      data: {
        receiptNumber: docNumber('GRN'),
        warehouseId,
        source: InboundSource.RETURN,
        supplierName: `Returned shipment ${shipmentNumber}`,
        reference: awb?.slice(0, 40) ?? null,
        expectedOn: new Date(`${istToday(at)}T00:00:00.000Z`),
        note: 'Made automatically when the courier returned this shipment (RTO). Check and put away.',
        createdByName: 'Trustlon logistics',
        lines: {
          create: lines.map((l) => {
            const lot = lots.find((x) => x.id === l.lotId);
            return {
              productId: l.productId,
              productName: l.productName,
              batch: lot?.batch ?? null,
              expiryOn: lot?.expiryOn ?? null,
              expectedQty: l.pickedQty,
            };
          }),
        },
      },
    });
    this.logger.log(`RTO receipt made for shipment ${shipmentId}`);
  }

  /* Lists and detail */

  private queueWhere(queue: ShipmentQuery['queue']): Prisma.ShipmentWhereInput {
    switch (queue) {
      case 'in_transit':
        return { status: { in: MOVING_STATUSES } };
      case 'failed':
        return { status: S.FAILED_ATTEMPT };
      case 'rto':
        return {
          OR: [
            { status: S.RTO_INITIATED },
            { status: S.RTO_DELIVERED, lastEventAt: { gte: new Date(Date.now() - 30 * DAY) } },
          ],
        };
      case 'eway':
        return { status: S.DELIVERED, ewayBill: { not: null }, ewayClosedAt: null };
      case 'delivered':
        return { status: S.DELIVERED };
      case 'all':
        return {};
      default:
        return { status: { notIn: CLOSED_STATUSES } };
    }
  }

  async list(query: ShipmentQuery) {
    const q = query.q?.trim();
    const scope: Prisma.ShipmentWhereInput = {
      ...(query.warehouseId ? { warehouseId: query.warehouseId } : {}),
      ...(query.mode ? { mode: query.mode } : {}),
      ...(query.direction ? { direction: query.direction } : {}),
      ...(query.courierId ? { courierId: query.courierId } : {}),
      ...(query.paymentMode ? { paymentMode: query.paymentMode } : {}),
    };
    const where: Prisma.ShipmentWhereInput = {
      AND: [
        scope,
        query.status ? { status: query.status } : this.queueWhere(query.queue),
        q
          ? {
              OR: [
                { shipmentNumber: { contains: q.toUpperCase() } },
                { awb: { contains: q.toUpperCase() } },
                { sourceNumber: { contains: q.toUpperCase() } },
                { shipTo: { contains: q, mode: 'insensitive' } },
                { toPincode: q },
              ],
            }
          : {},
      ],
    };
    const [rows, total, counts] = await Promise.all([
      this.prisma.shipment.findMany({
        where,
        orderBy: [{ lastEventAt: 'desc' }, { createdAt: 'desc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        include: {
          courier: { select: { code: true, name: true, trackingUrl: true } },
          rider: { select: { name: true } },
        },
      }),
      this.prisma.shipment.count({ where }),
      Promise.all(
        (['active', 'in_transit', 'failed', 'rto', 'eway'] as const).map(async (key) => [
          key,
          await this.prisma.shipment.count({ where: { AND: [scope, this.queueWhere(key)] } }),
        ]),
      ),
    ]);
    const stale = Date.now() - 2 * DAY;
    return {
      ...toPage(
        rows.map(({ courier, rider, otpEnc, ...s }) => ({
          ...s,
          otpSent: Boolean(otpEnc),
          courier: courier ? { code: courier.code, name: courier.name } : null,
          riderName: rider?.name ?? null,
          trackingUrl: trackingLink(courier?.trackingUrl, s.awb),
          late: Boolean(s.expectedBy && !CLOSED_STATUSES.includes(s.status) && s.expectedBy.getTime() < Date.now()),
          stale: MOVING_STATUSES.includes(s.status) && (s.lastEventAt?.getTime() ?? 0) < stale,
        })),
        total,
        query.page,
        query.pageSize,
      ),
      totals: Object.fromEntries(counts),
    };
  }

  async detail(id: string) {
    const s = await this.prisma.shipment.findUnique({
      where: { id },
      include: {
        courier: { select: { id: true, code: true, name: true, kind: true, trackingUrl: true } },
        rider: { select: { id: true, name: true, mobile: true } },
        manifest: { select: { id: true, manifestNumber: true, status: true } },
        warehouse: { select: { id: true, code: true, name: true } },
        events: { orderBy: { occurredAt: 'asc' } },
      },
    });
    if (!s) throw new NotFoundException('Shipment not found');
    const pick = s.pickListId
      ? await this.prisma.pickList.findUnique({
          where: { id: s.pickListId },
          select: { id: true, pickNumber: true, packages: { select: { sscc: true, kind: true, units: true } } },
        })
      : null;
    const { otpEnc, podKey, ...rest } = s;
    return {
      ...rest,
      otpSent: Boolean(otpEnc),
      hasPod: Boolean(podKey),
      trackingUrl: trackingLink(s.courier?.trackingUrl, s.awb),
      pickList: pick,
      allowed: SHIPMENT_TRANSITIONS[s.status],
    };
  }

  async pod(id: string) {
    const s = await this.prisma.shipment.findUnique({ where: { id }, select: { podKey: true } });
    if (!s?.podKey) throw new NotFoundException('No delivery photo');
    const ext = s.podKey.split('.').pop();
    return {
      content: await this.storage.read(s.podKey),
      contentType: ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg',
    };
  }

  /* Staff actions */

  async addEvent(id: string, dto: ShipmentEventDto, actor: Actor) {
    const name = await staffName(this.prisma, actor);
    await this.advance(id, dto.status, {
      source: 'STAFF',
      note: dto.note,
      location: dto.location,
      actorName: name,
      strict: true,
    });
    await this.audit.log(actor, {
      action: 'shipment.update',
      entity: 'shipment',
      entityId: id,
      summary: STATUS_TITLES[dto.status],
      reason: dto.note ?? null,
    });
    return this.detail(id);
  }

  async reattempt(id: string, dto: ReattemptDto, actor: Actor) {
    const s = await this.prisma.shipment.findUnique({ where: { id } });
    if (!s) throw new NotFoundException('Shipment not found');
    if (s.status !== S.FAILED_ATTEMPT) throw new ConflictException('Only a failed delivery can be tried again');
    if (dto.date < istToday()) throw new BadRequestException('Pick today or a later date');
    const name = await staffName(this.prisma, actor);
    const note = `Try again on ${dto.date}: ${dto.note}`;
    await this.advance(id, s.mode === ShipmentMode.HYPERLOCAL ? S.READY_FOR_RIDER : S.IN_TRANSIT, {
      source: 'STAFF',
      note,
      actorName: name,
      strict: true,
      data: {
        nextAttemptOn: new Date(`${dto.date}T00:00:00.000Z`),
        ...(s.mode === ShipmentMode.HYPERLOCAL ? { rider: { disconnect: true } } : {}),
      },
    });
    await this.audit.log(actor, { action: 'shipment.reattempt', entity: 'shipment', entityId: id, summary: note });
    return this.detail(id);
  }

  async rto(id: string, reason: string, actor: Actor) {
    const name = await staffName(this.prisma, actor);
    await this.advance(id, S.RTO_INITIATED, { source: 'STAFF', note: reason, actorName: name, strict: true });
    await this.audit.log(actor, { action: 'shipment.rto', entity: 'shipment', entityId: id, summary: 'Return to origin', reason });
    return this.detail(id);
  }

  async cancel(id: string, reason: string, actor: Actor) {
    const s = await this.prisma.shipment.findUnique({ where: { id } });
    if (!s) throw new NotFoundException('Shipment not found');
    if (!CANCELLABLE.includes(s.status))
      throw new ConflictException('The courier or rider already has this shipment');
    const name = await staffName(this.prisma, actor);
    await this.advance(id, S.CANCELLED, { source: 'STAFF', note: reason, actorName: name, strict: true });
    await this.audit.log(actor, {
      action: 'shipment.cancel',
      entity: 'shipment',
      entityId: id,
      summary: `${s.shipmentNumber}; the pick list can be booked again`,
      reason,
    });
    return this.detail(id);
  }

  /** The courier has closed the trip, so the e-way bill can be closed on the GST portal. */
  async closeEway(id: string, actor: Actor) {
    const s = await this.prisma.shipment.findUnique({ where: { id } });
    if (!s) throw new NotFoundException('Shipment not found');
    if (s.status !== S.DELIVERED || !s.ewayBill || s.ewayClosedAt)
      throw new ConflictException('Only a delivered shipment with an open e-way bill can be closed');
    await this.prisma.shipment.update({ where: { id }, data: { ewayClosedAt: new Date() } });
    await this.audit.log(actor, {
      action: 'shipment.eway_close',
      entity: 'shipment',
      entityId: id,
      summary: `E-way bill ${s.ewayBill} closed`,
    });
    return this.detail(id);
  }

  /* Pickup manifests */

  async manifests(query: ManifestQuery) {
    const where: Prisma.PickupManifestWhereInput = {
      ...(query.warehouseId ? { warehouseId: query.warehouseId } : {}),
      ...(query.status ? { status: query.status } : {}),
    };
    const [rows, total, ready] = await Promise.all([
      this.prisma.pickupManifest.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        include: {
          courier: { select: { name: true, code: true } },
          _count: { select: { shipments: true } },
        },
      }),
      this.prisma.pickupManifest.count({ where }),
      // Booked shipments not on a manifest yet, per courier.
      this.prisma.shipment.groupBy({
        by: ['courierId'],
        where: {
          status: S.BOOKED,
          mode: ShipmentMode.COURIER,
          ...(query.warehouseId ? { warehouseId: query.warehouseId } : {}),
        },
        _count: { _all: true },
      }),
    ]);
    const couriers = await this.prisma.courierPartner.findMany({
      where: { id: { in: ready.map((r) => r.courierId).filter((x): x is string => Boolean(x)) } },
      select: { id: true, name: true },
    });
    return {
      ...toPage(
        rows.map(({ _count, ...m }) => ({ ...m, shipments: _count.shipments })),
        total,
        query.page,
        query.pageSize,
      ),
      ready: ready
        .filter((r) => r.courierId)
        .map((r) => ({
          courierId: r.courierId!,
          courierName: couriers.find((c) => c.id === r.courierId)?.name ?? '—',
          shipments: r._count._all,
        })),
    };
  }

  async createManifest(dto: CreateManifestDto, actor: Actor) {
    const where: Prisma.ShipmentWhereInput = {
      warehouseId: dto.warehouseId,
      courierId: dto.courierId,
      status: S.BOOKED,
      mode: ShipmentMode.COURIER,
      ...(dto.shipmentIds?.length ? { id: { in: dto.shipmentIds } } : {}),
    };
    const shipments = await this.prisma.shipment.findMany({ where, select: { id: true } });
    if (!shipments.length) throw new BadRequestException('No booked shipments for this courier');
    const name = await staffName(this.prisma, actor);
    const manifest = await this.prisma.pickupManifest.create({
      data: {
        manifestNumber: docNumber('MF'),
        warehouseId: dto.warehouseId,
        courierId: dto.courierId,
        createdByName: name,
      },
    });
    for (const s of shipments)
      await this.advance(s.id, S.MANIFESTED, {
        source: 'STAFF',
        note: `On manifest ${manifest.manifestNumber}`,
        actorName: name,
        data: { manifest: { connect: { id: manifest.id } } },
      });
    await this.audit.log(actor, {
      action: 'manifest.create',
      entity: 'pickup_manifest',
      entityId: manifest.id,
      summary: `${manifest.manifestNumber}: ${shipments.length} shipments`,
    });
    return this.manifest(manifest.id);
  }

  async manifest(id: string) {
    const m = await this.prisma.pickupManifest.findUnique({
      where: { id },
      include: {
        courier: { select: { id: true, name: true, code: true } },
        shipments: {
          orderBy: { createdAt: 'asc' },
          select: {
            id: true,
            shipmentNumber: true,
            awb: true,
            sourceNumber: true,
            shipTo: true,
            toPincode: true,
            packages: true,
            weightGrams: true,
            codPaise: true,
            valuePaise: true,
            ewayBill: true,
            status: true,
          },
        },
      },
    });
    if (!m) throw new NotFoundException('Manifest not found');
    const w = await this.prisma.warehouse.findUnique({
      where: { id: m.warehouseId },
      select: { code: true, name: true, address: true, city: true, pincode: true },
    });
    return { ...m, warehouse: w };
  }

  async removeFromManifest(id: string, shipmentId: string, actor: Actor) {
    const m = await this.prisma.pickupManifest.findUnique({ where: { id } });
    if (!m) throw new NotFoundException('Manifest not found');
    if (m.status !== ManifestStatus.OPEN) throw new ConflictException('This manifest was handed over');
    const s = await this.prisma.shipment.findFirst({ where: { id: shipmentId, manifestId: id } });
    if (!s) throw new NotFoundException('Shipment is not on this manifest');
    const name = await staffName(this.prisma, actor);
    await this.advance(shipmentId, S.BOOKED, {
      source: 'STAFF',
      note: `Taken off manifest ${m.manifestNumber}`,
      actorName: name,
      strict: true,
      data: { manifest: { disconnect: true } },
    });
    return this.manifest(id);
  }

  /** The courier's pickup person signs for the parcels; they count as picked up. */
  async handover(id: string, dto: HandoverDto, actor: Actor) {
    const m = await this.prisma.pickupManifest.findUnique({
      where: { id },
      include: { shipments: { select: { id: true, status: true } } },
    });
    if (!m) throw new NotFoundException('Manifest not found');
    if (m.status !== ManifestStatus.OPEN) throw new ConflictException('Already handed over');
    if (!m.shipments.length) throw new BadRequestException('The manifest is empty');
    const name = await staffName(this.prisma, actor);
    const now = new Date();
    for (const s of m.shipments.filter((x) => x.status === S.MANIFESTED))
      await this.advance(s.id, S.PICKED_UP, {
        source: 'STAFF',
        note: `Handed to ${dto.handedTo}${dto.vehicleNumber ? ` (${dto.vehicleNumber})` : ''}`,
        actorName: name,
        occurredAt: now,
      });
    await this.prisma.pickupManifest.update({
      where: { id },
      data: {
        status: ManifestStatus.HANDED_OVER,
        handedTo: dto.handedTo,
        vehicleNumber: dto.vehicleNumber ?? null,
        handedOverAt: now,
      },
    });
    await this.audit.log(actor, {
      action: 'manifest.handover',
      entity: 'pickup_manifest',
      entityId: id,
      summary: `${m.manifestNumber} handed to ${dto.handedTo}`,
    });
    return this.manifest(id);
  }

  /* Courier webhooks */

  /** Makes a new webhook secret; shown once, stored encrypted. */
  async rotateSecret(courierId: string, actor: Actor) {
    const courier = await this.prisma.courierPartner.findUnique({ where: { id: courierId } });
    if (!courier) throw new NotFoundException('Courier not found');
    const secret = randomBytes(32).toString('hex');
    await this.prisma.courierPartner.update({
      where: { id: courierId },
      data: { webhookSecretEnc: this.encryption.encrypt(secret), webhookSecretSetAt: new Date() },
    });
    await this.audit.log(actor, {
      action: 'courier.webhook_secret',
      entity: 'courier_partner',
      entityId: courierId,
      summary: `New webhook secret for ${courier.name}`,
    });
    return { secret, url: `/api/v1/webhooks/couriers/${courier.code}` };
  }

  /**
   * POST /webhooks/couriers/:code with header X-Trustlon-Signature = hex HMAC-SHA256 of the raw
   * body. Body: { awb, status, eventId?, occurredAt?, location?, note? } or { events: [...] }.
   */
  async ingest(code: string, raw: Buffer | undefined, signature: string) {
    const courier = await this.prisma.courierPartner.findUnique({ where: { code: code.toUpperCase() } });
    if (!courier?.webhookSecretEnc || !courier.active) throw new NotFoundException('Unknown courier');
    if (!raw?.length) throw new BadRequestException('Empty body');
    const expected = createHmac('sha256', this.encryption.decrypt(courier.webhookSecretEnc)).update(raw).digest();
    const given = Buffer.from(signature.replace(/^sha256=/i, '').trim(), 'hex');
    if (given.length !== expected.length || !timingSafeEqual(given, expected))
      throw new UnauthorizedException('Bad signature');
    let body: unknown;
    try {
      body = JSON.parse(raw.toString('utf8'));
    } catch {
      throw new BadRequestException('Body is not JSON');
    }
    const list = (
      Array.isArray((body as { events?: unknown }).events) ? (body as { events: unknown[] }).events : [body]
    ).slice(0, 200) as Array<Record<string, unknown>>;
    let accepted = 0;
    let ignored = 0;
    for (const e of list) {
      const awb = typeof e.awb === 'string' ? e.awb.trim().toUpperCase() : '';
      const status = courierStatus(e.status);
      const shipment = awb
        ? await this.prisma.shipment.findFirst({ where: { courierId: courier.id, awb }, select: { id: true } })
        : null;
      if (!shipment || !status) {
        ignored++;
        continue;
      }
      const when = typeof e.occurredAt === 'string' ? new Date(e.occurredAt) : new Date();
      const occurredAt = Number.isNaN(when.getTime()) || when.getTime() > Date.now() + 3_600_000 ? new Date() : when;
      const externalId =
        typeof e.eventId === 'string' && e.eventId
          ? e.eventId.slice(0, 80)
          : createHash('sha256').update(`${awb}|${status}|${occurredAt.toISOString()}`).digest('hex').slice(0, 40);
      const r = await this.advance(shipment.id, status, {
        source: 'WEBHOOK',
        note: typeof e.note === 'string' ? e.note : null,
        location: typeof e.location === 'string' ? e.location : null,
        externalId,
        occurredAt,
        actorName: courier.name,
      });
      if (r.changed) accepted++;
      else ignored++;
    }
    return { accepted, ignored };
  }

  /* Numbers for the Overview */

  async overview(warehouseId?: string) {
    const scope = warehouseId ? { warehouseId } : {};
    const since = new Date(Date.now() - 30 * DAY);
    const [inTransit, failed, rtoOpen, ewayOpen, closed30, rto30, ready, codWithCarrier] = await Promise.all([
      this.prisma.shipment.count({ where: { ...scope, status: { in: MOVING_STATUSES } } }),
      this.prisma.shipment.count({ where: { ...scope, status: S.FAILED_ATTEMPT } }),
      this.prisma.shipment.count({ where: { ...scope, status: S.RTO_INITIATED } }),
      this.prisma.shipment.count({ where: { ...scope, status: S.DELIVERED, ewayBill: { not: null }, ewayClosedAt: null } }),
      this.prisma.shipment.count({
        where: { ...scope, direction: 'FORWARD', status: { in: [S.DELIVERED, S.RTO_DELIVERED, S.RTO_INITIATED] }, lastEventAt: { gte: since } },
      }),
      this.prisma.shipment.count({
        where: { ...scope, direction: 'FORWARD', status: { in: [S.RTO_DELIVERED, S.RTO_INITIATED] }, lastEventAt: { gte: since } },
      }),
      this.prisma.shipment.count({ where: { ...scope, status: { in: [S.BOOKED, S.READY_FOR_RIDER] } } }),
      this.prisma.shipment.aggregate({
        where: { ...scope, codStatus: CodStatus.COLLECTED },
        _sum: { codPaise: true },
        _count: { _all: true },
      }),
    ]);
    return {
      shipmentsInTransit: inTransit,
      failedDeliveries: failed,
      rtoOpen,
      ewayToClose: ewayOpen,
      awaitingPickup: ready,
      rtoRatePercent: closed30 ? Math.round((rto30 / closed30) * 1000) / 10 : null,
      codWithCarrierPaise: codWithCarrier._sum.codPaise ?? 0,
      codWithCarrierCount: codWithCarrier._count._all,
    };
  }

  /** Today's start in IST, for "delivered today" counts. */
  todayStart() {
    return istDayStart(istToday());
  }
}
