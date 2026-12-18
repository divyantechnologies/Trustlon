import type { Permission } from '@/features/auth/api';
import type { IconName } from './NavIcon';

/** What a page that isn't built yet will do; shown on its "Coming soon" page. */
export interface Planned {
  purpose: string;
  features: string[];
}

export interface NavItem {
  label: string;
  href: string;
  permission: Permission;
  /** Set for pages that are planned but not built yet. */
  soon?: Planned;
}

/**
 * The Platform Super Admin sidebar, in the order of the panel design (brand-to-retail panels and
 * RBAC, page 3). Pages that exist link to their screens; the rest open a "Coming soon" page
 * that says what they will do. The last group holds brand tools that move to the Brand Admin
 * panel once it is built.
 */
export const NAV: Array<{ group: string; icon: IconName; items: NavItem[] }> = [
  {
    group: '',
    icon: 'home',
    items: [{ label: 'Overview', href: '/', permission: 'dashboard:view' }],
  },
  {
    group: 'Organizations',
    icon: 'building',
    items: [
      {
        label: 'Brand applications',
        href: '/organizations/applications',
        permission: 'vendors:view',
      },
      { label: 'All brands', href: '/organizations/brands', permission: 'vendors:view' },
      { label: 'All partners', href: '/organizations/partners', permission: 'vendors:view' },
      { label: 'KYC review queue', href: '/organizations/kyc', permission: 'vendors:view' },
      {
        label: 'Re-verification due',
        href: '/organizations/reverification',
        permission: 'vendors:view',
      },
      {
        label: 'Suspensions and blocklist',
        href: '/organizations/suspended',
        permission: 'vendors:view',
      },
    ],
  },
  {
    group: 'Catalog governance',
    icon: 'tag',
    items: [
      { label: 'Global categories', href: '/catalog/categories', permission: 'catalog:view' },
      { label: 'Attributes', href: '/catalog/attributes', permission: 'catalog:view' },
      { label: 'HSN and GST rate master', href: '/catalog/hsn', permission: 'catalog:view' },
      {
        label: 'Category compliance rules',
        href: '/catalog/compliance',
        permission: 'catalog:view',
      },
      { label: 'Listing moderation', href: '/catalog/products', permission: 'products:view' },
    ],
  },
  {
    group: 'Commerce monitor',
    icon: 'bag',
    items: [
      { label: 'All B2C orders', href: '/orders', permission: 'orders:view' },
      {
        label: 'All B2B purchase orders',
        href: '/commerce/purchase-orders',
        permission: 'orders:view',
      },
      {
        label: 'Returns and cancellations',
        href: '/orders/returns',
        permission: 'orders:view',
      },
      {
        label: 'SLA breaches',
        href: '/commerce/sla',
        permission: 'orders:view',
      },
    ],
  },
  {
    group: 'Trust and authenticity',
    icon: 'shield',
    items: [
      { label: 'Counterfeit reports', href: '/trust/reports', permission: 'trust:view' },
      {
        label: 'Scan map',
        href: '/trust/scan-map',
        permission: 'trust:view',
      },
      {
        label: 'Suspect-scan alerts',
        href: '/trust/suspect-scans',
        permission: 'trust:view',
      },
      {
        label: 'Recalls oversight',
        href: '/trust/recalls',
        permission: 'trust:view',
      },
      {
        label: 'Label and NFC vendors',
        href: '/trust/label-vendors',
        permission: 'trust:view',
      },
      {
        label: 'Brand signing keys',
        href: '/trust/signing-keys',
        permission: 'trust:view',
      },
    ],
  },
  {
    group: 'Logistics network',
    icon: 'truck',
    items: [
      {
        label: 'Carriers, rate cards and PIN codes',
        href: '/settings/shipping',
        permission: 'settings:view',
      },
    ],
  },
  {
    group: 'Finance',
    icon: 'wallet',
    items: [
      { label: 'Platform ledger', href: '/finance/ledger', permission: 'finance:view' },
      {
        label: 'Commission and fee rules',
        href: '/settings/business-rules',
        permission: 'settings:view',
      },
      { label: 'COD reconciliation', href: '/finance/cod', permission: 'finance:view' },
      {
        label: 'Gateway reconciliation',
        href: '/finance/gateway',
        permission: 'finance:view',
      },
      {
        label: 'Platform invoices to brands',
        href: '/finance/brand-invoices',
        permission: 'finance:view',
      },
    ],
  },
  {
    group: 'Tax and compliance',
    icon: 'scale',
    items: [
      { label: 'GST and TCS reports', href: '/finance/gst', permission: 'finance:view' },
      { label: 'Tax settings', href: '/settings/tax', permission: 'settings:view' },
      {
        label: 'Grievance officer desk',
        href: '/compliance/grievances',
        permission: 'compliance:view',
      },
      {
        label: 'DPDP requests',
        href: '/compliance/dpdp',
        permission: 'compliance:view',
      },
    ],
  },
  {
    group: 'Support and disputes',
    icon: 'chat',
    items: [
      { label: 'Customers', href: '/customers', permission: 'customers:view' },
      { label: 'Review moderation', href: '/trust/reviews', permission: 'trust:view' },
      {
        label: 'All tickets',
        href: '/support/tickets',
        permission: 'customers:view',
      },
    ],
  },
  {
    group: 'Growth and marketing',
    icon: 'megaphone',
    items: [
      { label: 'Platform campaigns', href: '/marketing/banners', permission: 'marketing:view' },
      {
        label: 'Push, SMS and WhatsApp templates',
        href: '/settings/notifications',
        permission: 'settings:view',
      },
      { label: 'Referral programme', href: '/settings/rewards', permission: 'settings:view' },
      {
        label: 'Featured brands',
        href: '/growth/featured-brands',
        permission: 'marketing:view',
      },
    ],
  },
  {
    group: 'Plans and billing',
    icon: 'card',
    items: [
      {
        label: 'Plans and subscriptions',
        href: '/billing/plans',
        permission: 'billing:view',
      },
    ],
  },
  {
    group: 'Analytics',
    icon: 'chart',
    items: [
      {
        label: 'Reports',
        href: '/analytics',
        permission: 'dashboard:view',
      },
    ],
  },
  {
    group: 'Settings',
    icon: 'cog',
    items: [
      { label: 'Staff', href: '/staff', permission: 'staff:view' },
      { label: 'Permission matrix', href: '/staff/roles', permission: 'staff:view' },
      { label: 'Feature flags', href: '/settings/features', permission: 'settings:view' },
      {
        label: 'Integrations and API keys',
        href: '/settings/integrations',
        permission: 'settings:view',
      },
      { label: 'MFA and IP allowlist', href: '/settings/security', permission: 'settings:view' },
      { label: 'Platform settings', href: '/settings', permission: 'settings:view' },
      { label: 'Audit log', href: '/audit-log', permission: 'audit:view' },
      {
        label: 'Approvals and policies',
        href: '/access/approvals',
        permission: 'dashboard:view',
      },
    ],
  },
  {
    group: 'Brand tools (move to Brand Admin)',
    icon: 'wrench',
    items: [
      { label: 'Seller ranking weights', href: '/routing/ranking', permission: 'settings:view' },
      { label: 'Acceptance SLA and fallback', href: '/routing/sla', permission: 'settings:view' },
      { label: 'Delivery radius and fees', href: '/routing/delivery', permission: 'settings:view' },
      { label: 'Coupons', href: '/marketing/coupons', permission: 'marketing:view' },
      { label: 'Bulk price and stock', href: '/catalog/bulk', permission: 'products:view' },
      { label: 'Policy pages', href: '/marketing/pages', permission: 'marketing:view' },
    ],
  },
];

/** A planned page by its address, for the "Coming soon" route. */
export function findPlanned(href: string): (NavItem & { soon: Planned }) | undefined {
  for (const section of NAV)
    for (const item of section.items)
      if (item.href === href && item.soon) return item as NavItem & { soon: Planned };
  return undefined;
}
