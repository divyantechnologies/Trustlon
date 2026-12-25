import { Prisma } from '@prisma/client';

/** The ways a product can be looked up: one field, or all of them at once. */
export const SEARCH_FIELDS = ['all', 'title', 'id', 'brand', 'sku', 'tuin'] as const;
export type SearchField = (typeof SEARCH_FIELDS)[number];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** TUIN: "TU" and 8 characters, e.g. TU7K3M9Q2X. */
export const TUIN = /^TU[0-9A-Z]{8}$/;

const NOTHING: Prisma.ProductWhereInput = { id: { in: [] } };

/**
 * Prisma filter for a product search. Title, brand and SKU match anywhere in the text, case
 * ignored; product ID matches the whole ID; TUIN matches from the start.
 */
export function productSearchWhere(
  q: string | null | undefined,
  by: SearchField = 'all',
): Prisma.ProductWhereInput | undefined {
  const term = (q ?? '').trim().slice(0, 100);
  if (!term) return undefined;
  const code = term.replace(/\s+/g, '').toUpperCase();
  const title: Prisma.ProductWhereInput = {
    OR: [
      { name: { contains: term, mode: 'insensitive' } },
      { searchText: { contains: term.toLowerCase() } },
    ],
  };
  const id: Prisma.ProductWhereInput = UUID.test(term) ? { id: term.toLowerCase() } : NOTHING;
  const brand: Prisma.ProductWhereInput = { brand: { contains: term, mode: 'insensitive' } };
  const sku: Prisma.ProductWhereInput = { sku: { contains: term, mode: 'insensitive' } };
  const tuin: Prisma.ProductWhereInput = code.startsWith('TU')
    ? { tuin: { startsWith: code } }
    : NOTHING;
  switch (by) {
    case 'title':
      return title;
    case 'id':
      return id;
    case 'brand':
      return brand;
    case 'sku':
      return sku;
    case 'tuin':
      return tuin;
    default: {
      // A whole ID or TUIN is unambiguous: look only for that product.
      if (UUID.test(term)) return id;
      if (TUIN.test(code)) return tuin;
      return { OR: [title, brand, sku, ...(code.startsWith('TU') ? [tuin] : [])] };
    }
  }
}

/** Fields every product search result shows. */
export const productCodeSelect = {
  id: true,
  name: true,
  brand: true,
  sku: true,
  tuin: true,
  imageUrl: true,
  stock: true,
  status: true,
  pricePaise: true,
  vendor: { select: { id: true, displayName: true, selfShip: true } },
} satisfies Prisma.ProductSelect;
