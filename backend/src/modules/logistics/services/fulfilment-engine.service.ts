import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { OnEvent } from '@nestjs/event-emitter';
import { AuthenticityStatus, BadgeStatus } from '@prisma/client';
import { PrismaService } from '../../../infrastructure/database/prisma.service';
import { ProductStock, STOCK_CHANGED, StockChangedEvent, stockByProduct } from '../helpers/stock-math';

const DAY = 86_400_000;
/** Shelf life a product needs for the "Fresh stock" badge. */
const FRESH_DAYS = 90;
const REFRESH_MS = 10 * 60_000;

export const BADGES = {
  FULFILLED_BY_TRUSTLON: {
    label: 'Fulfilled by Trustlon',
    rule: 'At least one unit ready to sell in a Trustlon warehouse.',
  },
  FAST_DELIVERY: {
    label: 'Same-day delivery',
    rule: 'Ready to sell in a warehouse that has active Trustlon riders.',
  },
  COD_AVAILABLE: {
    label: 'Cash on delivery',
    rule: 'In stock, cash on delivery allowed for the product and its category, price within the COD limit.',
  },
  FRESH_STOCK: {
    label: 'Fresh stock',
    rule: `Every unit ready to sell has at least ${FRESH_DAYS} days before expiry. Ends ${FRESH_DAYS} days before the soonest expiry.`,
  },
  VERIFIED_AUTHENTIC: {
    label: 'Verified authentic',
    rule: 'Units carry a brand-signed code, or Trust and Safety verified the listing. Ends if the listing is flagged.',
  },
} as const;
export type BadgeKey = keyof typeof BADGES;
export const BADGE_KEYS = Object.keys(BADGES) as BadgeKey[];

interface Verdict {
  applicable: boolean;
  reason: string;
  validUntil?: Date | null;
}

/**
 * Keeps the store in step with the warehouses (SRS Module 5): sets each product's store stock from
 * what is really sellable, and works out its fulfilment badges, which expire when their rule stops
 * holding. Runs after every stock change, every ten minutes, and on demand.
 */
@Injectable()
export class FulfilmentEngineService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(FulfilmentEngineService.name);
  private timer: NodeJS.Timeout | null = null;
  private first: NodeJS.Timeout | null = null;
  private pending = new Set<string>();
  private debounce: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  onModuleInit() {
    const off =
      String(this.config.get('LOGISTICS_JOBS') ?? '').toLowerCase() === 'off' || process.env.NODE_ENV === 'test';
    if (off) return;
    this.first = setTimeout(() => void this.refresh().catch((e) => this.logger.warn(String(e))), 15_000);
    this.timer = setInterval(() => void this.refresh().catch((e) => this.logger.warn(String(e))), REFRESH_MS);
    this.first.unref?.();
    this.timer.unref?.();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
    if (this.first) clearTimeout(this.first);
    if (this.debounce) clearTimeout(this.debounce);
  }

  /** Stock changed somewhere: refresh those products a moment later, in one batch. */
  @OnEvent(STOCK_CHANGED, { async: true })
  onStockChanged(event: StockChangedEvent) {
    for (const id of event.productIds) if (id) this.pending.add(id);
    if (this.debounce) clearTimeout(this.debounce);
    this.debounce = setTimeout(() => {
      const ids = [...this.pending];
      this.pending.clear();
      void this.refresh(ids).catch((e) => this.logger.warn(`Refresh failed: ${e}`));
    }, 1_500);
    this.debounce.unref?.();
  }

  /** Store stock and badges for some products, or for all of them. */
  async refresh(productIds?: string[]) {
    if (this.running && !productIds) return { synced: 0, changed: 0, badges: 0 };
    this.running = true;
    try {
      await this.ensureSkus(productIds);
      const sync = await this.syncStock(productIds);
      const badges = await this.recomputeBadges(productIds);
      return { ...sync, badges };
    } finally {
      this.running = false;
    }
  }

  /** Every product that has been in a warehouse gets a fulfilment record. */
  private async ensureSkus(productIds?: string[]) {
    const rows = await this.prisma.stockLot.findMany({
      where: { productId: productIds ? { in: productIds } : { not: null } },
      distinct: ['productId'],
      select: { productId: true },
    });
    const ids = rows.map((r) => r.productId!).filter(Boolean);
    if (!ids.length) return;
    const real = await this.prisma.product.findMany({ where: { id: { in: ids } }, select: { id: true } });
    await this.prisma.fulfilmentSku.createMany({
      data: real.map((p) => ({ productId: p.id })),
      skipDuplicates: true,
    });
  }

  /** Store stock = sellable units − safety stock, for products that follow the warehouse. */
  async syncStock(productIds?: string[]) {
    const skus = await this.prisma.fulfilmentSku.findMany({
      where: { syncEnabled: true, ...(productIds ? { productId: { in: productIds } } : {}) },
    });
    if (!skus.length) return { synced: 0, changed: 0 };
    const stock = await stockByProduct(this.prisma, { productIds: skus.map((s) => s.productId) });
    const products = await this.prisma.product.findMany({
      where: { id: { in: skus.map((s) => s.productId) } },
      select: { id: true, stock: true },
    });
    const now = new Date();
    let changed = 0;
    for (const sku of skus) {
      const product = products.find((p) => p.id === sku.productId);
      if (!product) continue;
      const target = Math.max(0, (stock.get(sku.productId)?.sellable ?? 0) - sku.safetyStock);
      if (product.stock !== target) {
        await this.prisma.product.update({ where: { id: product.id }, data: { stock: target } });
        changed++;
      }
      await this.prisma.fulfilmentSku.update({
        where: { productId: sku.productId },
        data: { lastSyncedStock: target, lastSyncedAt: now },
      });
    }
    return { synced: skus.length, changed };
  }

  /** Products whose badges are tracked: anything stocked, plus the catalogue of brands with a warehouse. */
  private async badgeProducts(productIds?: string[]) {
    if (productIds) return productIds;
    const [skus, warehouses] = await Promise.all([
      this.prisma.fulfilmentSku.findMany({ select: { productId: true } }),
      this.prisma.warehouse.findMany({ where: { active: true }, select: { organizationId: true } }),
    ]);
    const orgIds = warehouses.map((w) => w.organizationId).filter((x): x is string => Boolean(x));
    const vendors = (
      await this.prisma.organization.findMany({
        where: { id: { in: orgIds }, vendorId: { not: null } },
        select: { vendorId: true },
      })
    ).map((o) => o.vendorId!);
    const catalogue = vendors.length
      ? await this.prisma.product.findMany({
          where: { vendorId: { in: vendors }, deletedAt: null },
          select: { id: true },
          take: 2_000,
        })
      : [];
    return [...new Set([...skus.map((s) => s.productId), ...catalogue.map((p) => p.id)])];
  }

  async recomputeBadges(productIds?: string[]) {
    const ids = await this.badgeProducts(productIds);
    if (!ids.length) return 0;
    const [products, stock, existing, riderWarehouses, serials, warehouses] = await Promise.all([
      this.prisma.product.findMany({
        where: { id: { in: ids } },
        select: {
          id: true,
          pricePaise: true,
          codAllowed: true,
          authenticity: true,
          deletedAt: true,
          category: { select: { codAllowed: true } },
        },
      }),
      stockByProduct(this.prisma, { productIds: ids }),
      this.prisma.productBadge.findMany({ where: { productId: { in: ids } } }),
      this.prisma.rider.findMany({
        where: { active: true, warehouseId: { not: null } },
        distinct: ['warehouseId'],
        select: { warehouseId: true },
      }),
      this.prisma.serializedUnit.groupBy({
        by: ['productId'],
        where: { productId: { in: ids } },
        _count: { _all: true },
      }),
      this.prisma.warehouse.findMany({ select: { id: true, city: true, code: true } }),
    ]);
    const codLimit = Number(this.config.get('COD_LIMIT_PAISE') ?? 500_000);
    const fleet = new Set(riderWarehouses.map((r) => r.warehouseId!));
    const now = new Date();
    let written = 0;

    for (const p of products) {
      const s: ProductStock | undefined = stock.get(p.id);
      const sellable = s?.sellable ?? 0;
      const where = Object.entries(s?.byWarehouse ?? {}).filter(([, n]) => n > 0).map(([w]) => w);
      const verdicts: Record<BadgeKey, Verdict> = {
        FULFILLED_BY_TRUSTLON:
          sellable > 0
            ? { applicable: true, reason: `${sellable} ready to sell in ${where.length} warehouse${where.length === 1 ? '' : 's'}` }
            : { applicable: false, reason: s?.onHand ? 'In a warehouse, but none ready to sell' : 'Not stocked in a Trustlon warehouse' },
        FAST_DELIVERY: (() => {
          const local = where.filter((w) => fleet.has(w));
          if (sellable > 0 && local.length) {
            const cities = local.map((w) => warehouses.find((x) => x.id === w)?.city ?? warehouses.find((x) => x.id === w)?.code).filter(Boolean);
            return { applicable: true, reason: `Riders deliver the same day in ${[...new Set(cities)].join(', ')}` };
          }
          return { applicable: false, reason: sellable > 0 ? 'No Trustlon riders where it is stocked' : 'Not in stock' };
        })(),
        COD_AVAILABLE:
          p.deletedAt
            ? { applicable: false, reason: 'Product removed' }
            : !p.codAllowed || !p.category.codAllowed
              ? { applicable: false, reason: 'Cash on delivery is off for this product or category' }
              : p.pricePaise > codLimit
                ? { applicable: false, reason: `Price is above the ₹${(codLimit / 100).toLocaleString('en-IN')} COD limit` }
                : sellable > 0
                  ? { applicable: true, reason: 'Customers can pay cash at the door' }
                  : { applicable: false, reason: 'Not in stock' },
        FRESH_STOCK: (() => {
          if (!s || s.available === 0) return { applicable: false, reason: 'Not in stock' };
          if (!s.nearestExpiry) return { applicable: false, reason: 'No expiry date on this product' };
          const days = Math.floor((s.nearestExpiry.getTime() - now.getTime()) / DAY);
          return days >= FRESH_DAYS
            ? {
                applicable: true,
                reason: `Shortest shelf life ${days} days`,
                validUntil: new Date(s.nearestExpiry.getTime() - FRESH_DAYS * DAY),
              }
            : { applicable: false, reason: `Shortest shelf life is only ${Math.max(days, 0)} days` };
        })(),
        VERIFIED_AUTHENTIC: (() => {
          if (p.authenticity === AuthenticityStatus.FLAGGED || p.authenticity === AuthenticityStatus.FAILED)
            return { applicable: false, reason: 'The listing was flagged by Trust and Safety' };
          const codes = serials.find((x) => x.productId === p.id)?._count._all ?? 0;
          if (codes) return { applicable: true, reason: `${codes} units carry a brand-signed code` };
          if (p.authenticity === AuthenticityStatus.VERIFIED)
            return { applicable: true, reason: 'Verified by Trust and Safety' };
          return { applicable: false, reason: 'No brand-signed codes or verification yet' };
        })(),
      };

      for (const key of BADGE_KEYS) {
        const v = verdicts[key];
        const prev = existing.find((b) => b.productId === p.id && b.badge === key);
        // An active badge whose end date has passed has expired.
        const timedOut = v.applicable && v.validUntil && v.validUntil < now;
        const ok = v.applicable && !timedOut;
        const status: BadgeStatus = ok
          ? BadgeStatus.ACTIVE
          : prev?.status === BadgeStatus.ACTIVE || prev?.status === BadgeStatus.EXPIRED
            ? BadgeStatus.EXPIRED
            : BadgeStatus.NOT_APPLICABLE;
        const data = {
          status,
          reason: (timedOut ? 'Shelf life fell below the fresh-stock limit' : v.reason).slice(0, 200),
          validUntil: ok ? (v.validUntil ?? null) : (prev?.validUntil ?? null),
          activatedAt: ok ? (prev?.status === BadgeStatus.ACTIVE ? prev.activatedAt : now) : (prev?.activatedAt ?? null),
          expiredAt:
            status === BadgeStatus.EXPIRED ? (prev?.status === BadgeStatus.EXPIRED ? prev.expiredAt : now) : null,
          checkedAt: now,
        };
        const same =
          prev &&
          prev.status === data.status &&
          prev.reason === data.reason &&
          (prev.validUntil?.getTime() ?? null) === (data.validUntil?.getTime() ?? null);
        if (same) continue;
        await this.prisma.productBadge.upsert({
          where: { productId_badge: { productId: p.id, badge: key } },
          create: { productId: p.id, badge: key, ...data },
          update: data,
        });
        written++;
      }
    }
    return written;
  }
}
