import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { CourierKind, Prisma, ShipmentStatus } from '@prisma/client';
import { PrismaService } from '../../../infrastructure/database/prisma.service';
import { Actor, AuditService } from '../../../common/admin/audit.service';
import { toPage } from '../../../utils/pagination';
import { CourierDto, PincodeQuery, PincodesUploadDto, QuoteQuery, RatesDto } from '../dto/shipping.dto';
import { freightFor, parsePincodeCsv, zoneFor } from '../helpers/shipping-rules';
import { warehouseOrThrow } from '../helpers/stock';

const S = ShipmentStatus;
const DAY = 86_400_000;

/**
 * Courier partners (SRS Module 5): courier accounts, rate cards per zone, serviceable PIN codes,
 * a price-and-speed quote for a parcel, and scorecards from the last 90 days of shipments.
 */
@Injectable()
export class CouriersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list() {
    const couriers = await this.prisma.courierPartner.findMany({
      orderBy: [{ kind: 'asc' }, { priority: 'asc' }, { name: 'asc' }],
      include: { _count: { select: { pincodes: true, rateCards: true } } },
    });
    const cards = await this.scorecards(couriers.map((c) => c.id));
    return couriers.map(({ _count, webhookSecretEnc, ...c }) => ({
      ...c,
      webhookReady: Boolean(webhookSecretEnc),
      pincodes: _count.pincodes,
      rateCards: _count.rateCards,
      score: cards.get(c.id) ?? null,
    }));
  }

  /** Delivered, on time, RTO and failed-attempt rates over 90 days. */
  private async scorecards(ids: string[]) {
    const since = new Date(Date.now() - 90 * DAY);
    const rows = await this.prisma.shipment.findMany({
      where: { courierId: { in: ids }, direction: 'FORWARD', createdAt: { gte: since } },
      select: {
        courierId: true,
        status: true,
        attempts: true,
        expectedBy: true,
        pickedUpAt: true,
        deliveredAt: true,
      },
    });
    const out = new Map<
      string,
      {
        shipments: number;
        delivered: number;
        onTimePercent: number | null;
        rtoPercent: number | null;
        firstAttemptPercent: number | null;
        avgDeliveryDays: number | null;
        grade: 'A' | 'B' | 'C' | 'D' | null;
      }
    >();
    for (const id of ids) {
      const mine = rows.filter((r) => r.courierId === id);
      const delivered = mine.filter((r) => r.status === S.DELIVERED);
      const finished = mine.filter((r) =>
        ([S.DELIVERED, S.RTO_INITIATED, S.RTO_DELIVERED, S.LOST] as ShipmentStatus[]).includes(r.status),
      );
      const rto = finished.filter((r) => r.status !== S.DELIVERED);
      const onTime = delivered.filter((r) => r.expectedBy && r.deliveredAt && r.deliveredAt <= r.expectedBy);
      const firstTry = delivered.filter((r) => r.attempts === 0);
      const days = delivered
        .filter((r) => r.pickedUpAt && r.deliveredAt)
        .map((r) => (r.deliveredAt!.getTime() - r.pickedUpAt!.getTime()) / DAY);
      const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : null);
      const onTimePercent = pct(onTime.length, delivered.length);
      const rtoPercent = pct(rto.length, finished.length);
      const grade =
        onTimePercent === null || rtoPercent === null
          ? null
          : onTimePercent >= 95 && rtoPercent <= 5
            ? 'A'
            : onTimePercent >= 85 && rtoPercent <= 10
              ? 'B'
              : onTimePercent >= 70
                ? 'C'
                : 'D';
      out.set(id, {
        shipments: mine.length,
        delivered: delivered.length,
        onTimePercent,
        rtoPercent,
        firstAttemptPercent: pct(firstTry.length, delivered.length),
        avgDeliveryDays: days.length ? Math.round((days.reduce((t, d) => t + d, 0) / days.length) * 10) / 10 : null,
        grade,
      });
    }
    return out;
  }

  async detail(id: string) {
    const c = await this.prisma.courierPartner.findUnique({
      where: { id },
      include: { rateCards: { orderBy: { zone: 'asc' } }, _count: { select: { pincodes: true } } },
    });
    if (!c) throw new NotFoundException('Courier not found');
    const { webhookSecretEnc, _count, ...rest } = c;
    const score = (await this.scorecards([id])).get(id) ?? null;
    return { ...rest, webhookReady: Boolean(webhookSecretEnc), pincodes: _count.pincodes, score };
  }

  async create(dto: CourierDto, actor: Actor) {
    if (await this.prisma.courierPartner.findUnique({ where: { code: dto.code } }))
      throw new ConflictException({ message: 'A courier with this code exists', field: 'code' });
    const c = await this.prisma.courierPartner.create({
      data: { ...dto, trackingUrl: dto.trackingUrl ?? null },
    });
    await this.audit.log(actor, { action: 'courier.create', entity: 'courier_partner', entityId: c.id, summary: c.name });
    return this.detail(c.id);
  }

  async update(id: string, dto: CourierDto, actor: Actor) {
    const before = await this.prisma.courierPartner.findUnique({ where: { id } });
    if (!before) throw new NotFoundException('Courier not found');
    if (dto.code !== before.code && (await this.prisma.courierPartner.findUnique({ where: { code: dto.code } })))
      throw new ConflictException({ message: 'A courier with this code exists', field: 'code' });
    if (before.kind === CourierKind.HYPERLOCAL && before.code === 'TRUSTLON_RIDERS' && dto.code !== before.code)
      throw new BadRequestException('The Trustlon riders code is fixed');
    await this.prisma.courierPartner.update({
      where: { id },
      data: { ...dto, trackingUrl: dto.trackingUrl ?? null },
    });
    await this.audit.log(actor, {
      action: 'courier.update',
      entity: 'courier_partner',
      entityId: id,
      summary: dto.name,
      before: { active: before.active, priority: before.priority, supportsCod: before.supportsCod },
      after: { active: dto.active, priority: dto.priority, supportsCod: dto.supportsCod },
    });
    return this.detail(id);
  }

  async saveRates(id: string, dto: RatesDto, actor: Actor) {
    await this.detail(id);
    const zones = new Set(dto.rates.map((r) => r.zone));
    if (zones.size !== dto.rates.length) throw new BadRequestException('Each zone once');
    await this.prisma.$transaction([
      this.prisma.rateCard.deleteMany({ where: { courierId: id, zone: { notIn: [...zones] } } }),
      ...dto.rates.map((r) =>
        this.prisma.rateCard.upsert({
          where: { courierId_zone: { courierId: id, zone: r.zone } },
          create: { courierId: id, ...r },
          update: r,
        }),
      ),
    ]);
    await this.audit.log(actor, {
      action: 'courier.rates',
      entity: 'courier_partner',
      entityId: id,
      summary: `Rate card saved for ${dto.rates.length} zones`,
    });
    return this.detail(id);
  }

  async pincodes(id: string, query: PincodeQuery) {
    const q = query.q?.trim();
    const where: Prisma.CourierPincodeWhereInput = { courierId: id, ...(q ? { pincode: { startsWith: q } } : {}) };
    const [rows, total, cod, pickup] = await Promise.all([
      this.prisma.courierPincode.findMany({
        where,
        orderBy: { pincode: 'asc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.prisma.courierPincode.count({ where }),
      this.prisma.courierPincode.count({ where: { courierId: id, cod: true } }),
      this.prisma.courierPincode.count({ where: { courierId: id, pickup: true } }),
    ]);
    return { ...toPage(rows, total, query.page, query.pageSize), codPincodes: cod, pickupPincodes: pickup };
  }

  /** Loads the courier's serviceability file, adding to or replacing the list. */
  async uploadPincodes(id: string, dto: PincodesUploadDto, actor: Actor) {
    const c = await this.detail(id);
    const { rows, errors } = parsePincodeCsv(dto.csv);
    if (!rows.length) throw new BadRequestException(errors[0] ?? 'No PIN codes found in the file');
    if (rows.length > 30_000) throw new BadRequestException('Up to 30,000 PIN codes at a time');
    await this.prisma.$transaction(
      async (tx) => {
        if (dto.replace) await tx.courierPincode.deleteMany({ where: { courierId: id } });
        else
          for (let i = 0; i < rows.length; i += 5_000)
            await tx.courierPincode.deleteMany({
              where: { courierId: id, pincode: { in: rows.slice(i, i + 5_000).map((r) => r.pincode) } },
            });
        for (let i = 0; i < rows.length; i += 2_000)
          await tx.courierPincode.createMany({
            data: rows.slice(i, i + 2_000).map((r) => ({ courierId: id, ...r })),
          });
      },
      { timeout: 60_000 },
    );
    await this.audit.log(actor, {
      action: 'courier.pincodes',
      entity: 'courier_partner',
      entityId: id,
      summary: `${rows.length} PIN codes ${dto.replace ? 'replaced' : 'added or updated'} for ${c.name}`,
    });
    return { saved: rows.length, skipped: errors.length, errors };
  }

  /**
   * Who can take this parcel, cheapest first. A courier with no PIN code list is treated as
   * serving everywhere the PIN code master marks serviceable.
   */
  async quote(query: QuoteQuery) {
    const w = await warehouseOrThrow(this.prisma, query.warehouseId);
    const zone = zoneFor(w.pincode, query.pincode);
    const cod = query.codPaise ?? 0;
    const [couriers, master] = await Promise.all([
      this.prisma.courierPartner.findMany({
        where: { active: true },
        include: {
          rateCards: { where: { zone } },
          pincodes: { where: { pincode: query.pincode } },
          _count: { select: { pincodes: true } },
        },
      }),
      this.prisma.pincode.findUnique({ where: { pincode: query.pincode } }),
    ]);
    const cards = await this.scorecards(couriers.map((c) => c.id));
    const options = couriers.map((c) => {
      const listed = c.pincodes[0];
      const hasList = c._count.pincodes > 0;
      const local = c.kind === CourierKind.HYPERLOCAL;
      let reason: string | null = null;
      if (local && zone !== 'LOCAL') reason = 'Riders deliver only in the same city';
      else if (hasList && !listed) reason = 'PIN code not served';
      else if (!hasList && !local && master && !master.serviceable) reason = 'PIN code not serviceable';
      else if (cod > 0 && (!c.supportsCod || (listed && !listed.cod) || (!listed && master && !master.codAvailable)))
        reason = 'No cash on delivery here';
      else if (listed && !listed.prepaid && cod === 0) reason = 'Only cash on delivery here';
      const rate = c.rateCards[0];
      if (!rate && !reason) reason = `No rate for the ${zone.toLowerCase()} zone`;
      const price = rate ? freightFor(rate, query.weightGrams, cod) : null;
      return {
        courierId: c.id,
        code: c.code,
        name: c.name,
        kind: c.kind,
        zone,
        available: !reason,
        reason,
        tatDays: local ? 0 : (listed?.tatDays ?? master?.deliveryDays ?? 4),
        freightPaise: price?.freightPaise ?? null,
        codChargePaise: price?.codChargePaise ?? null,
        totalPaise: price?.totalPaise ?? null,
        score: cards.get(c.id) ?? null,
      };
    });
    return {
      zone,
      from: w.pincode,
      to: query.pincode,
      city: master?.city ?? null,
      options: options.sort(
        (a, b) =>
          Number(b.available) - Number(a.available) ||
          (a.totalPaise ?? Infinity) - (b.totalPaise ?? Infinity) ||
          a.tatDays - b.tatDays,
      ),
    };
  }
}
