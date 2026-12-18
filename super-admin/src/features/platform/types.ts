export interface PageOf<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export const PARTNER_TYPES = [
  { value: 'DEALER', label: 'Dealer' },
  { value: 'FRANCHISE', label: 'Franchise store' },
  { value: 'DISTRIBUTOR', label: 'Distributor' },
  { value: 'AFFILIATE', label: 'Affiliate' },
];

/** "Brand", or the partner's type ("Partner · Dealer"). */
export function orgTypeLabel(o: { orgType: string; partnerType?: string | null }): string {
  if (o.orgType === 'BRAND') return 'Brand';
  const type = PARTNER_TYPES.find((t) => t.value === o.partnerType)?.label;
  return type ? `Partner · ${type}` : 'Partner';
}

export interface OrgRow {
  id: string;
  trustlonId: string;
  orgType: 'BRAND' | 'PARTNER';
  partnerType: string | null;
  name: string;
  legalName: string | null;
  gstin: string | null;
  city: string | null;
  state: string | null;
  status: 'LIVE' | 'PAUSED' | 'SUSPENDED';
  applicationStatus: string;
  vendorId: string | null;
  featured: boolean;
  featuredOrder: number;
  plan: string | null;
  members: number;
  documents: number;
  createdAt: string;
}

export interface ApprovalRow {
  id: string;
  action: string;
  label?: string;
  entity: string;
  entityId: string;
  summary: string;
  proof: string | null;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED';
  makerId: string;
  makerName: string | null;
  checkerName: string | null;
  checkerRoleKey?: string | null;
  decisionNote: string | null;
  decidedAt: string | null;
  createdAt: string;
}

export interface OrgDetail {
  id: string;
  trustlonId: string;
  orgType: 'BRAND' | 'PARTNER';
  partnerType: string | null;
  name: string;
  legalName: string | null;
  gstin: string | null;
  pan: string | null;
  contactName: string | null;
  contactEmail: string | null;
  contactMobile: string | null;
  city: string | null;
  state: string | null;
  status: string;
  statusReason: string | null;
  applicationStatus: string;
  applicationNote: string | null;
  featured: boolean;
  planId: string | null;
  planRenewsAt: string | null;
  plan: { name: string } | null;
  createdAt: string;
  vendor: { id: string; slug: string; status: string; kycStatus: string | null } | null;
  documents: Array<{
    id: string;
    kind: string;
    number: string | null;
    expiresAt: string | null;
    verifiedAt: string | null;
  }>;
  signingKeys: Array<{ id: string; fingerprint: string; status: string; createdAt: string }>;
  members: Array<{
    id: string;
    status: string;
    user: { id: string; fullName: string; email: string | null; mobile: string | null };
    roles: string[];
  }>;
  approvals: ApprovalRow[];
}

export interface PlanRow {
  id: string;
  code: string;
  name: string;
  monthlyPaise: number;
  serializedUnitsIncluded: number;
  apiCallsIncluded: number;
  active: boolean;
  subscribers: number;
}
