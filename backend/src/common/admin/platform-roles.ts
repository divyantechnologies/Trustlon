import { ADMIN_MODULES, AdminAction, AdminModule, MODULE_ACTIONS, Permission } from './permissions';

type Level = 'F' | 'A' | 'E' | 'V';

/** F full, A approve, E edit, V view (panel design page 3), turned into "module:action" lists. */
const LEVEL_ACTIONS: Record<Level, AdminAction[]> = {
  F: ['view', 'create', 'edit', 'delete', 'approve', 'export'],
  A: ['view', 'approve'],
  E: ['view', 'create', 'edit'],
  V: ['view'],
};

export function grant(levels: Partial<Record<AdminModule, Level>>): Permission[] {
  const out = new Set<Permission>(['dashboard:view']);
  for (const [module, level] of Object.entries(levels) as Array<[AdminModule, Level]>) {
    for (const action of LEVEL_ACTIONS[level])
      if (MODULE_ACTIONS[module].includes(action)) out.add(`${module}:${action}`);
  }
  return [...out];
}

export interface SystemRole {
  key: string;
  name: string;
  description: string;
  permissions: Permission[];
}

/** Platform Super Admin roles (panel design pages 3 and 10). Assigned by the Platform owner. */
export const PLATFORM_ROLES: SystemRole[] = [
  {
    key: 'platform_owner',
    name: 'Platform owner',
    description: 'Top of the hierarchy. Creates staff roles and approves new brands.',
    permissions: grant({
      vendors: 'F',
      catalog: 'F',
      products: 'F',
      orders: 'F',
      trust: 'F',
      compliance: 'F',
      customers: 'F',
      marketing: 'F',
      settings: 'F',
      staff: 'F',
      billing: 'F',
      finance: 'A',
      audit: 'V',
    }),
  },
  {
    key: 'onboarding_kyc_ops',
    name: 'Onboarding and KYC ops',
    description: 'Reviews brand applications and KYC.',
    permissions: grant({
      vendors: 'A',
      catalog: 'V',
      products: 'V',
      orders: 'V',
      trust: 'V',
      finance: 'V',
      customers: 'V',
    }),
  },
  {
    key: 'trust_safety',
    name: 'Trust and safety',
    description: 'Owns authenticity and counterfeit work; can suspend organizations.',
    permissions: [
      ...grant({
        trust: 'F',
        catalog: 'V',
        products: 'V',
        orders: 'V',
        customers: 'V',
        audit: 'V',
      }),
      'vendors:view',
      'vendors:edit',
    ],
  },
  {
    key: 'finance_controller',
    name: 'Finance controller',
    description: 'Approves payout runs and write-offs.',
    permissions: grant({ finance: 'A', vendors: 'V', orders: 'V', compliance: 'V', audit: 'V' }),
  },
  {
    key: 'finance_executive',
    name: 'Finance executive',
    description: 'Works on reconciliation and prepares payout runs.',
    permissions: [...grant({ finance: 'E', orders: 'V', compliance: 'V' }), 'finance:export'],
  },
  {
    key: 'tax_compliance_officer',
    name: 'Tax and compliance officer',
    description: 'Owns tax registers and filings; the named grievance officer.',
    permissions: grant({
      compliance: 'F',
      customers: 'E',
      vendors: 'V',
      catalog: 'V',
      products: 'V',
      orders: 'V',
      trust: 'V',
      finance: 'V',
      audit: 'V',
    }),
  },
  {
    key: 'catalog_moderator',
    name: 'Catalog moderator',
    description: 'Owns catalog governance and listing moderation.',
    permissions: grant({ catalog: 'F', products: 'F', orders: 'V' }),
  },
  {
    key: 'growth_marketing',
    name: 'Growth and marketing',
    description: 'Runs platform campaigns, templates and the referral programme.',
    permissions: grant({ marketing: 'F', vendors: 'V', catalog: 'V', products: 'V', orders: 'V' }),
  },
  {
    key: 'integrations_engineer',
    name: 'Integrations engineer',
    description: 'Looks after integrations, API keys and feature flags.',
    permissions: grant({ settings: 'E', audit: 'V' }),
  },
  {
    key: 'auditor',
    name: 'Auditor',
    description: 'Sees every section, read-only. Can’t export customer data.',
    permissions: [
      ...ADMIN_MODULES.map((m) => `${m}:view` as Permission),
      'audit:export',
      'finance:export',
      'compliance:export',
    ],
  },
  {
    key: 'support_lead',
    name: 'Support lead',
    description: 'Owns support and disputes; approves refunds above the limit.',
    permissions: grant({ customers: 'F', orders: 'E', vendors: 'V', trust: 'V', finance: 'V' }),
  },
  {
    key: 'support_agent',
    name: 'Support agent',
    description: 'Works on tickets, returns and disputes.',
    permissions: grant({ customers: 'E', vendors: 'V', orders: 'V', trust: 'V' }),
  },
];

/** Approval policies from the panel design (page 9) that apply to the Super Admin panel. */
export const DEFAULT_APPROVAL_POLICIES = [
  {
    action: 'organization.approve',
    label: 'New brand approval',
    makerRoleKey: 'onboarding_kyc_ops',
    checkerRoleKey: 'trust_safety',
    thresholdPaise: null,
  },
  {
    action: 'signing_key.revoke',
    label: 'Signing-key revocation',
    makerRoleKey: 'trust_safety',
    checkerRoleKey: 'platform_owner',
    thresholdPaise: null,
  },
  {
    action: 'refund.above_limit',
    label: 'Refund above limit',
    makerRoleKey: 'support_agent',
    checkerRoleKey: 'support_lead',
    thresholdPaise: 500000,
  },
  {
    action: 'payout.run',
    label: 'Payout run',
    makerRoleKey: 'finance_executive',
    checkerRoleKey: 'finance_controller',
    thresholdPaise: null,
  },
] as const;

/** Old staff roles → the platform role they start with. */
export const LEGACY_ROLE_MAP: Record<string, string> = {
  SUPER_ADMIN: 'platform_owner',
  MARKETING: 'growth_marketing',
  FINANCE: 'finance_controller',
  SUPPORT: 'support_lead',
  LOGISTICS: 'support_agent',
  CA: 'tax_compliance_officer',
};
