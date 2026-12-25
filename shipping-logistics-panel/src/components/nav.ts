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
 * The Warehouse and Logistics sidebar (SRS v2.0 Module 5). A page that is planned but not built
 * yet sets `soon` and opens a "Coming soon" page.
 */
export const NAV: Array<{ group: string; icon: IconName; items: NavItem[] }> = [
  {
    group: '',
    icon: 'home',
    items: [{ label: 'Overview', href: '/', permission: 'logistics:view' }],
  },
  {
    group: 'Warehouse',
    icon: 'building',
    items: [
      { label: 'Inbound', href: '/inbound', permission: 'logistics:view' },
      { label: 'Inventory', href: '/inventory', permission: 'logistics:view' },
      { label: 'Outbound', href: '/outbound', permission: 'logistics:view' },
      { label: 'Warehouses and bins', href: '/setup', permission: 'logistics:view' },
    ],
  },
  {
    group: 'Fulfilment',
    icon: 'tag',
    items: [
      { label: 'Fulfilled by Trustlon', href: '/fulfilment', permission: 'logistics:view' },
      { label: 'Badges', href: '/badges', permission: 'logistics:view' },
    ],
  },
  {
    group: 'Self-ship',
    icon: 'box',
    items: [
      { label: 'Self-ship orders', href: '/self-ship', permission: 'shipments:view' },
      { label: 'Seller performance', href: '/self-ship/sellers', permission: 'shipments:view' },
      { label: 'How self-ship works', href: '/self-ship/guide', permission: 'shipments:view' },
    ],
  },
  {
    group: 'Shipping',
    icon: 'truck',
    items: [
      { label: 'Shipments', href: '/shipments', permission: 'shipments:view' },
      { label: 'Hyperlocal dispatch', href: '/dispatch', permission: 'shipments:view' },
      { label: 'COD and payments', href: '/cod', permission: 'shipments:view' },
      { label: 'Courier partners', href: '/couriers', permission: 'couriers:view' },
      { label: 'Returns', href: '/returns', permission: 'logistics:view' },
    ],
  },
  {
    group: 'Rider',
    icon: 'bag',
    items: [{ label: 'My trips', href: '/rider', permission: 'trips:view' }],
  },
];

/** A planned page by its address, for the "Coming soon" route. */
export function findPlanned(href: string): (NavItem & { soon: Planned }) | undefined {
  for (const section of NAV)
    for (const item of section.items) {
      if (item.href === href && item.soon) return item as NavItem & { soon: Planned };
    }
  return undefined;
}
