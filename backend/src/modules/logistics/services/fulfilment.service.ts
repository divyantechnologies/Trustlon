import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import {
  FulfilmentChannel,
  FulfilmentSpeed,
  FulfilmentStatus,
  OrgType,
  PickStatus,
  Prisma,
} from '@prisma/client';
import { PrismaService } from '../../../infrastructure/database/prisma.service';
import { Actor, AuditService } from '../../../common/admin/audit.service';
import {
  CreateFulfilmentDto,
  FulfilmentQuery,
  ImportFulfilmentDto,
} from '../dto/fulfilment.dto';
import { trackingLink, zoneFor } from '../helpers/shipping-rules';
import { productSearchWhere, SearchField } from '../helpers/product-search';
import { STOCK_CHANGED, stockByProduct } from '../helpers/stock-math';
import { docNumber, staffName } from '../helpers/stock';

/** Fulfilment fees in paise, the way multi-channel fulfilment is priced. */
export const FULFILMENT_FEES = {
  perOrder: 2_500,
  perUnit: 1_000,
  speed: { STANDARD: 0, EXPEDITED: 3_000, PRIORITY: 6_000 } as Record<FulfilmentSpeed, number>,
};

export function feeBreakdown(speed: FulfilmentSpeed, units: number) {
  const order = FULFILMENT_FEES.perOrder;
  const unit = FULFILMENT_FEES.perUnit * units;
  const fast = FULFILMENT_FEES.speed[speed];
  return { orderPaise: order, unitsPaise: unit, speedPaise: fast, totalPaise: order + unit + fast };
}

/** Orders above ₹1 crore are split; amounts are stored as 32-bit paise. */
const MAX_ORDER_PAISE = 1_000_000_000;
const ZONE_RANK = { LOCAL: 0, REGIONAL: 1, METRO: 2, NATIONAL: 3, SPECIAL: 4 } as const;
const OPEN: FulfilmentStatus[] = [FulfilmentStatus.PROCESSING, FulfilmentStatus.ON_HOLD, FulfilmentStatus.UNFULFILLABLE];

/**
 * Fulfilled by Trustlon (SRS Module 5, like Amazon Multi-Channel Fulfilment): a brand sells on its
 * own website, Amazon, Flipkart or anywhere else, and Trustlon picks, packs and ships those orders
 * from the brand's stock in Trustlon warehouses. Orders join the normal Outbound flow.
 */
@Injectable()
export class FulfilmentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly events: EventEmitter2,
  ) {}

  private async brand(organizationId: string) {
    const org = await this.prisma.organization.findUnique({
      where: { id: organizationId },
      select: { id: true, name: true, orgType: true, vendorId: true },
    });
    if (!org || org.orgType !== OrgType.BRAND || !org.vendorId)
      throw new BadRequestException('Choose a brand with a selling account');
    return org;
  }

  /**
   * The warehouse that can ship every line, closest to the customer first. Each warehouse's free
   * stock is what is available less pick lists and channel orders already waiting there.
   */
  private async allocate(organizationId: string, pincode: string, lines: Array<{ productId: string; productName: string; quantity: number }>, exceptOrderId?: string) {
    const warehouses = await this.prisma.warehouse.findMany({
      where: { organizationId, active: true },
      select: { id: true, code: true, pincode: true },
    });
    if (!warehouses.length) return { warehouseId: null, reason: 'The brand has no Trustlon warehouse yet' };
    const productIds = [...new Set(lines.map((l) => l.productId))];
    const need = new Map<string, number>();
    for (const l of lines) need.set(l.productId, (need.get(l.productId) ?? 0) + l.quantity);
    const waiting = await this.prisma.fulfilmentLine.findMany({
      where: {
        productId: { in: productIds },
        order: { status: FulfilmentStatus.PROCESSING, warehouseId: { not: null }, ...(exceptOrderId ? { id: { not: exceptOrderId } } : {}) },
      },
      select: { productId: true, quantity: true, orderId: true, order: { select: { warehouseId: true } } },
    });
    const listed = new Set(
      (
        await this.prisma.pickList.findMany({
          where: { sourceId: { in: [...new Set(waiting.map((w) => w.orderId))] }, status: { not: PickStatus.CANCELLED } },
          select: { sourceId: true },
        })
      ).map((p) => p.sourceId),
    );
    const options: Array<{ id: string; rank: number; short: string[] }> = [];
    for (const w of warehouses) {
      const stock = await stockByProduct(this.prisma, { productIds, warehouseId: w.id });
      const short: string[] = [];
      for (const [pid, qty] of need) {
        const s = stock.get(pid);
        const held = waiting
          .filter((x) => x.productId === pid && x.order.warehouseId === w.id && !listed.has(x.orderId))
          .reduce((t, x) => t + x.quantity, 0);
        const free = Math.max(0, (s?.available ?? 0) - (s?.reserved ?? 0) - held);
        if (free < qty) {
          const name = lines.find((l) => l.productId === pid)?.productName ?? 'a product';
          short.push(`${qty - free} × ${name}`);
        }
      }
      options.push({ id: w.id, rank: ZONE_RANK[zoneFor(w.pincode, pincode)], short });
    }
    const ok = options.filter((o) => !o.short.length).sort((a, b) => a.rank - b.rank);
    if (ok.length) return { warehouseId: ok[0].id, reason: null };
    const best = options.sort((a, b) => a.short.length - b.short.length)[0];
    return { warehouseId: null, reason: `Not enough stock: short ${best.short.join(', ')}`.slice(0, 300) };
  }

  async create(dto: CreateFulfilmentDto, actor: Actor) {
    const org = await this.brand(dto.organizationId);
    if (
      await this.prisma.fulfilmentOrder.findUnique({
        where: {
          organizationId_channel_channelOrderRef: {
            organizationId: org.id,
            channel: dto.channel,
            channelOrderRef: dto.channelOrderRef,
          },
        },
      })
    )
      throw new ConflictException({ message: 'This channel order was already sent to Trustlon', field: 'channelOrderRef' });
    const products = await this.prisma.product.findMany({
      where: { id: { in: dto.lines.map((l) => l.productId) } },
      select: { id: true, name: true, vendorId: true, pricePaise: true },
    });
    const lines = dto.lines.map((l) => {
      const p = products.find((x) => x.id === l.productId);
      if (!p || p.vendorId !== org.vendorId) throw new BadRequestException(`A product is not in ${org.name}'s catalogue`);
      return {
        productId: p.id,
        productName: p.name.slice(0, 200),
        quantity: l.quantity,
        unitPricePaise: l.unitPricePaise ?? p.pricePaise,
      };
    });
    const value = lines.reduce((t, l) => t + l.quantity * l.unitPricePaise, 0);
    const units = lines.reduce((t, l) => t + l.quantity, 0);
    if (value > MAX_ORDER_PAISE)
      throw new BadRequestException('Order value is over ₹1 crore; split it into smaller orders');
    const alloc = await this.allocate(org.id, dto.shipToPincode, lines);
    const name = await staffName(this.prisma, actor);
    const order = await this.prisma.fulfilmentOrder.create({
      data: {
        orderNumber: docNumber('MCF'),
        organizationId: org.id,
        channel: dto.channel,
        channelOrderRef: dto.channelOrderRef,
        speed: dto.speed,
        status: alloc.warehouseId ? FulfilmentStatus.PROCESSING : FulfilmentStatus.UNFULFILLABLE,
        paymentMode: dto.paymentMode,
        codPaise: dto.paymentMode === 'COD' ? (dto.codPaise ?? value) : 0,
        valuePaise: value,
        feePaise: feeBreakdown(dto.speed, units).totalPaise,
        warehouseId: alloc.warehouseId,
        holdReason: alloc.reason,
        shipToName: dto.shipToName,
        shipToPhone: dto.shipToPhone,
        shipToLine1: dto.shipToLine1,
        shipToLine2: dto.shipToLine2 ?? null,
        shipToCity: dto.shipToCity,
        shipToState: dto.shipToState,
        shipToPincode: dto.shipToPincode,
        createdByName: name,
        lines: { create: lines },
      },
    });
    await this.audit.log(actor, {
      action: 'fulfilment.create',
      entity: 'fulfilment_order',
      entityId: order.id,
      summary: `${order.orderNumber} from ${dto.channel} ${dto.channelOrderRef} for ${org.name}`,
    });
    this.events.emit(STOCK_CHANGED, { productIds: lines.map((l) => l.productId) });
    return this.detail(order.id);
  }

  /** Orders from a CSV export of the channel; one row per product. */
  async importCsv(dto: ImportFulfilmentDto, actor: Actor) {
    const org = await this.brand(dto.organizationId);
    const rows = dto.csv.split(/\r?\n/).map((l) => l.split(',').map((c) => c.trim().replace(/^"|"$/g, '')));
    const body = rows.filter((r, i) => r.length >= 12 && !(i === 0 && /ref|order/i.test(r[0])));
    const groups = new Map<string, string[][]>();
    for (const r of body) groups.set(`${r[1]}|${r[0]}`, [...(groups.get(`${r[1]}|${r[0]}`) ?? []), r]);
    const created: string[] = [];
    const failed: Array<{ ref: string; error: string }> = [];
    for (const [key, list] of groups) {
      const [first] = list;
      const ref = key.split('|')[1];
      try {
        const channel = first[1].toUpperCase().replace(/\s+/g, '_') as FulfilmentChannel;
        if (!Object.values(FulfilmentChannel).includes(channel)) throw new Error(`Unknown channel "${first[1]}"`);
        const speed = (first[3] || 'STANDARD').toUpperCase() as FulfilmentSpeed;
        if (!Object.values(FulfilmentSpeed).includes(speed)) throw new Error(`Unknown speed "${first[3]}"`);
        const payment = first[2].toUpperCase();
        if (payment !== 'PREPAID' && payment !== 'COD') throw new Error('Payment must be PREPAID or COD');
        if (!/^[1-9]\d{5}$/.test(first[9])) throw new Error('Bad PIN code');
        if (!first[4] || !/^\+?\d{10,15}$/.test(first[5].replace(/[\s-]/g, ''))) throw new Error('Name or phone missing');
        if (list.some((r) => !/^[0-9a-f-]{36}$/i.test(r[10]) || !(Number(r[11]) >= 1)))
          throw new Error('Each row needs a product id and a quantity');
        const order = await this.create(
          {
            organizationId: org.id,
            channel,
            channelOrderRef: ref.slice(0, 60),
            speed,
            paymentMode: payment as 'PREPAID' | 'COD',
            shipToName: first[4].slice(0, 100),
            shipToPhone: first[5].replace(/[\s-]/g, '').slice(0, 20),
            shipToLine1: first[6].slice(0, 200),
            shipToCity: first[7].slice(0, 80),
            shipToState: first[8].slice(0, 60),
            shipToPincode: first[9],
            lines: list.map((r) => ({
              productId: r[10],
              quantity: Number(r[11]),
              unitPricePaise: r[12] ? Math.round(Number(r[12]) * 100) : undefined,
            })),
          },
          actor,
        );
        created.push(order.orderNumber);
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        failed.push({ ref, error: msg.slice(0, 200) });
      }
    }
    return { created: created.length, orders: created, failed };
  }

  async list(query: FulfilmentQuery) {
    const q = query.q?.trim();
    const base: Prisma.FulfilmentOrderWhereInput = {
      ...(query.warehouseId ? { warehouseId: query.warehouseId } : {}),
      ...(query.organizationId ? { organizationId: query.organizationId } : {}),
      ...(query.channel ? { channel: query.channel } : {}),
      ...(query.paymentMode ? { paymentMode: query.paymentMode } : {}),
    };
    const where: Prisma.FulfilmentOrderWhereInput = {
      ...base,
      ...(query.status ? { status: query.status } : {}),
      ...(q
        ? {
            OR: [
              { orderNumber: { contains: q.toUpperCase() } },
              { channelOrderRef: { contains: q, mode: 'insensitive' } },
              { shipToName: { contains: q, mode: 'insensitive' } },
              { shipToPincode: q },
            ],
          }
        : {}),
    };
    const [rows, total, byStatus, sums] = await Promise.all([
      this.prisma.fulfilmentOrder.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        include: { lines: { select: { quantity: true } } },
      }),
      this.prisma.fulfilmentOrder.count({ where }),
      this.prisma.fulfilmentOrder.groupBy({ by: ['status'], where: base, _count: { _all: true } }),
      this.prisma.fulfilmentOrder.aggregate({
        where: { ...base, status: { not: FulfilmentStatus.CANCELLED } },
        _sum: { valuePaise: true, feePaise: true, codPaise: true },
        _count: { _all: true },
      }),
    ]);
    const orgs = await this.prisma.organization.findMany({
      where: { id: { in: [...new Set(rows.map((r) => r.organizationId))] } },
      select: { id: true, name: true },
    });
    const warehouses = await this.prisma.warehouse.findMany({ select: { id: true, code: true } });
    const ships = await this.prisma.shipment.findMany({
      where: { sourceType: 'MCF', sourceId: { in: rows.map((r) => r.id) }, status: { not: 'CANCELLED' } },
      select: { id: true, sourceId: true, status: true, awb: true },
    });
    return {
      items: rows.map(({ lines, ...r }) => ({
        ...r,
        brand: orgs.find((o) => o.id === r.organizationId)?.name ?? '—',
        warehouseCode: warehouses.find((w) => w.id === r.warehouseId)?.code ?? null,
        units: lines.reduce((t, l) => t + l.quantity, 0),
        shipment: ships.find((s) => s.sourceId === r.id) ?? null,
      })),
      total,
      page: query.page,
      pageSize: query.pageSize,
      totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
      totals: Object.fromEntries(byStatus.map((s) => [s.status, s._count._all])),
      summary: {
        orders: sums._count._all,
        valuePaise: sums._sum.valuePaise ?? 0,
        feePaise: sums._sum.feePaise ?? 0,
        codPaise: sums._sum.codPaise ?? 0,
      },
    };
  }

  async detail(id: string) {
    const o = await this.prisma.fulfilmentOrder.findUnique({ where: { id }, include: { lines: true } });
    if (!o) throw new NotFoundException('Order not found');
    const [org, warehouse, pick, shipment] = await Promise.all([
      this.prisma.organization.findUnique({ where: { id: o.organizationId }, select: { id: true, name: true } }),
      o.warehouseId
        ? this.prisma.warehouse.findUnique({ where: { id: o.warehouseId }, select: { id: true, code: true, name: true } })
        : null,
      this.prisma.pickList.findFirst({
        where: { sourceId: id, status: { not: PickStatus.CANCELLED } },
        select: { id: true, pickNumber: true, status: true },
      }),
      this.prisma.shipment.findFirst({
        where: { sourceType: 'MCF', sourceId: id, status: { not: 'CANCELLED' } },
        select: {
          id: true,
          shipmentNumber: true,
          status: true,
          awb: true,
          freightPaise: true,
          codStatus: true,
          mode: true,
          deliveredAt: true,
          courier: { select: { name: true, trackingUrl: true } },
        },
      }),
    ]);
    const stock = await stockByProduct(this.prisma, { productIds: o.lines.map((l) => l.productId) });
    const units = o.lines.reduce((t, l) => t + l.quantity, 0);
    const fees = feeBreakdown(o.speed, units);
    return {
      ...o,
      brand: org,
      warehouse,
      pickList: pick,
      shipment: shipment
        ? { ...shipment, trackingUrl: trackingLink(shipment.courier?.trackingUrl, shipment.awb) }
        : null,
      fees: { ...fees, shippingPaise: shipment?.freightPaise ?? null, totalWithShippingPaise: fees.totalPaise + (shipment?.freightPaise ?? 0) },
      lines: o.lines.map((l) => ({ ...l, sellable: stock.get(l.productId)?.sellable ?? 0 })),
    };
  }

  /** Tries to find stock again for an order on hold or short of stock. */
  async retry(id: string, actor: Actor) {
    const o = await this.prisma.fulfilmentOrder.findUnique({ where: { id }, include: { lines: true } });
    if (!o) throw new NotFoundException('Order not found');
    if (o.status !== FulfilmentStatus.UNFULFILLABLE && o.status !== FulfilmentStatus.ON_HOLD)
      throw new ConflictException('Only an order on hold or short of stock can be tried again');
    const alloc = await this.allocate(o.organizationId, o.shipToPincode, o.lines, o.id);
    await this.prisma.fulfilmentOrder.update({
      where: { id },
      data: {
        status: alloc.warehouseId ? FulfilmentStatus.PROCESSING : FulfilmentStatus.UNFULFILLABLE,
        warehouseId: alloc.warehouseId,
        holdReason: alloc.reason,
      },
    });
    await this.audit.log(actor, {
      action: 'fulfilment.retry',
      entity: 'fulfilment_order',
      entityId: id,
      summary: alloc.warehouseId ? `${o.orderNumber}: stock found` : `${o.orderNumber}: ${alloc.reason}`,
    });
    this.events.emit(STOCK_CHANGED, { productIds: o.lines.map((l) => l.productId) });
    return this.detail(id);
  }

  async hold(id: string, reason: string, actor: Actor) {
    const o = await this.prisma.fulfilmentOrder.findUnique({ where: { id } });
    if (!o) throw new NotFoundException('Order not found');
    if (o.status !== FulfilmentStatus.PROCESSING) throw new ConflictException('Only a processing order can be held');
    if (await this.prisma.pickList.findFirst({ where: { sourceId: id, status: { not: PickStatus.CANCELLED } } }))
      throw new ConflictException('The warehouse is already picking it; cancel the pick list first');
    await this.prisma.fulfilmentOrder.update({ where: { id }, data: { status: FulfilmentStatus.ON_HOLD, holdReason: reason } });
    await this.audit.log(actor, { action: 'fulfilment.hold', entity: 'fulfilment_order', entityId: id, summary: o.orderNumber, reason });
    return this.detail(id);
  }

  async cancel(id: string, reason: string, actor: Actor) {
    const o = await this.prisma.fulfilmentOrder.findUnique({ where: { id }, include: { lines: true } });
    if (!o) throw new NotFoundException('Order not found');
    if (!OPEN.includes(o.status)) throw new ConflictException('This order has already shipped or ended');
    if (await this.prisma.pickList.findFirst({ where: { sourceId: id, status: { not: PickStatus.CANCELLED } } }))
      throw new ConflictException('Cancel its pick list in Outbound first');
    await this.prisma.fulfilmentOrder.update({
      where: { id },
      data: { status: FulfilmentStatus.CANCELLED, cancelReason: reason },
    });
    await this.audit.log(actor, { action: 'fulfilment.cancel', entity: 'fulfilment_order', entityId: id, summary: o.orderNumber, reason });
    this.events.emit(STOCK_CHANGED, { productIds: o.lines.map((l) => l.productId) });
    return this.detail(id);
  }

  /** Numbers for the Overview. */
  async overview(warehouseId?: string) {
    const scope = warehouseId ? { warehouseId } : {};
    const [processing, short, shipped30, active, expired] = await Promise.all([
      this.prisma.fulfilmentOrder.count({ where: { ...scope, status: FulfilmentStatus.PROCESSING } }),
      this.prisma.fulfilmentOrder.count({
        where: { ...(warehouseId ? { OR: [{ warehouseId }, { warehouseId: null }] } : {}), status: { in: [FulfilmentStatus.UNFULFILLABLE, FulfilmentStatus.ON_HOLD] } },
      }),
      this.prisma.fulfilmentOrder.count({
        where: { ...scope, shippedAt: { gte: new Date(Date.now() - 30 * 86_400_000) } },
      }),
      this.prisma.productBadge.count({ where: { status: 'ACTIVE' } }),
      this.prisma.productBadge.count({ where: { status: 'EXPIRED' } }),
    ]);
    return { mcfProcessing: processing, mcfNeedsAction: short, mcfShipped30: shipped30, badgesActive: active, badgesExpired: expired };
  }

  /** Brand products to choose from when typing an order in. */
  async catalogue(organizationId: string, q: string, by: SearchField = 'all') {
    const org = await this.brand(organizationId);
    const products = await this.prisma.product.findMany({
      where: { vendorId: org.vendorId!, deletedAt: null, ...(productSearchWhere(q, by) ?? {}) },
      select: { id: true, name: true, pricePaise: true, brand: true, sku: true, tuin: true },
      orderBy: { name: 'asc' },
      take: 30,
    });
    const stock = await stockByProduct(this.prisma, { productIds: products.map((p) => p.id) });
    return products.map((p) => ({ ...p, sellable: stock.get(p.id)?.sellable ?? 0 }));
  }
}
