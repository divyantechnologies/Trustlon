import { BinKind, FulfilledBy, InboundStatus, PickStatus, StockLotStatus, SubOrderStatus } from '@prisma/client';
import { Db } from './stock';

/** Raised after anything changes warehouse stock; the fulfilment engine re-syncs those products. */
export const STOCK_CHANGED = 'logistics.stock.changed';

export interface StockChangedEvent {
  productIds: string[];
}

export interface ProductStock {
  productId: string;
  productName: string;
  /** Every unit in the building, any status. */
  onHand: number;
  /** Units in storage or pick bins that can be picked. */
  available: number;
  /** Received but still on the receiving dock. */
  atDock: number;
  /** Quality, quarantine or recall hold. */
  onHold: number;
  /** Set aside on open pick lists. */
  reserved: number;
  /** Ordered (store or other channels) but not on a pick list yet. */
  demand: number;
  /** What can still be sold: available − reserved − demand. */
  sellable: number;
  /** Expected on open inbound receipts. */
  inbound: number;
  /** Soonest expiry among available units. */
  nearestExpiry: Date | null;
  lots: number;
  /** Available units per warehouse id. */
  byWarehouse: Record<string, number>;
}

const OPEN_PICKS: PickStatus[] = [PickStatus.OPEN, PickStatus.PICKING];

/**
 * Stock per product across warehouses (or one warehouse). The same numbers drive the Inventory
 * page, store stock sync, fulfilment badges and allocation of channel orders.
 */
export async function stockByProduct(
  db: Db,
  opts: { productIds?: string[]; warehouseId?: string } = {},
): Promise<Map<string, ProductStock>> {
  const productFilter = opts.productIds ? { in: opts.productIds } : { not: null };
  const scope = opts.warehouseId ? { warehouseId: opts.warehouseId } : { warehouse: { active: true } };
  const [lots, picks, inboundLines] = await Promise.all([
    db.stockLot.findMany({
      where: { ...scope, productId: productFilter, quantity: { gt: 0 } },
      select: {
        productId: true,
        productName: true,
        quantity: true,
        status: true,
        expiryOn: true,
        warehouseId: true,
        bin: { select: { kind: true } },
      },
    }),
    db.pickLine.findMany({
      where: {
        productId: productFilter,
        pickList: { status: { in: OPEN_PICKS }, ...(opts.warehouseId ? { warehouseId: opts.warehouseId } : {}) },
      },
      select: { productId: true, productName: true, quantity: true, lotId: true },
    }),
    db.inboundLine.findMany({
      where: {
        productId: productFilter,
        receipt: {
          status: { in: [InboundStatus.EXPECTED, InboundStatus.RECEIVING] },
          ...(opts.warehouseId ? { warehouseId: opts.warehouseId } : {}),
        },
      },
      select: { productId: true, productName: true, expectedQty: true, receivedQty: true, qcStatus: true },
    }),
  ]);

  const out = new Map<string, ProductStock>();
  const row = (productId: string, name: string) => {
    let r = out.get(productId);
    if (!r) {
      r = {
        productId,
        productName: name,
        onHand: 0,
        available: 0,
        atDock: 0,
        onHold: 0,
        reserved: 0,
        demand: 0,
        sellable: 0,
        inbound: 0,
        nearestExpiry: null,
        lots: 0,
        byWarehouse: {},
      };
      out.set(productId, r);
    }
    return r;
  };

  for (const l of lots) {
    const r = row(l.productId!, l.productName);
    r.onHand += l.quantity;
    r.lots++;
    if (l.status !== StockLotStatus.AVAILABLE || l.bin.kind === BinKind.QUARANTINE) r.onHold += l.quantity;
    else if (l.bin.kind === BinKind.RECEIVING) r.atDock += l.quantity;
    else {
      r.available += l.quantity;
      r.byWarehouse[l.warehouseId] = (r.byWarehouse[l.warehouseId] ?? 0) + l.quantity;
      if (l.expiryOn && (!r.nearestExpiry || l.expiryOn < r.nearestExpiry)) r.nearestExpiry = l.expiryOn;
    }
  }
  for (const p of picks) {
    const r = row(p.productId!, p.productName);
    // Lines with a lot hold stock; lines without one are a shortfall still to be met.
    if (p.lotId) r.reserved += p.quantity;
    else r.demand += p.quantity;
  }
  for (const i of inboundLines) {
    if (i.qcStatus !== 'PENDING') continue;
    row(i.productId!, i.productName).inbound += Math.max(0, i.expectedQty - i.receivedQty);
  }

  // Orders not on a pick list yet: store orders (placed or confirmed) and channel orders.
  if (!opts.warehouseId) {
    const ids = opts.productIds ?? [...out.keys()];
    if (ids.length) {
      const [storeItems, channelLines] = await Promise.all([
        db.orderItem.findMany({
          where: {
            productId: { in: ids },
            subOrder: { status: { in: [SubOrderStatus.PLACED, SubOrderStatus.CONFIRMED] }, fulfilledBy: FulfilledBy.TRUSTLON },
          },
          select: { productId: true, productName: true, quantity: true, subOrderId: true },
        }),
        db.fulfilmentLine.findMany({
          where: { productId: { in: ids }, order: { status: { in: ['PROCESSING', 'ON_HOLD'] } } },
          select: { productId: true, productName: true, quantity: true, orderId: true },
        }),
      ]);
      const sources = [...new Set([...storeItems.map((i) => i.subOrderId), ...channelLines.map((l) => l.orderId)])];
      const listed = sources.length
        ? await db.pickList.findMany({
            where: { sourceId: { in: sources }, status: { not: PickStatus.CANCELLED } },
            select: { sourceId: true },
          })
        : [];
      const onList = new Set(listed.map((p) => p.sourceId));
      for (const i of storeItems)
        if (!onList.has(i.subOrderId)) row(i.productId!, i.productName).demand += i.quantity;
      for (const l of channelLines)
        if (!onList.has(l.orderId)) row(l.productId, l.productName).demand += l.quantity;
    }
  }

  for (const r of out.values()) r.sellable = Math.max(0, r.available - r.reserved - r.demand);
  return out;
}
