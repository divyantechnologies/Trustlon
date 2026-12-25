import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { OtpChannel, OtpPurpose, ShipmentDirection, ShipmentMode, ShipmentStatus } from '@prisma/client';
import { randomInt, randomUUID } from 'crypto';
import { PrismaService } from '../../../infrastructure/database/prisma.service';
import { Actor, AuditService } from '../../../common/admin/audit.service';
import { STAFF_ROLES } from '../../../common/admin/permissions';
import { Encryption } from '../../../infrastructure/security/security.module';
import { detectImageType, FileStorage } from '../../../infrastructure/storage/file-storage';
import { OTP_SENDER, OtpSender } from '../../../infrastructure/notifications/otp-sender';
import { AssignDto, DeliverDto, LocationDto, RiderDto, RiderStatusDto } from '../dto/shipping.dto';
import { CLOSED_STATUSES } from '../helpers/shipping-rules';
import { ShipmentsService } from './shipments.service';
import { staffName } from '../helpers/stock';

const S = ShipmentStatus;
const MAX_OTP_TRIES = 5;
/** A rider who has not sent a location for this long shows as offline. */
const ONLINE_WINDOW_MS = 10 * 60_000;
const ACTIVE_TRIP: ShipmentStatus[] = [S.ASSIGNED, S.PICKED_UP, S.IN_TRANSIT, S.OUT_FOR_DELIVERY];

export interface UploadedPhoto {
  buffer: Buffer;
  size: number;
}

/**
 * Hyperlocal dispatch (SRS Module 5): riders, the dispatch board, rider assignment, the rider map,
 * and the rider app's own-trip actions: pickup scan, delivery OTP and proof of delivery.
 */
@Injectable()
export class DispatchService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly shipments: ShipmentsService,
    private readonly encryption: Encryption,
    private readonly storage: FileStorage,
    @Inject(OTP_SENDER) private readonly sender: OtpSender,
  ) {}

  /* Riders */

  async riders(warehouseId?: string) {
    const today = this.shipments.todayStart();
    const riders = await this.prisma.rider.findMany({
      where: warehouseId ? { OR: [{ warehouseId }, { warehouseId: null }] } : {},
      orderBy: [{ active: 'desc' }, { name: 'asc' }],
    });
    const [load, done] = await Promise.all([
      this.prisma.shipment.groupBy({
        by: ['riderId'],
        where: { riderId: { in: riders.map((r) => r.id) }, status: { in: ACTIVE_TRIP } },
        _count: { _all: true },
      }),
      this.prisma.shipment.groupBy({
        by: ['riderId'],
        where: { riderId: { in: riders.map((r) => r.id) }, status: S.DELIVERED, deliveredAt: { gte: today } },
        _count: { _all: true },
      }),
    ]);
    const users = await this.prisma.user.findMany({
      where: { id: { in: riders.map((r) => r.userId).filter((x): x is string => Boolean(x)) } },
      select: { id: true, email: true },
    });
    return riders.map((r) => ({
      ...r,
      online: r.online && Boolean(r.lastSeenAt && Date.now() - r.lastSeenAt.getTime() < ONLINE_WINDOW_MS),
      loginEmail: users.find((u) => u.id === r.userId)?.email ?? null,
      activeTrips: load.find((x) => x.riderId === r.id)?._count._all ?? 0,
      deliveredToday: done.find((x) => x.riderId === r.id)?._count._all ?? 0,
    }));
  }

  private async loginFor(email: string | undefined, riderId?: string) {
    if (!email) return null;
    const user = await this.prisma.user.findFirst({
      where: { email: { equals: email, mode: 'insensitive' } },
      select: { id: true, role: true },
    });
    if (!user || !STAFF_ROLES.includes(user.role))
      throw new BadRequestException({
        message: 'No staff login with this email. Add the rider as staff in Super Admin first.',
        field: 'loginEmail',
      });
    const other = await this.prisma.rider.findFirst({
      where: { userId: user.id, ...(riderId ? { id: { not: riderId } } : {}) },
    });
    if (other) throw new ConflictException({ message: `This login is already ${other.name}'s`, field: 'loginEmail' });
    return user.id;
  }

  async createRider(dto: RiderDto, actor: Actor) {
    if (await this.prisma.rider.findUnique({ where: { mobile: dto.mobile } }))
      throw new ConflictException({ message: 'A rider with this mobile exists', field: 'mobile' });
    const userId = await this.loginFor(dto.loginEmail);
    const r = await this.prisma.rider.create({
      data: {
        name: dto.name,
        mobile: dto.mobile,
        warehouseId: dto.warehouseId ?? null,
        vehicle: dto.vehicle ?? null,
        active: dto.active,
        userId,
      },
    });
    await this.audit.log(actor, { action: 'rider.create', entity: 'rider', entityId: r.id, summary: r.name });
    return r;
  }

  async updateRider(id: string, dto: RiderDto, actor: Actor) {
    const before = await this.prisma.rider.findUnique({ where: { id } });
    if (!before) throw new NotFoundException('Rider not found');
    const clash = await this.prisma.rider.findFirst({ where: { mobile: dto.mobile, id: { not: id } } });
    if (clash) throw new ConflictException({ message: 'A rider with this mobile exists', field: 'mobile' });
    const userId = await this.loginFor(dto.loginEmail, id);
    if (!dto.active) {
      const busy = await this.prisma.shipment.count({ where: { riderId: id, status: { in: ACTIVE_TRIP } } });
      if (busy) throw new ConflictException(`Reassign the rider's ${busy} open trips first`);
    }
    const r = await this.prisma.rider.update({
      where: { id },
      data: {
        name: dto.name,
        mobile: dto.mobile,
        warehouseId: dto.warehouseId ?? null,
        vehicle: dto.vehicle ?? null,
        active: dto.active,
        userId,
        ...(dto.active ? {} : { online: false }),
      },
    });
    await this.audit.log(actor, { action: 'rider.update', entity: 'rider', entityId: id, summary: r.name });
    return r;
  }

  /* Dispatch board */

  async board(warehouseId?: string) {
    const today = this.shipments.todayStart();
    const rows = await this.prisma.shipment.findMany({
      where: {
        mode: ShipmentMode.HYPERLOCAL,
        ...(warehouseId ? { warehouseId } : {}),
        OR: [{ status: { notIn: CLOSED_STATUSES } }, { status: S.DELIVERED, deliveredAt: { gte: today } }],
      },
      orderBy: { createdAt: 'asc' },
      include: { rider: { select: { id: true, name: true } } },
    });
    const card = ({ otpEnc, podKey, rider, ...s }: (typeof rows)[number]) => ({
      ...s,
      otpSent: Boolean(otpEnc),
      hasPod: Boolean(podKey),
      riderName: rider?.name ?? null,
    });
    return {
      ready: rows.filter((r) => r.status === S.READY_FOR_RIDER).map(card),
      assigned: rows.filter((r) => r.status === S.ASSIGNED).map(card),
      onTheWay: rows
        .filter((r) => ([S.PICKED_UP, S.IN_TRANSIT, S.OUT_FOR_DELIVERY] as ShipmentStatus[]).includes(r.status))
        .map(card),
      failed: rows.filter((r) => r.status === S.FAILED_ATTEMPT).map(card),
      deliveredToday: rows.filter((r) => r.status === S.DELIVERED).map(card),
      riders: (await this.riders(warehouseId)).filter((r) => r.active),
    };
  }

  async assign(dto: AssignDto, actor: Actor) {
    const rider = await this.prisma.rider.findUnique({ where: { id: dto.riderId } });
    if (!rider?.active) throw new BadRequestException('Choose an active rider');
    const list = await this.prisma.shipment.findMany({ where: { id: { in: dto.shipmentIds } } });
    if (list.length !== dto.shipmentIds.length) throw new NotFoundException('A shipment was not found');
    for (const s of list) {
      if (s.mode !== ShipmentMode.HYPERLOCAL) throw new BadRequestException(`${s.shipmentNumber} goes by courier`);
      if (s.status !== S.READY_FOR_RIDER && s.status !== S.ASSIGNED)
        throw new ConflictException(`${s.shipmentNumber} can't be assigned now`);
    }
    const name = await staffName(this.prisma, actor);
    for (const s of list)
      await this.shipments.advance(s.id, S.ASSIGNED, {
        source: 'STAFF',
        note: `Assigned to ${rider.name}`,
        actorName: name,
        strict: true,
        data: { rider: { connect: { id: rider.id } } },
      });
    await this.audit.log(actor, {
      action: 'dispatch.assign',
      entity: 'rider',
      entityId: rider.id,
      summary: `${list.length} trips to ${rider.name}`,
    });
    return { assigned: list.length };
  }

  async unassign(shipmentId: string, actor: Actor) {
    const s = await this.prisma.shipment.findUnique({ where: { id: shipmentId } });
    if (!s) throw new NotFoundException('Shipment not found');
    if (s.status !== S.ASSIGNED) throw new ConflictException('Only a trip not yet picked up can be taken back');
    const name = await staffName(this.prisma, actor);
    await this.shipments.advance(shipmentId, S.READY_FOR_RIDER, {
      source: 'STAFF',
      note: 'Taken back from the rider',
      actorName: name,
      strict: true,
      data: { rider: { disconnect: true } },
    });
    return { ok: true };
  }

  /** Riders' last positions and where their open trips go, for the rider map. */
  async map(warehouseId?: string) {
    const riders = (await this.riders(warehouseId)).filter((r) => r.active);
    const trips = await this.prisma.shipment.findMany({
      where: {
        mode: ShipmentMode.HYPERLOCAL,
        status: { in: [S.READY_FOR_RIDER, ...ACTIVE_TRIP, S.FAILED_ATTEMPT] },
        ...(warehouseId ? { warehouseId } : {}),
      },
      select: { id: true, shipmentNumber: true, status: true, riderId: true, toPincode: true, shipTo: true, direction: true },
    });
    const warehouses = await this.prisma.warehouse.findMany({
      where: warehouseId ? { id: warehouseId } : { active: true },
      select: { id: true, code: true, pincode: true },
    });
    const pins = [
      ...new Set(
        [...trips.map((t) => t.toPincode), ...warehouses.map((w) => w.pincode)].filter(
          (x): x is string => Boolean(x),
        ),
      ),
    ];
    const coords = await this.prisma.pincode.findMany({
      where: { pincode: { in: pins } },
      select: { pincode: true, latitude: true, longitude: true },
    });
    const at = (pin: string | null) => {
      const c = coords.find((x) => x.pincode === pin);
      return c?.latitude != null && c.longitude != null ? { lat: c.latitude, lng: c.longitude } : null;
    };
    return {
      riders: riders.map((r) => ({
        id: r.id,
        name: r.name,
        online: r.online,
        lastSeenAt: r.lastSeenAt,
        activeTrips: r.activeTrips,
        position: r.lastLat != null && r.lastLng != null ? { lat: r.lastLat, lng: r.lastLng } : null,
      })),
      trips: trips.map((t) => ({ ...t, position: at(t.toPincode) })),
      warehouses: warehouses.map((w) => ({ id: w.id, code: w.code, position: at(w.pincode) })),
    };
  }

  /* Rider app: a rider sees and acts only on their own trips */

  private async me(actor: Actor) {
    const rider = await this.prisma.rider.findUnique({ where: { userId: actor.id } });
    if (!rider) throw new ForbiddenException('Your login is not linked to a rider. Ask the dispatch desk.');
    if (!rider.active) throw new ForbiddenException('Your rider account is paused');
    return rider;
  }

  private async myTrip(actor: Actor, id: string) {
    const rider = await this.me(actor);
    const s = await this.prisma.shipment.findUnique({ where: { id } });
    if (!s || s.riderId !== rider.id) throw new NotFoundException('Trip not found');
    return { rider, s };
  }

  async myTrips(actor: Actor) {
    const rider = await this.me(actor);
    const today = this.shipments.todayStart();
    const rows = await this.prisma.shipment.findMany({
      where: {
        riderId: rider.id,
        OR: [
          { status: { in: ACTIVE_TRIP } },
          { status: { in: [S.DELIVERED, S.FAILED_ATTEMPT] }, lastEventAt: { gte: today } },
        ],
      },
      orderBy: [{ status: 'asc' }, { createdAt: 'asc' }],
      include: { warehouse: { select: { name: true, address: true, city: true, pincode: true } } },
    });
    const trips = rows.map(({ otpEnc, podKey, ...s }) => ({
      ...s,
      otpRequired: Boolean(otpEnc),
      hasPod: Boolean(podKey),
    }));
    const delivered = rows.filter((r) => r.status === S.DELIVERED);
    return {
      rider: {
        id: rider.id,
        name: rider.name,
        vehicle: rider.vehicle,
        online: rider.online,
        lastSeenAt: rider.lastSeenAt,
      },
      trips,
      today: {
        delivered: delivered.length,
        failed: rows.filter((r) => r.status === S.FAILED_ATTEMPT).length,
        codCollectedPaise: delivered.reduce((t, r) => t + r.codPaise, 0),
      },
    };
  }

  async setStatus(actor: Actor, dto: RiderStatusDto) {
    const rider = await this.me(actor);
    await this.prisma.rider.update({
      where: { id: rider.id },
      data: {
        online: dto.online,
        lastSeenAt: new Date(),
        ...(dto.lat !== undefined && dto.lng !== undefined ? { lastLat: dto.lat, lastLng: dto.lng } : {}),
      },
    });
    return this.myTrips(actor);
  }

  async ping(actor: Actor, dto: LocationDto) {
    const rider = await this.me(actor);
    await this.prisma.rider.update({
      where: { id: rider.id },
      data: { lastLat: dto.lat, lastLng: dto.lng, lastSeenAt: new Date(), online: true },
    });
    return { ok: true };
  }

  /** Scan the parcel (AWB, shipment number, order number or SSCC) when taking it. */
  async pickup(actor: Actor, id: string, code: string) {
    const { rider, s } = await this.myTrip(actor, id);
    if (s.status !== S.ASSIGNED) throw new ConflictException('This trip was already picked up');
    const digits = code.replace(/\D/g, '');
    let ok = [s.awb, s.shipmentNumber, s.sourceNumber].some((x) => x && x.toUpperCase() === code);
    if (!ok && s.pickListId && digits.length === 18)
      ok = Boolean(await this.prisma.package.findFirst({ where: { pickListId: s.pickListId, sscc: digits } }));
    if (!ok) throw new BadRequestException('This label is not for this trip');
    const forward = s.direction === ShipmentDirection.FORWARD;
    await this.shipments.advance(id, S.PICKED_UP, { source: 'RIDER', actorName: rider.name, strict: true });
    let otp: string | null = null;
    if (forward && s.contactPhone) otp = String(randomInt(1000, 10_000));
    await this.shipments.advance(id, forward ? S.OUT_FOR_DELIVERY : S.IN_TRANSIT, {
      source: 'RIDER',
      actorName: rider.name,
      note: forward ? (otp ? 'Delivery OTP sent to the customer' : null) : 'On the way to the warehouse',
      strict: true,
      data: otp ? { otpEnc: this.encryption.encrypt(otp), otpAttempts: 0 } : {},
    });
    if (otp && s.contactPhone)
      await this.sender.send({
        channel: OtpChannel.SMS,
        target: s.contactPhone,
        code: otp,
        purpose: OtpPurpose.DELIVERY,
      });
    return this.myTrips(actor);
  }

  /** Delivery with the customer's OTP, the receiver's name and, where needed, a photo. */
  async deliver(actor: Actor, id: string, dto: DeliverDto, photo: UploadedPhoto | undefined) {
    const { rider, s } = await this.myTrip(actor, id);
    const forward = s.direction === ShipmentDirection.FORWARD;
    if (s.status !== (forward ? S.OUT_FOR_DELIVERY : S.IN_TRANSIT))
      throw new ConflictException('Pick up the parcel first');
    if (s.otpEnc) {
      if (s.otpAttempts >= MAX_OTP_TRIES)
        throw new ForbiddenException('Too many wrong OTPs. Call the dispatch desk.');
      if (!dto.otp) throw new BadRequestException({ message: 'Ask the customer for the OTP', field: 'otp' });
      if (this.encryption.decrypt(s.otpEnc) !== dto.otp) {
        await this.prisma.shipment.update({ where: { id }, data: { otpAttempts: { increment: 1 } } });
        throw new BadRequestException({
          message: `Wrong OTP; ${MAX_OTP_TRIES - s.otpAttempts - 1} tries left`,
          field: 'otp',
        });
      }
    } else if (!photo?.buffer?.length)
      throw new BadRequestException({ message: 'Take a photo of the delivered parcel', field: 'photo' });
    if (s.codPaise > 0 && !dto.collectedCod)
      throw new BadRequestException({ message: 'Collect the cash on delivery first', field: 'collectedCod' });
    let podKey: string | null = null;
    if (photo?.buffer?.length) {
      if (photo.size > 5 * 1024 * 1024) throw new BadRequestException('The photo must be under 5 MB');
      const type = detectImageType(photo.buffer);
      if (!type) throw new BadRequestException('Use a JPEG, PNG or WebP photo');
      podKey = `pod/${id}/${randomUUID()}.${type.extension}`;
      await this.storage.put(podKey, photo.buffer);
    }
    await this.shipments.advance(id, S.DELIVERED, {
      source: 'RIDER',
      actorName: rider.name,
      note: `Received by ${dto.receivedBy}${s.otpEnc ? ', OTP checked' : ''}${s.codPaise ? `, cash ₹${(s.codPaise / 100).toLocaleString('en-IN')} collected` : ''}`,
      strict: true,
      data: { podName: dto.receivedBy, ...(podKey ? { podKey } : {}), otpEnc: null },
    });
    return this.myTrips(actor);
  }

  async fail(actor: Actor, id: string, reason: string) {
    const { rider, s } = await this.myTrip(actor, id);
    if (!([S.OUT_FOR_DELIVERY, S.IN_TRANSIT, S.PICKED_UP] as ShipmentStatus[]).includes(s.status))
      throw new ConflictException('This trip is not out for delivery');
    await this.shipments.advance(id, S.FAILED_ATTEMPT, {
      source: 'RIDER',
      actorName: rider.name,
      note: reason,
      failureReason: reason,
      strict: true,
    });
    return this.myTrips(actor);
  }
}
