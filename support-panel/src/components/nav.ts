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
 * The Support and Finance Ops sidebar (panel design page 7; SRS support-panel folders). A page
 * that is planned but not built yet sets `soon` and opens a "Coming soon" page.
 */
export const NAV: Array<{ group: string; icon: IconName; items: NavItem[] }> = [
  {
    group: '',
    icon: 'home',
    items: [{ label: 'Overview', href: '/', permission: 'customers:view' }],
  },
  {
    group: 'Support',
    icon: 'chat',
    items: [
      { label: 'Live orders', href: '/live-orders', permission: 'orders:view' },
      { label: 'Tickets and disputes', href: '/disputes-tickets', permission: 'customers:view' },
      { label: 'Returns and refunds', href: '/returns-refunds', permission: 'orders:view' },
      {
        label: 'Order reassignment',
        href: '/order-reassignment',
        permission: 'orders:view',
      },
      {
        label: 'Review moderation',
        href: '/review-moderation',
        permission: 'trust:view',
      },
      {
        label: 'Counterfeit intake',
        href: '/counterfeit-intake',
        permission: 'trust:view',
      },
      {
        label: 'Support tools',
        href: '/support-tools',
        permission: 'customers:view',
      },
    ],
  },
  {
    group: 'Finance',
    icon: 'wallet',
    items: [
      {
        label: 'Payment reconciliation',
        href: '/payment-reconciliation',
        permission: 'finance:view',
      },
      {
        label: 'COD remittance',
        href: '/cod-remittance',
        permission: 'finance:view',
      },
      {
        label: 'Settlements and payouts',
        href: '/settlements-payouts',
        permission: 'finance:view',
      },
      {
        label: 'Journals and chargebacks',
        href: '/journals-chargebacks',
        permission: 'finance:view',
      },
      {
        label: 'Automation',
        href: '/automation',
        permission: 'finance:view',
      },
    ],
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
