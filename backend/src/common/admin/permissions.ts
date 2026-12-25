import { UserRole } from '@prisma/client';

/** Admin panel modules and the actions staff can be allowed (spec 5.10 RoleEditor). */
export const ADMIN_MODULES = [
  'dashboard',
  'vendors',
  'catalog',
  'products',
  'orders',
  'customers',
  'marketing',
  'trust',
  'settings',
  'staff',
  'audit',
  'finance',
  'compliance',
  'billing',
  'logistics',
  'shipments',
  'couriers',
  'trips',
] as const;
export type AdminModule = (typeof ADMIN_MODULES)[number];

export const ADMIN_ACTIONS = ['view', 'create', 'edit', 'delete', 'approve', 'export'] as const;
export type AdminAction = (typeof ADMIN_ACTIONS)[number];

export type Permission = `${AdminModule}:${AdminAction}`;

/** Which actions make sense for each module; the role editor shows only these. */
export const MODULE_ACTIONS: Record<AdminModule, AdminAction[]> = {
  dashboard: ['view'],
  /** Organizations: brands, partners, applications and KYC. */
  vendors: ['view', 'create', 'edit', 'approve', 'export'],
  /** Catalog governance. */
  catalog: ['view', 'create', 'edit', 'delete'],
  /** Listing moderation. */
  products: ['view', 'edit', 'approve', 'export'],
  /** Commerce monitor. */
  orders: ['view', 'edit', 'approve', 'export'],
  /** Customers, support and disputes. */
  customers: ['view', 'edit', 'approve', 'export'],
  /** Growth and marketing. */
  marketing: ['view', 'create', 'edit', 'delete'],
  /** Trust and authenticity. */
  trust: ['view', 'edit', 'approve'],
  settings: ['view', 'edit'],
  staff: ['view', 'create', 'edit', 'delete'],
  audit: ['view', 'export'],
  finance: ['view', 'edit', 'approve', 'export'],
  /** Tax and compliance: grievances, DPDP requests, tax registers. */
  compliance: ['view', 'edit', 'approve', 'export'],
  /** Plans and billing. */
  billing: ['view', 'create', 'edit'],
  /** Warehouse and Logistics: warehouses, inbound, inventory, outbound. */
  logistics: ['view', 'create', 'edit', 'approve', 'export'],
  /** Shipments, pickup manifests, hyperlocal dispatch and reverse pickups. */
  shipments: ['view', 'create', 'edit', 'export'],
  /** Courier partners: accounts, rate cards, serviceable PIN codes, webhooks. */
  couriers: ['view', 'create', 'edit', 'export'],
  /** The rider app: a rider's own trips. */
  trips: ['view', 'edit'],
};

export const ALL_PERMISSIONS: Permission[] = ADMIN_MODULES.flatMap((module) =>
  MODULE_ACTIONS[module].map((action) => `${module}:${action}` as Permission),
);

/** Roles that work in Trustlon panels (not customers or vendors). */
export const STAFF_ROLES: UserRole[] = [
  UserRole.SUPER_ADMIN,
  UserRole.MARKETING,
  UserRole.FINANCE,
  UserRole.SUPPORT,
  UserRole.LOGISTICS,
  UserRole.CA,
  UserRole.BRAND_TEAM,
];

/** Panels each role can sign in to (spec 0: one Next.js app per panel). */
export const ROLE_PANELS: Record<UserRole, string[]> = {
  CUSTOMER: ['storefront'],
  VENDOR_OWNER: ['vendor'],
  VENDOR_STAFF: ['vendor'],
  BRAND_TEAM: ['vendor'],
  SUPER_ADMIN: ['admin', 'operations', 'finance', 'logistics'],
  MARKETING: ['admin'],
  SUPPORT: ['operations', 'admin'],
  LOGISTICS: ['logistics', 'operations', 'admin'],
  FINANCE: ['finance', 'admin'],
  CA: ['finance'],
};

const p = (module: AdminModule, ...actions: AdminAction[]) =>
  actions.map((action) => `${module}:${action}` as Permission);

/**
 * Starting permissions. Super Admin edits these in Staff > Roles; Super Admin itself always
 * has everything and can't be edited. SRS: the admin panel is used by Super Admin and
 * Marketing; other teams get the read access their own panels need.
 */
export const DEFAULT_PERMISSIONS: Record<UserRole, Permission[]> = {
  SUPER_ADMIN: ALL_PERMISSIONS,
  MARKETING: [
    ...p('dashboard', 'view'),
    ...p('vendors', 'view'),
    ...p('catalog', 'view', 'create', 'edit'),
    ...p('products', 'view', 'edit', 'approve'),
    ...p('orders', 'view'),
    ...p('customers', 'view'),
    ...p('marketing', 'view', 'create', 'edit'),
    ...p('trust', 'view', 'approve'),
    ...p('settings', 'view', 'edit'),
  ],
  FINANCE: [
    ...p('dashboard', 'view'),
    ...p('vendors', 'view', 'export'),
    ...p('orders', 'view', 'approve', 'export'),
    ...p('customers', 'view', 'export'),
    ...p('settings', 'view'),
    ...p('audit', 'view'),
    ...p('finance', 'view', 'export'),
  ],
  SUPPORT: [...p('orders', 'view', 'edit'), ...p('customers', 'view', 'edit')],
  LOGISTICS: [
    ...p('dashboard', 'view'),
    ...p('orders', 'view', 'edit'),
    ...p('logistics', 'view', 'create', 'edit'),
    ...p('shipments', 'view', 'create', 'edit'),
    ...p('couriers', 'view'),
  ],
  CA: [],
  BRAND_TEAM: [],
  CUSTOMER: [],
  VENDOR_OWNER: [],
  VENDOR_STAFF: [],
};

/** Settings groups only Super Admin may change (5.9: business rules BR-01 to BR-14; keys). */
export const SUPER_ADMIN_SETTING_GROUPS = [
  'business-rules',
  'payments',
  'tax',
  'integrations',
  'security',
];
