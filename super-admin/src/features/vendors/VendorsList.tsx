'use client';

import {
  Btn,
  DataTable,
  ErrorState,
  FilterSelect,
  Loading,
  PageHeader,
  Pagination,
  SearchInput,
  StatusBadge,
  Toolbar,
  Badge,
  useAction,
} from '@/components/ui';
import { useAuth } from '@/features/auth/auth-provider';
import { apiDownload, qs } from '@/lib/http';
import { count, moneyWhole } from '@/lib/format';
import { formatInternational } from '@/lib/phone';
import { useApi, useQueryState } from '@/lib/use-api';
import type { Page, VendorRow } from './types';

export type OrgScope = 'brands' | 'partners' | 'suspended';

const SCOPES: Record<
  OrgScope,
  { title: string; description: string; fixed: Record<string, string>; file: string }
> = {
  brands: {
    title: 'All brands',
    description:
      'Brand organizations: profile, status and performance. Open one for its details and actions.',
    fixed: { type: 'brand' },
    file: 'brands.csv',
  },
  partners: {
    title: 'All partners',
    description:
      'Partner organizations that sell for brands: partners today, with franchise stores, distributors and affiliates to come. Suspended partners and their products disappear from the store at once.',
    fixed: { type: 'partner' },
    file: 'partners.csv',
  },
  suspended: {
    title: 'Suspensions and blocklist',
    description:
      'Suspended organizations. Open one to see the reason or reinstate it; every change is in the audit log.',
    fixed: { status: 'SUSPENDED' },
    file: 'suspended-organizations.csv',
  },
};

const TYPE_LABEL: Record<string, string> = {
  BRAND: 'Brand',
  DEALER: 'Dealer',
  FRANCHISE: 'Franchise store',
  DISTRIBUTOR: 'Distributor',
  AFFILIATE: 'Affiliate',
};

/** Organizations directory (panel design page 3): brands, partners, or suspended ones. */
export function VendorsList({ scope = 'partners' }: { scope?: OrgScope }) {
  const view = SCOPES[scope];
  const { can } = useAuth();
  const run = useAction();
  const [filters, setFilters] = useQueryState({
    q: '',
    status: '',
    kyc: '',
    underReview: '',
    sort: '',
    page: '1',
  });
  const query = qs({ ...filters, ...view.fixed, pageSize: 25 });
  const { data, error, loading, reload } = useApi<Page<VendorRow>>(`/admin/vendors${query}`);

  return (
    <div>
      <PageHeader
        title={view.title}
        description={view.description}
        actions={
          can('vendors:export') && (
            <Btn
              size="sm"
              onClick={() =>
                void run(() =>
                  apiDownload(
                    `/admin/vendors${qs({ ...filters, ...view.fixed, format: 'csv' })}`,
                    view.file,
                  ),
                )
              }
            >
              Export CSV
            </Btn>
          )
        }
      />
      <Toolbar>
        <SearchInput
          value={filters.q}
          onChange={(q) => setFilters({ q, page: '1' })}
          placeholder="Name, Trustlon ID, GSTIN or email"
        />
        <div className="grid grid-cols-2 gap-2 sm:flex">
          {scope !== 'suspended' && (
            <FilterSelect
              label="Status"
              value={filters.status}
              onChange={(status) => setFilters({ status, page: '1' })}
              options={[
                { value: 'ACTIVE', label: 'Active' },
                { value: 'PENDING', label: 'Pending' },
                { value: 'SUSPENDED', label: 'Suspended' },
              ]}
            />
          )}
          <FilterSelect
            label="KYC"
            value={filters.kyc}
            onChange={(kyc) => setFilters({ kyc, page: '1' })}
            options={[
              { value: 'SUBMITTED', label: 'Submitted' },
              { value: 'MORE_INFO_REQUIRED', label: 'More info needed' },
              { value: 'APPROVED', label: 'Approved' },
              { value: 'REJECTED', label: 'Rejected' },
            ]}
          />
          <FilterSelect
            label="Review"
            value={filters.underReview}
            onChange={(underReview) => setFilters({ underReview, page: '1' })}
            options={[{ value: 'true', label: 'Under review' }]}
          />
          <FilterSelect
            label="Sort"
            value={filters.sort}
            onChange={(sort) => setFilters({ sort })}
            options={[
              { value: 'name', label: 'Name' },
              { value: 'trust', label: 'Trust Score' },
              { value: 'gmv', label: 'GMV (this page)' },
            ]}
          />
        </div>
      </Toolbar>
      {error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !data ? (
        <Loading />
      ) : (
        <div className={loading ? 'opacity-60' : ''}>
          <DataTable
            caption={view.title}
            rows={data.items}
            rowKey={(v) => v.id}
            rowHref={(v) => `/vendors/${v.id}`}
            columns={[
              {
                key: 'name',
                header: 'Organization',
                primary: true,
                cell: (v) => (
                  <span className="inline-flex flex-wrap items-center gap-1.5">
                    {v.name}
                    {v.isVerified && <Badge tone="success">Verified</Badge>}
                    {scope === 'suspended' && (
                      <Badge tone={v.orgType === 'BRAND' ? 'navy' : 'neutral'}>
                        {TYPE_LABEL[v.orgType] ?? v.orgType}
                      </Badge>
                    )}
                    {v.underReview && <Badge tone="warning">Under review</Badge>}
                    {v.trustlonId && (
                      <span className="block w-full font-mono text-xs font-normal text-slate-500">
                        {v.trustlonId}
                      </span>
                    )}
                  </span>
                ),
              },
              {
                key: 'type',
                header: 'Type',
                cell: (v) => TYPE_LABEL[v.orgType] ?? v.orgType,
                hideOnMobile: true,
              },
              {
                key: 'code',
                header: 'Code',
                cell: (v) => <span className="font-mono text-xs">{v.slug}</span>,
                hideOnMobile: true,
              },
              {
                key: 'location',
                header: 'City / PIN',
                cell: (v) =>
                  v.pincode ? (
                    <span>
                      {v.city ?? '—'}
                      <span className="block text-xs tabular-nums text-slate-500">{v.pincode}</span>
                    </span>
                  ) : (
                    '—'
                  ),
              },
              {
                key: 'owner',
                header: 'Owner contact',
                cell: (v) => (
                  <span className="text-xs">
                    {v.mobile ? formatInternational(v.mobile) : '—'}
                    {v.email && <span className="block text-slate-500">{v.email}</span>}
                  </span>
                ),
                hideOnMobile: true,
              },
              {
                key: 'skus',
                header: 'SKUs',
                align: 'end',
                cell: (v) => <span className="tabular-nums">{count(v.skus)}</span>,
              },
              {
                key: 'rating',
                header: 'Rating',
                align: 'end',
                cell: (v) =>
                  v.rating === null ? (
                    <span className="text-slate-400">—</span>
                  ) : (
                    <span className="tabular-nums">
                      ★ {v.rating.toFixed(1)}
                      <span className="block text-xs text-slate-500">{count(v.reviews)}</span>
                    </span>
                  ),
              },
              {
                key: 'sla',
                header: 'On-time',
                align: 'end',
                cell: (v) =>
                  v.onTimePercent === null ? (
                    <span className="text-slate-400">—</span>
                  ) : (
                    <span
                      className={
                        v.onTimePercent < 90 ? 'tabular-nums text-amber-700' : 'tabular-nums'
                      }
                    >
                      {v.onTimePercent}%
                    </span>
                  ),
              },
              {
                key: 'status',
                header: 'Account status',
                cell: (v) => <StatusBadge value={v.status} />,
              },
              {
                key: 'gmv',
                header: 'GMV',
                align: 'end',
                cell: (v) => <span className="tabular-nums">{moneyWhole(v.gmvPaise)}</span>,
                hideOnMobile: true,
              },
            ]}
          />
          <Pagination
            page={data.page}
            totalPages={data.totalPages}
            total={data.total}
            onPage={(page) => setFilters({ page: String(page) })}
          />
        </div>
      )}
    </div>
  );
}
