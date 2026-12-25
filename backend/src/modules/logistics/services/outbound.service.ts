import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  FulfilmentStatus,
  PickStatus,
  Prisma,
  PurchaseOrderStatus,
  StockLotStatus,
  FulfilledBy,
  SubOrderStatus,
} from '@prisma/client';
import { PrismaService } from '../../../infrastructure/database/prisma.service';
import { Actor, AuditService } from '../../../common/admin/audit.service';
import { toPage } from '../../../utils/pagination';
import {
  CancelPickDto,
  ConfirmPickDto,
  CreatePickListsDto,
  DispatchDto,
  PackDto,
  PickQuery,
  ScanDto,
} from '../dto/warehouse.dto';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { ShipmentsService } from './shipments.service';
import { STOCK_CHANGED } from '../helpers/stock-math';
import { Db, docNumber, gs1CheckDigit, movement, staffName, warehouseOrThrow } from '../helpers/stock';

/** An e-way bill is needed for goods worth more than ₹50,000. */
const EWAY_LIMIT_PAISE = 5_000_000;

interface Need {
  productId: string | null;
  productName: string;
  quantity: number;
}

/**
 * Outbound (panel design section 6): pick lists from confirmed brand-direct orders and accepted
 * purchase orders, first-expiry-first-out lot allocation, scan-to-pick, packing into cases and
 * pallets with SSCC labels, and dispatch with the e-way bill check.
 */
@Injectable()
export class OutboundService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly config: ConfigService,
    private readonly shipments: ShipmentsService,
    private readonly events: EventEmitter2,
  ) {}

  /** Tells the fulfilment engine which products these pick lists touch. */
  private changed(pickListIds: string[]) {
    if (!pickListIds.length) return;
    void this.prisma.pickLine
      .findMany({ where: { pickListId: { in: pickListIds } }, select: { productId: true } })
      .then((rows) =>
        this.events.emit(STOCK_CHANGED, { productIds: rows.map((r) => r.productId).filter((x): x is string => Boolean(x)) }),
      )
      .catch(() => undefined);
  }

  /** The warehouse brand's vendor account and organization, which own its orders. */
  private async owner(warehouseId: string) {
    const w = await warehouseOrThrow(this.prisma, warehouseId);
    if (!w.organizationId) return { warehouse: w, orgId: null, vendorId: null };
    const org = await this.prisma.organization.findUnique({
      where: { id: w.organizationId },
      select: { vendorId: true },
    });
    return { warehouse: w, orgId: w.organizationId, vendorId: org?.vendorId ?? null };
  }

  /** Confirmed orders and accepted purchase orders that have no pick list yet. */
  async sources(warehouseId: string) {
    const { orgId, vendorId } = await this.owner(warehouseId);
    if (!orgId)
      return { orders: [], purchaseOrders: [], channelOrders: [], note: 'Link this warehouse to a brand to see its orders' };
    const listed = await this.prisma.pickList.findMany({
      where: { status: { not: PickStatus.CANCELLED } },
      select: { sourceId: true },
    });
    const taken = listed.map((p) => p.sourceId);
    const channel = await this.prisma.fulfilmentOrder.findMany({
      where: { warehouseId, status: FulfilmentStatus.PROCESSING, id: { notIn: taken } },
      orderBy: [{ speed: 'desc' }, { createdAt: 'asc' }],
      take: 100,
      include: { lines: { select: { productName: true, quantity: true } } },
    });
    const [orders, pos] = await Promise.all([
      vendorId
        ? this.prisma.subOrder.findMany({
            where: { vendorId, status: SubOrderStatus.CONFIRMED, fulfilledBy: FulfilledBy.TRUSTLON, id: { notIn: taken } },
            orderBy: { createdAt: 'asc' },
            take: 100,
            select: {
              id: true,
              subOrderNumber: true,
              createdAt: true,
              itemsTotalPaise: true,
              items: { select: { productName: true, quantity: true } },
              order: { select: { orderNumber: true } },
            },
          })
        : [],
      this.prisma.purchaseOrder.findMany({
        where: { brandId: orgId, status: PurchaseOrderStatus.ACCEPTED, id: { notIn: taken } },
        orderBy: { createdAt: 'asc' },
        take: 100,
        select: {
          id: true,
          poNumber: true,
          createdAt: true,
          totalPaise: true,
          units: true,
          partner: { select: { name: true } },
        },
      }),
    ]);
    return {
      orders: orders.map((o) => ({
        id: o.id,
        number: o.subOrderNumber,
        orderNumber: o.order.orderNumber,
        createdAt: o.createdAt,
        valuePaise: o.itemsTotalPaise,
        units: o.items.reduce((t, i) => t + i.quantity, 0),
        items: o.items.map((i) => `${i.quantity} × ${i.productName}`).join(', '),
      })),
      purchaseOrders: pos.map((p) => ({
        id: p.id,
        number: p.poNumber,
        createdAt: p.createdAt,
        valuePaise: p.totalPaise,
        units: p.units,
        partner: p.partner.name,
      })),
      channelOrders: channel.map((o) => ({
        id: o.id,
        number: o.orderNumber,
        channel: o.channel,
        channelOrderRef: o.channelOrderRef,
        speed: o.speed,
        paymentMode: o.paymentMode,
        createdAt: o.createdAt,
        valuePaise: o.valuePaise,
        units: o.lines.reduce((t, l) => t + l.quantity, 0),
        items: o.lines.map((l) => `${l.quantity} × ${l.productName}`).join(', '),
      })),
      note: null,
    };
  }

  /** Picks lots first-expiry-first-out; any shortfall becomes a line with no lot. */
  private async allocate(tx: Db, warehouseId: string, needs: Need[]) {
    const lines: Array<{ productId: string | null; productName: string; lotId: string | null; lotCode: string | null; binCode: string | null; quantity: number }> = [];
    for (const need of needs) {
      let left = need.quantity;
      if (need.productId) {
        const lots = await tx.stockLot.findMany({
          where: { warehouseId, productId: need.productId, status: StockLotStatus.AVAILABLE, quantity: { gt: 0 } },
          orderBy: [{ expiryOn: { sort: 'asc', nulls: 'last' } }, { createdAt: 'asc' }],
          include: { bin: { select: { code: true, kind: true } } },
        });
        // Units already promised to open pick lists are not free.
        const promised = await tx.pickLine.groupBy({
          by: ['lotId'],
          where: { lotId: { in: lots.map((l) => l.id) }, pickList: { status: { in: [PickStatus.OPEN, PickStatus.PICKING] } } },
          _sum: { quantity: true },
        });
        for (const lot of lots) {
          if (!left) break;
          if (lot.bin.kind === 'QUARANTINE' || lot.bin.kind === 'RECEIVING') continue;
          const free = lot.quantity - (promised.find((p) => p.lotId === lot.id)?._sum.quantity ?? 0);
          if (free <= 0) continue;
          const take = Math.min(free, left);
          lines.push({ productId: need.productId, productName: need.productName, lotId: lot.id, lotCode: lot.lotCode, binCode: lot.bin.code, quantity: take });
          left -= take;
        }
      }
      if (left > 0)
        lines.push({ productId: need.productId, productName: need.productName, lotId: null, lotCode: null, binCode: null, quantity: left });
    }
    return lines;
  }

  async createPickLists(dto: CreatePickListsDto, actor: Actor) {
    const { orgId, vendorId } = await this.owner(dto.warehouseId);
    if (!orgId) throw new BadRequestException('Link this warehouse to a brand first');
    const made: string[] = [];
    for (const s of dto.sources) {
      if (await this.prisma.pickList.findFirst({ where: { sourceType: s.type, sourceId: s.id, status: { not: PickStatus.CANCELLED } } }))
        continue;
      await this.prisma.$transaction(async (tx) => {
        let needs: Need[];
        let number: string;
        let shipTo: string | null;
        let value: number;
        if (s.type === 'ORDER') {
          const sub = await tx.subOrder.findFirst({
            where: { id: s.id, vendorId: vendorId ?? undefined, status: SubOrderStatus.CONFIRMED, fulfilledBy: FulfilledBy.TRUSTLON },
            include: { items: true, order: { select: { orderNumber: true, shippingAddress: true } } },
          });
          if (!sub) throw new BadRequestException('An order is not confirmed, not this brand’s, or shipped by the seller');
          needs = sub.items.map((i) => ({ productId: i.productId, productName: i.productName, quantity: i.quantity }));
          number = sub.subOrderNumber;
          const addr = sub.order.shippingAddress as { name?: string; city?: string; pincode?: string } | null;
          shipTo = addr ? [addr.name, addr.city, addr.pincode].filter(Boolean).join(', ') : null;
          value = sub.itemsTotalPaise;
        } else if (s.type === 'MCF') {
          const mcf = await tx.fulfilmentOrder.findFirst({
            where: { id: s.id, warehouseId: dto.warehouseId, status: FulfilmentStatus.PROCESSING },
            include: { lines: true },
          });
          if (!mcf) throw new BadRequestException('A channel order is not waiting at this warehouse');
          needs = mcf.lines.map((l) => ({ productId: l.productId, productName: l.productName, quantity: l.quantity }));
          number = mcf.orderNumber;
          shipTo = [mcf.shipToName, mcf.shipToCity, mcf.shipToPincode].join(', ');
          value = mcf.valuePaise;
        } else {
          const po = await tx.purchaseOrder.findFirst({
            where: { id: s.id, brandId: orgId, status: PurchaseOrderStatus.ACCEPTED },
            include: { items: true, partner: { select: { name: true, city: true } } },
          });
          if (!po) throw new BadRequestException('A purchase order is not accepted or not this brand’s');
          needs = po.items.map((i) => ({ productId: i.productId, productName: i.name, quantity: i.quantity }));
          number = po.poNumber;
          shipTo = [po.partner.name, po.partner.city].filter(Boolean).join(', ');
          value = po.totalPaise;
        }
        const lines = await this.allocate(tx, dto.warehouseId, needs);
        const pick = await tx.pickList.create({
          data: {
            pickNumber: docNumber('PK'),
            warehouseId: dto.warehouseId,
            sourceType: s.type,
            sourceId: s.id,
            sourceNumber: number.slice(0, 30),
            shipTo: shipTo?.slice(0, 200) ?? null,
            valuePaise: value,
            lines: { create: lines },
          },
        });
        made.push(pick.id);
      });
    }
    await this.audit.log(actor, {
      action: 'pick_list.create',
      entity: 'warehouse',
      entityId: dto.warehouseId,
      summary: `${made.length} pick lists made`,
    });
    this.changed(made);
    return { created: made.length, ids: made };
  }

  async list(query: PickQuery) {
    const q = query.q?.trim();
    const where: Prisma.PickListWhereInput = {
      ...(query.warehouseId ? { warehouseId: query.warehouseId } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(q
        ? {
            OR: [
              { pickNumber: { contains: q.toUpperCase() } },
              { sourceNumber: { contains: q.toUpperCase() } },
              { shipTo: { contains: q, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [rows, total, byStatus] = await Promise.all([
      this.prisma.pickList.findMany({
        where,
        orderBy: { createdAt: 'asc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        include: {
          lines: { select: { quantity: true, pickedQty: true, lotId: true } },
          _count: { select: { packages: true } },
        },
      }),
      this.prisma.pickList.count({ where }),
      this.prisma.pickList.groupBy({
        by: ['status'],
        where: query.warehouseId ? { warehouseId: query.warehouseId } : {},
        _count: { _all: true },
      }),
    ]);
    return {
      ...toPage(
        rows.map(({ lines, _count, ...p }) => ({
          ...p,
          units: lines.reduce((t, l) => t + l.quantity, 0),
          picked: lines.reduce((t, l) => t + l.pickedQty, 0),
          short: lines.filter((l) => !l.lotId).reduce((t, l) => t + l.quantity, 0),
          packages: _count.packages,
        })),
        total,
        query.page,
        query.pageSize,
      ),
      totals: Object.fromEntries(byStatus.map((s) => [s.status, s._count._all])),
    };
  }

  async detail(id: string) {
    const p = await this.prisma.pickList.findUnique({
      where: { id },
      include: {
        warehouse: { select: { id: true, code: true, name: true } },
        lines: { orderBy: [{ binCode: 'asc' }, { productName: 'asc' }] },
        packages: { orderBy: { createdAt: 'asc' } },
      },
    });
    if (!p) throw new NotFoundException('Pick list not found');
    const [shipment, destination] = await Promise.all([
      this.prisma.shipment.findFirst({
        where: { pickListId: id, status: { not: 'CANCELLED' } },
        select: {
          id: true,
          shipmentNumber: true,
          status: true,
          mode: true,
          awb: true,
          freightPaise: true,
          courier: { select: { name: true } },
          rider: { select: { name: true } },
        },
      }),
      this.shipments.destinationFor(p.sourceType, p.sourceId).catch(() => null),
    ]);
    return {
      ...p,
      shipment,
      destination: destination ? { pincode: destination.pincode, codPaise: destination.codPaise } : null,
      ewayBillNeeded: p.valuePaise > EWAY_LIMIT_PAISE,
      packages: p.packages.map((pk) => ({ ...pk, label: `(00)${pk.sscc}` })),
    };
  }

  /** One scan: a lot label (LOT-…) or a unit's printed code; it must match a line still to pick. */
  async scan(id: string, dto: ScanDto, actor: Actor) {
    const p = await this.prisma.pickList.findUnique({ where: { id }, include: { lines: true } });
    if (!p) throw new NotFoundException('Pick list not found');
    if (p.status !== PickStatus.OPEN && p.status !== PickStatus.PICKING)
      throw new ConflictException('This pick list is no longer being picked');
    const qty = dto.quantity ?? 1;
    let line = p.lines.find((l) => l.lotCode === dto.code && l.pickedQty < l.quantity);
    if (!line) {
      const unit = await this.prisma.serializedUnit.findUnique({ where: { code: dto.code }, select: { productId: true } });
      if (unit?.productId)
        line = p.lines.find((l) => l.lotId && l.productId === unit.productId && l.pickedQty < l.quantity);
    }
    if (!line) throw new BadRequestException(`${dto.code} is not on this pick list, or that line is already picked`);
    if (line.pickedQty + qty > line.quantity)
      throw new BadRequestException(`Only ${line.quantity - line.pickedQty} more of this line to pick`);
    const name = await staffName(this.prisma, actor);
    await this.prisma.$transaction([
      this.prisma.pickLine.update({ where: { id: line.id }, data: { pickedQty: { increment: qty } } }),
      this.prisma.pickList.update({ where: { id }, data: { status: PickStatus.PICKING, pickerName: p.pickerName ?? name } }),
    ]);
    return this.detail(id);
  }

  /** Ends picking: stock leaves the lots; a shortfall needs a reason. */
  async confirmPick(id: string, dto: ConfirmPickDto, actor: Actor) {
    const p = await this.prisma.pickList.findUnique({ where: { id }, include: { lines: true } });
    if (!p) throw new NotFoundException('Pick list not found');
    if (p.status !== PickStatus.OPEN && p.status !== PickStatus.PICKING)
      throw new ConflictException('This pick list is not being picked');
    const short = p.lines.reduce((t, l) => t + (l.quantity - l.pickedQty), 0);
    if (!p.lines.some((l) => l.pickedQty > 0)) throw new BadRequestException('Nothing has been picked yet');
    if (short && (!dto.shortReason || dto.shortReason.length < 3))
      throw new BadRequestException({ message: `${short} units were not picked; say why`, field: 'shortReason' });
    const name = await staffName(this.prisma, actor);
    await this.prisma.$transaction(async (tx) => {
      for (const l of p.lines.filter((x) => x.lotId && x.pickedQty > 0)) {
        const lot = await tx.stockLot.findUnique({ where: { id: l.lotId! } });
        if (!lot || lot.quantity < l.pickedQty)
          throw new ConflictException(`${l.lotCode} no longer has ${l.pickedQty} units; count the bin`);
        await tx.stockLot.update({ where: { id: lot.id }, data: { quantity: { decrement: l.pickedQty } } });
        await movement(tx, {
          warehouseId: p.warehouseId,
          lotId: lot.id,
          kind: 'PICK',
          quantity: -l.pickedQty,
          fromBin: l.binCode,
          reference: p.pickNumber,
          actor,
          actorName: name,
        });
      }
      await tx.pickList.update({ where: { id }, data: { status: PickStatus.PICKED, pickedAt: new Date() } });
      await this.audit.log(
        actor,
        {
          action: 'pick_list.picked',
          entity: 'pick_list',
          entityId: id,
          summary: `${p.pickNumber} for ${p.sourceNumber}`,
          reason: short ? `${short} short: ${dto.shortReason}` : null,
        },
        tx,
      );
    });
    this.changed([id]);
    return this.detail(id);
  }

  /** The next SSCC: extension digit 0, the GS1 company prefix, a serial, and the check digit. */
  private async nextSscc(tx: Db): Promise<string> {
    const prefix = String(this.config.get('GS1_COMPANY_PREFIX') ?? '8900000').replace(/\D/g, '').slice(0, 10) || '8900000';
    const counter = await tx.ssccCounter.upsert({
      where: { id: 'default' },
      create: { id: 'default', next: 2n },
      update: { next: { increment: 1n } },
    });
    const serial = (counter.next - 1n).toString().padStart(16 - prefix.length, '0').slice(-(16 - prefix.length));
    const body = `0${prefix}${serial}`;
    return body + gs1CheckDigit(body);
  }

  async pack(id: string, dto: PackDto, actor: Actor) {
    const p = await this.prisma.pickList.findUnique({ where: { id }, include: { lines: true, packages: true } });
    if (!p) throw new NotFoundException('Pick list not found');
    if (p.status !== PickStatus.PICKED && p.status !== PickStatus.PACKED)
      throw new ConflictException('Pack after picking is confirmed');
    const picked = p.lines.reduce((t, l) => t + l.pickedQty, 0);
    const packed = p.packages.reduce((t, k) => t + k.units, 0) + dto.packages.reduce((t, k) => t + k.units, 0);
    if (packed > picked) throw new BadRequestException(`Only ${picked} units were picked`);
    await this.prisma.$transaction(async (tx) => {
      for (const k of dto.packages)
        await tx.package.create({
          data: { pickListId: id, sscc: await this.nextSscc(tx), kind: k.kind, units: k.units, weightGrams: k.weightGrams ?? null },
        });
      if (packed === picked) {
        await tx.pickList.update({ where: { id }, data: { status: PickStatus.PACKED, packedAt: new Date() } });
        if (p.sourceType === 'ORDER')
          await tx.subOrder.update({ where: { id: p.sourceId }, data: { status: SubOrderStatus.PACKED } });
      }
      await this.audit.log(
        actor,
        { action: 'pick_list.pack', entity: 'pick_list', entityId: id, summary: `${p.pickNumber}: ${dto.packages.length} packages` },
        tx,
      );
    });
    return this.detail(id);
  }

  /** Books the shipment (courier or riders); the order shows as shipped when it is collected. */
  async dispatch(id: string, dto: DispatchDto, actor: Actor) {
    await this.shipments.book(id, dto, actor);
    return this.detail(id);
  }

  /** Cancels a pick list; units already taken go back to their lots. */
  async cancel(id: string, dto: CancelPickDto, actor: Actor) {
    const p = await this.prisma.pickList.findUnique({ where: { id }, include: { lines: true } });
    if (!p) throw new NotFoundException('Pick list not found');
    if (p.status === PickStatus.DISPATCHED || p.status === PickStatus.CANCELLED)
      throw new ConflictException('This pick list can’t be cancelled');
    if (await this.prisma.shipment.findFirst({ where: { pickListId: id, status: { not: 'CANCELLED' } } }))
      throw new ConflictException('Cancel its shipment first');
    const name = await staffName(this.prisma, actor);
    const taken = p.status === PickStatus.PICKED || p.status === PickStatus.PACKED;
    await this.prisma.$transaction(async (tx) => {
      if (taken)
        for (const l of p.lines.filter((x) => x.lotId && x.pickedQty > 0)) {
          await tx.stockLot.update({ where: { id: l.lotId! }, data: { quantity: { increment: l.pickedQty } } });
          await movement(tx, {
            warehouseId: p.warehouseId,
            lotId: l.lotId,
            kind: 'RETURN',
            quantity: l.pickedQty,
            toBin: l.binCode,
            reference: p.pickNumber,
            note: dto.reason,
            actor,
            actorName: name,
          });
        }
      await tx.package.deleteMany({ where: { pickListId: id } });
      await tx.pickList.update({ where: { id }, data: { status: PickStatus.CANCELLED } });
      if (p.sourceType === 'ORDER' && p.status === PickStatus.PACKED)
        await tx.subOrder.update({ where: { id: p.sourceId }, data: { status: SubOrderStatus.CONFIRMED } });
      await this.audit.log(
        actor,
        { action: 'pick_list.cancel', entity: 'pick_list', entityId: id, summary: p.pickNumber, reason: dto.reason },
        tx,
      );
    });
    this.changed([id]);
    return this.detail(id);
  }
}
