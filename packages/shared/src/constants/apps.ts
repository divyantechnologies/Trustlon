/**
 * The Trustlon apps and who can open each one. Every app links to the others the signed-in
 * person can use, so they can move from the store to their panel in one click.
 *
 * Addresses come from NEXT_PUBLIC_*_URL in each app (set them on Vercel); local ports otherwise.
 */

// The real `process` is the global one; this only keeps the shared package free of Node types.
// Next.js replaces each `process.env.NEXT_PUBLIC_…` below with its value at build time.
declare const process: { env: Record<string, string | undefined> };

export type TrustlonAppKey = 'storefront' | 'admin' | 'seller' | 'support' | 'logistics';

export interface TrustlonApp {
  key: TrustlonAppKey;
  name: string;
  description: string;
  url: string;
  /** Path to open when coming from another app (e.g. the seller panel's self-ship orders). */
  entry: string;
}

const clean = (value: string | undefined, fallback: string) => (value?.trim() || fallback).replace(/\/+$/, '');

/** Each app's address. */
export function trustlonAppUrls(): Record<TrustlonAppKey, string> {
  return {
    storefront: clean(process.env.NEXT_PUBLIC_STOREFRONT_URL, 'http://localhost:3000'),
    admin: clean(process.env.NEXT_PUBLIC_ADMIN_URL, 'http://localhost:3001'),
    support: clean(process.env.NEXT_PUBLIC_SUPPORT_URL, 'http://localhost:3003'),
    logistics: clean(process.env.NEXT_PUBLIC_LOGISTICS_URL, 'http://localhost:3005'),
    seller: clean(process.env.NEXT_PUBLIC_SELLER_URL, 'http://localhost:3006'),
  };
}

const STAFF = ['SUPER_ADMIN', 'MARKETING', 'FINANCE', 'SUPPORT', 'LOGISTICS', 'CA'];

/** Which apps each account role can open (each app still checks its own permissions). */
const ACCESS: Record<TrustlonAppKey, string[] | 'everyone'> = {
  storefront: 'everyone',
  admin: STAFF,
  support: ['SUPER_ADMIN', 'SUPPORT', 'FINANCE'],
  logistics: ['SUPER_ADMIN', 'LOGISTICS'],
  seller: ['SUPER_ADMIN', 'VENDOR_OWNER', 'VENDOR_STAFF', 'BRAND_TEAM'],
};

const DETAILS: Record<TrustlonAppKey, { name: string; description: string; entry: string }> = {
  storefront: { name: 'Trustlon store', description: 'Shop, orders and your account', entry: '/' },
  admin: { name: 'Super admin', description: 'Catalog, orders, sellers, finance and settings', entry: '/' },
  support: { name: 'Support and finance', description: 'Tickets, refunds, payouts and COD', entry: '/' },
  logistics: { name: 'Warehouse and logistics', description: 'Stock, shipping, self-ship and COD', entry: '/' },
  seller: { name: 'Seller panel', description: 'Your store, self-ship orders and stock', entry: '/dashboard/self-ship/orders' },
};

const ORDER: TrustlonAppKey[] = ['storefront', 'admin', 'seller', 'support', 'logistics'];

/** The apps this role can open, in a fixed order. */
export function trustlonAppsFor(role: string | null | undefined): TrustlonApp[] {
  const urls = trustlonAppUrls();
  return ORDER.filter((key) => {
    const access = ACCESS[key];
    return access === 'everyone' || (role ? access.includes(role) : false);
  }).map((key) => ({ key, ...DETAILS[key], url: urls[key] }));
}

/** Link to open an app at its starting page. */
export const trustlonAppLink = (app: TrustlonApp) => `${app.url}${app.entry === '/' ? '' : app.entry}`;
