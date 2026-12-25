import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { BadgeStatus, PickStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../../../infrastructure/database/prisma.service';
import { Actor, AuditService } from '../../../common/admin/audit.service';
import { BADGE_KEYS, BADGES, FulfilmentEngineService } from './fulfilment-engine.service';
import { BadgeQuery, ProductCodesDto, ProductSearchQuery, SkuSettingsDto, StockProductsQuery } from '../dto/fulfilment.dto';
import { productCodeSelect, productSearchWhere, SearchField } from '../helpers/product-search';
import { stockByProduct } from '../helpers/stock-math';

const DAY = 86_400_000;

/**
 * Inventory by product (SRS Module 5): how much is in the building, ready to sell, set aside,
 * on hold and coming in; what moved in the last 30 days; store stock and badges.
 */
@Injectable()
export class StockInsightsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly engine: FulfilmentEngineService,
  ) {}

  /** Stock movements per product over a period, through each movement's lot. */
  private async flow(productIds: string[], since: Date, warehouseId?: string) {
    const lots = await this.prisma.stockLot.findMany({
      where: { productId: { in: productIds }, ...(warehouseId ? { warehouseId } : {}) },
      select: { id: true, productId: true },
    });
    const byLot = new Map(lots.map((l) => [l.id, l.productId!]));
    const moves = lots.length
      ? await this.prisma.stockMovement.groupBy({
          by: ['lotId', 'kind'],
          where: { lotId: { in: [...byLot.keys()] }, createdAt: { gte: since } },
          _sum: { quantity: true },
        })
      : [];
    const out = new Map<string, { received: number; shipped: number; returned: number; adjusted: number }>();
    for (const m of moves) {
      const pid = byLot.get(m.lotId!);
      if (!pid) continue;
      const r = out.get(pid) ?? { received: 0, shipped: 0, returned: 0, adjusted: 0 };
      const q = m._sum.quantity ?? 0;
      if (m.kind === 'RECEIVE') r.received += q;
      if (m.kind === 'DISPATCH') r.shipped += q;
      if (m.kind === 'RETURN') r.returned += q;
      if (m.kind === 'ADJUST') r.adjusted += q;
      out.set(pid, r);
    }
    return out;
  }

  async products(query: StockProductsQuery) {
    const stock = await stockByProduct(this.prisma, { warehouseId: query.warehouseId });
    // Store-wide numbers (demand from orders, sellable) come from the all-warehouse view.
    const all = query.warehouseId ? await stockByProduct(this.prisma, { productIds: [...stock.keys()] }) : stock;
    const ids = [...stock.keys()];
    const [products, skus, badges, flow] = await Promise.all([
      this.prisma.product.findMany({
        where: { id: { in: ids } },
        select: { id: true, name: true, slug: true, stock: true, imageUrl: true, pricePaise: true, brand: true, sku: true, tuin: true, vendor: { select: { displayName: true } } },
      }),
      this.prisma.fulfilmentSku.findMany({ where: { productId: { in: ids } } }),
      this.prisma.productBadge.findMany({
        where: { productId: { in: ids }, status: BadgeStatus.ACTIVE },
        select: { productId: true, badge: true },
      }),
      this.flow(ids, new Date(Date.now() - 30 * DAY), query.warehouseId),
    ]);
    const matching = await this.matching(query.q, query.by);
    const soon = Date.now() + 30 * DAY;
    let rows = ids.map((id) => {
      const s = stock.get(id)!;
      const a = all.get(id) ?? s;
      const p = products.find((x) => x.id === id);
      const sku = skus.find((x) => x.productId === id);
      const f = flow.get(id) ?? { received: 0, shipped: 0, returned: 0, adjusted: 0 };
      const perDay = f.shipped / 30;
      return {
        productId: id,
        productName: p?.name ?? s.productName,
        brand: p?.brand ?? null,
        seller: p?.vendor.displayName ?? null,
        sku: p?.sku ?? null,
        tuin: p?.tuin ?? null,
        imageUrl: p?.imageUrl ?? null,
        pricePaise: p?.pricePaise ?? null,
        onHand: s.onHand,
        available: s.available,
        atDock: s.atDock,
        onHold: s.onHold,
        reserved: s.reserved,
        demand: a.demand,
        sellable: Math.max(0, s.available - s.reserved - (query.warehouseId ? 0 : s.demand)),
        storeSellable: a.sellable,
        inbound: s.inbound,
        nearestExpiry: s.nearestExpiry,
        lots: s.lots,
        received30: f.received,
        shipped30: f.shipped,
        returned30: f.returned,
        daysOfCover: perDay > 0 ? Math.floor(a.sellable / perDay) : null,
        storeStock: p?.stock ?? null,
        syncEnabled: sku?.syncEnabled ?? false,
        safetyStock: sku?.safetyStock ?? 0,
        lastSyncedAt: sku?.lastSyncedAt ?? null,
        badges: badges.filter((b) => b.productId === id).map((b) => b.badge),
      };
    });
    if (matching) rows = rows.filter((r) => matching.has(r.productId));
    const totals = {
      products: rows.length,
      onHand: rows.reduce((t, r) => t + r.onHand, 0),
      sellable: rows.reduce((t, r) => t + r.sellable, 0),
      reserved: rows.reduce((t, r) => t + r.reserved, 0),
      onHold: rows.reduce((t, r) => t + r.onHold, 0),
      inbound: rows.reduce((t, r) => t + r.inbound, 0),
      shipped30: rows.reduce((t, r) => t + r.shipped30, 0),
      outOfStock: rows.filter((r) => r.storeSellable === 0).length,
      low: rows.filter((r) => r.storeSellable > 0 && r.daysOfCover !== null && r.daysOfCover < 7).length,
    };
    if (query.filter === 'out') rows = rows.filter((r) => r.storeSellable === 0);
    if (query.filter === 'low') rows = rows.filter((r) => r.storeSellable > 0 && r.daysOfCover !== null && r.daysOfCover < 7);
    if (query.filter === 'hold') rows = rows.filter((r) => r.onHold > 0);
    if (query.filter === 'expiring') rows = rows.filter((r) => r.nearestExpiry && r.nearestExpiry.getTime() <= soon);
    if (query.filter === 'unsynced') rows = rows.filter((r) => r.syncEnabled && r.storeStock !== Math.max(0, r.storeSellable - r.safetyStock));
    rows.sort((a, b) => a.productName.localeCompare(b.productName));
    const start = (query.page - 1) * query.pageSize;
    return {
      items: rows.slice(start, start + query.pageSize),
      total: rows.length,
      page: query.page,
      pageSize: query.pageSize,
      totalPages: Math.max(1, Math.ceil(rows.length / query.pageSize)),
      totals,
    };
  }

  /** One product: where it is, what moved, what is waiting for it, store stock and badges. */
  async product(productId: string) {
    const [product, stockMap, sku, badges, lots] = await Promise.all([
      this.prisma.product.findUnique({
        where: { id: productId },
        select: {
          id: true,
          name: true,
          slug: true,
          stock: true,
          imageUrl: true,
          pricePaise: true,
          codAllowed: true,
          brand: true,
          sku: true,
          tuin: true,
          vendor: { select: { displayName: true, selfShip: true } },
          category: { select: { name: true } },
        },
      }),
      stockByProduct(this.prisma, { productIds: [productId] }),
      this.prisma.fulfilmentSku.findUnique({ where: { productId } }),
      this.prisma.productBadge.findMany({ where: { productId } }),
      this.prisma.stockLot.findMany({
        where: { productId },
        orderBy: [{ expiryOn: { sort: 'asc', nulls: 'last' } }, { createdAt: 'asc' }],
        include: { bin: { select: { code: true, kind: true } }, warehouse: { select: { id: true, code: true, name: true } } },
      }),
    ]);
    if (!product && !lots.length) throw new NotFoundException('Product not found');
    const s = stockMap.get(productId);
    const lotIds = lots.map((l) => l.id);
    const [ledger, openPicks, flow90, delivered] = await Promise.all([
      lotIds.length
        ? this.prisma.stockMovement.findMany({
            where: { lotId: { in: lotIds } },
            orderBy: { createdAt: 'desc' },
            take: 100,
          })
        : [],
      this.prisma.pickLine.findMany({
        where: { productId, pickList: { status: { in: [PickStatus.OPEN, PickStatus.PICKING, PickStatus.PICKED, PickStatus.PACKED] } } },
        select: {
          quantity: true,
          pickedQty: true,
          pickList: { select: { id: true, pickNumber: true, status: true, sourceType: true, sourceNumber: true } },
        },
      }),
      this.flow([productId], new Date(Date.now() - 90 * DAY)),
      this.prisma.$queryRaw<Array<{ units: bigint | null }>>(Prisma.sql`
        SELECT SUM(pl.picked_qty) AS units FROM pick_lines pl
        JOIN shipments sh ON sh.pick_list_id = pl.pick_list_id
        WHERE pl.product_id = ${productId}::uuid AND sh.status = 'DELIVERED' AND sh.delivered_at >= ${new Date(Date.now() - 90 * DAY)}`),
    ]);
    const lotCode = new Map(lots.map((l) => [l.id, l.lotCode]));
    const byWarehouse = new Map<string, { id: string; code: string; name: string; onHand: number; available: number; onHold: number }>();
    for (const l of lots.filter((x) => x.quantity > 0)) {
      const w = byWarehouse.get(l.warehouseId) ?? { ...l.warehouse, onHand: 0, available: 0, onHold: 0 };
      w.onHand += l.quantity;
      if (l.status === 'AVAILABLE' && l.bin.kind !== 'QUARANTINE' && l.bin.kind !== 'RECEIVING') w.available += l.quantity;
      if (l.status !== 'AVAILABLE' || l.bin.kind === 'QUARANTINE') w.onHold += l.quantity;
      byWarehouse.set(l.warehouseId, w);
    }
    const f = flow90.get(productId) ?? { received: 0, shipped: 0, returned: 0, adjusted: 0 };
    return {
      product: product
        ? { ...product, brand: product.brand, seller: product.vendor.displayName, selfShip: product.vendor.selfShip, category: product.category.name }
        : { id: productId, name: lots[0]?.productName ?? 'Unknown product', slug: null, stock: null, imageUrl: null, pricePaise: null, codAllowed: false, brand: null, seller: null, selfShip: false, sku: null, tuin: null, category: null },
      stock: s ?? null,
      flow90: { ...f, delivered: Number(delivered[0]?.units ?? 0) },
      warehouses: [...byWarehouse.values()],
      lots: lots
        .filter((l) => l.quantity > 0)
        .map((l) => ({
          id: l.id,
          lotCode: l.lotCode,
          batch: l.batch,
          expiryOn: l.expiryOn,
          quantity: l.quantity,
          status: l.status,
          holdReason: l.holdReason,
          bin: l.bin,
          warehouse: l.warehouse,
        })),
      ledger: ledger.map((m) => ({ ...m, lotCode: m.lotId ? (lotCode.get(m.lotId) ?? null) : null })),
      openPicks: openPicks.map((p) => ({ ...p.pickList, quantity: p.quantity, pickedQty: p.pickedQty })),
      sku: sku ?? null,
      badges: BADGE_KEYS.map((key) => {
        const b = badges.find((x) => x.badge === key);
        return {
          badge: key,
          label: BADGES[key].label,
          rule: BADGES[key].rule,
          status: b?.status ?? 'NOT_APPLICABLE',
          reason: b?.reason ?? 'Not checked yet',
          validUntil: b?.validUntil ?? null,
          activatedAt: b?.activatedAt ?? null,
          expiredAt: b?.expiredAt ?? null,
          checkedAt: b?.checkedAt ?? null,
        };
      }),
    };
  }

  /** Ids of products matching a search, or null when there is nothing to search for. */
  private async matching(q: string | undefined, by: SearchField | undefined): Promise<Set<string> | null> {
    const where = productSearchWhere(q, by ?? 'all');
    if (!where) return null;
    const rows = await this.prisma.product.findMany({ where, select: { id: true }, take: 5_000 });
    return new Set(rows.map((r) => r.id));
  }

  /** Product lookup by title, ID, brand, SKU or TUIN, for search boxes across the panel. */
  async search(query: ProductSearchQuery) {
    const where = productSearchWhere(query.q, query.by ?? 'all');
    const items = await this.prisma.product.findMany({
      where: { deletedAt: null, ...(query.vendorId ? { vendorId: query.vendorId } : {}), ...(where ?? {}) },
      select: productCodeSelect,
      orderBy: [{ salesCount: 'desc' }, { name: 'asc' }],
      take: query.limit ?? 8,
    });
    return { items };
  }

  /** Sets a product's SKU; it must be unique within the seller's catalogue. */
  async saveCodes(productId: string, dto: ProductCodesDto, actor: Actor) {
    const product = await this.prisma.product.findUnique({ where: { id: productId }, select: { name: true, vendorId: true, sku: true } });
    if (!product) throw new NotFoundException('Product not found');
    const sku = dto.sku.trim() || null;
    if (sku) {
      const taken = await this.prisma.product.findFirst({
        where: { vendorId: product.vendorId, sku: { equals: sku, mode: 'insensitive' }, id: { not: productId } },
        select: { name: true },
      });
      if (taken) throw new ConflictException(`SKU ${sku} is already used for ${taken.name}`);
    }
    await this.prisma.product.update({ where: { id: productId }, data: { sku } });
    await this.audit.log(actor, {
      action: 'product.sku',
      entity: 'product',
      entityId: productId,
      summary: `${product.name}: SKU ${product.sku ?? 'none'} → ${sku ?? 'none'}`,
    });
    return this.product(productId);
  }

  async saveSku(productId: string, dto: SkuSettingsDto, actor: Actor) {
    const exists = await this.prisma.product.findUnique({ where: { id: productId }, select: { name: true } });
    if (!exists) throw new NotFoundException('Product not found');
    await this.prisma.fulfilmentSku.upsert({
      where: { productId },
      create: { productId, syncEnabled: dto.syncEnabled, safetyStock: dto.safetyStock },
      update: { syncEnabled: dto.syncEnabled, safetyStock: dto.safetyStock },
    });
    await this.audit.log(actor, {
      action: 'stock.sync_settings',
      entity: 'product',
      entityId: productId,
      summary: `${exists.name}: store sync ${dto.syncEnabled ? 'on' : 'off'}, safety stock ${dto.safetyStock}`,
    });
    await this.engine.refresh([productId]);
    return this.product(productId);
  }

  async refreshAll(actor: Actor) {
    const result = await this.engine.refresh();
    await this.audit.log(actor, {
      action: 'stock.refresh',
      entity: 'warehouse',
      entityId: actor.id,
      summary: `Store stock synced for ${result.synced} products (${result.changed} changed); ${result.badges} badge updates`,
    });
    return result;
  }

  /* Badges */

  async badges(query: BadgeQuery) {
    const where: Prisma.ProductBadgeWhereInput = {
      ...(query.badge ? { badge: query.badge } : {}),
      ...(query.status ? { status: query.status } : {}),
    };
    const [rows, counts] = await Promise.all([
      this.prisma.productBadge.findMany({ where, orderBy: [{ productId: 'asc' }, { badge: 'asc' }], take: 5_000 }),
      this.prisma.productBadge.groupBy({ by: ['badge', 'status'], _count: { _all: true } }),
    ]);
    const productIds = [...new Set(rows.map((r) => r.productId))];
    const products = await this.prisma.product.findMany({
      where: { id: { in: productIds } },
      select: { id: true, name: true, imageUrl: true, brand: true, sku: true, tuin: true, vendor: { select: { displayName: true } } },
    });
    const matching = await this.matching(query.q, query.by);
    let grouped = productIds.map((id) => {
      const p = products.find((x) => x.id === id);
      return {
        productId: id,
        productName: p?.name ?? 'Removed product',
        brand: p?.brand ?? null,
        seller: p?.vendor.displayName ?? null,
        sku: p?.sku ?? null,
        tuin: p?.tuin ?? null,
        imageUrl: p?.imageUrl ?? null,
        badges: rows
          .filter((r) => r.productId === id)
          .map((r) => ({
            badge: r.badge,
            status: r.status,
            reason: r.reason,
            validUntil: r.validUntil,
            activatedAt: r.activatedAt,
            expiredAt: r.expiredAt,
            checkedAt: r.checkedAt,
          })),
      };
    });
    if (matching) grouped = grouped.filter((g) => matching.has(g.productId));
    grouped.sort((a, b) => a.productName.localeCompare(b.productName));
    const start = (query.page - 1) * query.pageSize;
    return {
      definitions: BADGE_KEYS.map((key) => ({
        badge: key,
        ...BADGES[key],
        active: counts.find((c) => c.badge === key && c.status === 'ACTIVE')?._count._all ?? 0,
        notApplicable: counts.find((c) => c.badge === key && c.status === 'NOT_APPLICABLE')?._count._all ?? 0,
        expired: counts.find((c) => c.badge === key && c.status === 'EXPIRED')?._count._all ?? 0,
      })),
      items: grouped.slice(start, start + query.pageSize),
      total: grouped.length,
      page: query.page,
      pageSize: query.pageSize,
      totalPages: Math.max(1, Math.ceil(grouped.length / query.pageSize)),
    };
  }

  /** Active badges for the storefront. */
  async activeBadges(productIds: string[]) {
    const rows = await this.prisma.productBadge.findMany({
      where: { productId: { in: productIds.slice(0, 100) }, status: BadgeStatus.ACTIVE },
      select: { productId: true, badge: true, validUntil: true },
    });
    return rows.map((r) => ({
      ...r,
      label: BADGES[r.badge as keyof typeof BADGES]?.label ?? r.badge,
    }));
  }
}
