'use client';

import Link from 'next/link';
import { useState } from 'react';
import {
  Badge,
  type BadgeTone,
  Btn,
  Card,
  DataTable,
  EmptyState,
  ErrorState,
  FilterSelect,
  KeyValues,
  Loading,
  PageHeader,
  Pagination,
  ReasonDialog,
  SearchInput,
  Stat,
  StatusBadge,
  TextArea,
  Toggle,
  Toolbar,
  useAction,
} from '@/components/ui';
import { Dialog, ListSelect, TextField } from '@/design-system';
import { useAuth } from '@/features/auth/auth-provider';
import { apiDownload, apiFetch, qs } from '@/lib/http';
import {
  count,
  date,
  dateTime,
  humanize,
  money,
  moneyWhole,
  shiftDate,
  todayIst,
} from '@/lib/format';
import { useApi, useQueryState } from '@/lib/use-api';
import type { PageOf } from './types';

interface OrgRef {
  id: string;
  name: string;
  trustlonId: string;
}

function OrgCell({ org }: { org: OrgRef | null }) {
  if (!org) return <span className="text-slate-400">—</span>;
  return (
    <span>
      <Link href={`/organizations/${org.id}`} className="font-medium text-navy hover:underline">
        {org.name}
      </Link>
      <span className="block font-mono text-xs text-slate-500">{org.trustlonId}</span>
    </span>
  );
}

function Actions({ children }: { children: React.ReactNode }) {
  return <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">{children}</div>;
}

/* B2B purchase orders */

interface PoRow {
  id: string;
  poNumber: string;
  status: string;
  totalPaise: number;
  units: number;
  expectedOn: string | null;
  createdAt: string;
  brand: OrgRef;
  partner: OrgRef;
}

interface PoDetail extends PoRow {
  note: string | null;
  cancelReason: string | null;
  acceptedAt: string | null;
  dispatchedAt: string | null;
  receivedAt: string | null;
  cancelledAt: string | null;
  items: Array<{
    id: string;
    name: string;
    sku: string | null;
    quantity: number;
    receivedQuantity: number;
    unitPricePaise: number;
  }>;
}

const PO_STATUSES = [
  { value: 'PLACED', label: 'Placed' },
  { value: 'ACCEPTED', label: 'Accepted' },
  { value: 'DISPATCHED', label: 'Dispatched' },
  { value: 'RECEIVED', label: 'Received' },
  { value: 'CANCELLED', label: 'Cancelled' },
];

/** All B2B purchase orders (panel design page 3, Commerce monitor). */
export function PurchaseOrdersPage() {
  const { can } = useAuth();
  const run = useAction();
  const [filters, setFilters] = useQueryState({ q: '', status: '', page: '1' });
  const { data, error, reload } = useApi<
    PageOf<PoRow> & { totals: Record<string, { count: number; totalPaise: number }> }
  >(`/admin/purchase-orders${qs({ ...filters, pageSize: 25 })}`);
  const [open, setOpen] = useState<string | null>(null);
  const open_ = data
    ? ['PLACED', 'ACCEPTED', 'DISPATCHED'].reduce(
        (t, s) => t + (data.totals[s]?.totalPaise ?? 0),
        0,
      )
    : 0;
  return (
    <div>
      <PageHeader
        title="All B2B purchase orders"
        description="Stock that partners buy from brands. Brands and partners raise and move these in their own panels; the platform can cancel one that hasn’t shipped."
        actions={
          can('orders:export') && (
            <Btn
              size="sm"
              onClick={() =>
                run(() =>
                  apiDownload(
                    `/admin/purchase-orders${qs({ ...filters, format: 'csv' })}`,
                    'purchase-orders.csv',
                  ),
                )
              }
            >
              Export CSV
            </Btn>
          )
        }
      />
      {data && (
        <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="Waiting for the brand" value={count(data.totals.PLACED?.count)} />
          <Stat
            label="On the way"
            value={count((data.totals.ACCEPTED?.count ?? 0) + (data.totals.DISPATCHED?.count ?? 0))}
          />
          <Stat label="Received" value={count(data.totals.RECEIVED?.count)} />
          <Stat label="Open order value" value={moneyWhole(open_)} />
        </div>
      )}
      <Toolbar>
        <SearchInput
          label="Search purchase orders"
          placeholder="PO number, name or Trustlon ID"
          value={filters.q}
          onChange={(q) => setFilters({ q, page: '1' })}
        />
        <FilterSelect
          label="Status"
          value={filters.status}
          onChange={(status) => setFilters({ status, page: '1' })}
          options={PO_STATUSES}
        />
      </Toolbar>
      {error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !data ? (
        <Loading />
      ) : (
        <>
          <DataTable
            caption="Purchase orders"
            rows={data.items}
            rowKey={(r) => r.id}
            empty={
              <EmptyState
                title="No purchase orders"
                body="They appear here once brands and partners start trading stock."
              />
            }
            columns={[
              {
                key: 'po',
                header: 'PO',
                primary: true,
                cell: (r) => (
                  <button
                    type="button"
                    className="font-medium text-teal-600 hover:underline"
                    onClick={() => setOpen(r.id)}
                  >
                    {r.poNumber}
                  </button>
                ),
              },
              { key: 'brand', header: 'Brand', cell: (r) => <OrgCell org={r.brand} /> },
              { key: 'partner', header: 'Partner', cell: (r) => <OrgCell org={r.partner} /> },
              {
                key: 'units',
                header: 'Units',
                cell: (r) => count(r.units),
                align: 'end',
                hideOnMobile: true,
              },
              { key: 'total', header: 'Value', cell: (r) => money(r.totalPaise), align: 'end' },
              {
                key: 'expected',
                header: 'Expected',
                cell: (r) => (r.expectedOn ? date(r.expectedOn) : '—'),
                hideOnMobile: true,
              },
              { key: 'status', header: 'Status', cell: (r) => <StatusBadge value={r.status} /> },
            ]}
          />
          <Pagination
            page={data.page}
            totalPages={data.totalPages}
            total={data.total}
            onPage={(page) => setFilters({ page: String(page) })}
          />
        </>
      )}
      {open && <PurchaseOrderDialog id={open} onClose={() => setOpen(null)} onChanged={reload} />}
    </div>
  );
}

function PurchaseOrderDialog({
  id,
  onClose,
  onChanged,
}: {
  id: string;
  onClose: () => void;
  onChanged: () => void;
}) {
  const { can } = useAuth();
  const run = useAction();
  const { data, setData } = useApi<PoDetail>(`/admin/purchase-orders/${id}`);
  const [cancelling, setCancelling] = useState(false);
  return (
    <Dialog
      open
      title={data ? `Purchase order ${data.poNumber}` : 'Purchase order'}
      onClose={onClose}
    >
      {!data ? (
        <Loading />
      ) : (
        <div className="space-y-4">
          <KeyValues
            items={[
              ['Brand', `${data.brand.name} · ${data.brand.trustlonId}`],
              ['Partner', `${data.partner.name} · ${data.partner.trustlonId}`],
              ['Status', <StatusBadge key="s" value={data.status} />],
              ['Placed', dateTime(data.createdAt)],
              ['Accepted', data.acceptedAt ? dateTime(data.acceptedAt) : '—'],
              ['Dispatched', data.dispatchedAt ? dateTime(data.dispatchedAt) : '—'],
              ['Received', data.receivedAt ? dateTime(data.receivedAt) : '—'],
              ['Expected', data.expectedOn ? date(data.expectedOn) : '—'],
              ...(data.cancelReason
                ? ([['Cancelled because', data.cancelReason]] as Array<[string, React.ReactNode]>)
                : []),
            ]}
          />
          <div className="overflow-x-auto rounded-lg border border-slate-200">
            <table className="w-full text-sm">
              <caption className="sr-only">Items</caption>
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th scope="col" className="px-3 py-2 text-start">
                    Item
                  </th>
                  <th scope="col" className="px-3 py-2 text-end">
                    Qty
                  </th>
                  <th scope="col" className="px-3 py-2 text-end">
                    Received
                  </th>
                  <th scope="col" className="px-3 py-2 text-end">
                    Price
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.items.map((i) => (
                  <tr key={i.id}>
                    <td className="px-3 py-2">{i.name}</td>
                    <td className="px-3 py-2 text-end">{count(i.quantity)}</td>
                    <td className="px-3 py-2 text-end">{count(i.receivedQuantity)}</td>
                    <td className="px-3 py-2 text-end">{money(i.unitPricePaise)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="font-semibold">
                  <td className="px-3 py-2" colSpan={3}>
                    Total
                  </td>
                  <td className="px-3 py-2 text-end">{money(data.totalPaise)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
          <Actions>
            <Btn onClick={onClose}>Close</Btn>
            {can('orders:edit') && ['PLACED', 'ACCEPTED'].includes(data.status) && (
              <Btn tone="danger" onClick={() => setCancelling(true)}>
                Cancel order
              </Btn>
            )}
          </Actions>
          <ReasonDialog
            open={cancelling}
            title={`Cancel ${data.poNumber}`}
            description="The brand and the partner both see the reason."
            confirmLabel="Cancel order"
            tone="danger"
            onClose={() => setCancelling(false)}
            onConfirm={async (reason) => {
              const result = await run(
                () =>
                  apiFetch<PoDetail>(`/admin/purchase-orders/${id}/cancel`, {
                    method: 'POST',
                    body: { reason },
                  }),
                'Purchase order cancelled',
              );
              if (result) {
                setData(result);
                setCancelling(false);
                onChanged();
              }
            }}
          />
        </div>
      )}
    </Dialog>
  );
}

/* Scan map */

interface ScanMap {
  total: number;
  genuine: number;
  suspect: number;
  byResult: Array<{ result: string; scans: number }>;
  places: Array<{
    city: string;
    state: string | null;
    latitude: number | null;
    longitude: number | null;
    scans: number;
    suspect: number;
  }>;
  days: Array<{ day: string; scans: number; suspect: number }>;
}

// India's rough bounds, for placing cities on the dot map.
const LAT = [6.5, 37.5];
const LNG = [68, 97.5];

/** Scan map (panel design page 3, Trust): where customers scan product codes. */
export function ScanMapPage() {
  const [range, setRange] = useQueryState({ from: shiftDate(todayIst(), -29), to: todayIst() });
  const { data, error, reload } = useApi<ScanMap>(`/admin/authenticity/scan-map${qs(range)}`);
  const max = Math.max(1, ...(data?.places.map((p) => p.scans) ?? [1]));
  const located = data?.places.filter((p) => p.latitude !== null && p.longitude !== null) ?? [];
  return (
    <div>
      <PageHeader
        title="Scan map"
        description="Every time a customer scans a product’s code to check it is genuine. Red marks places with suspect scans."
      />
      <Toolbar>
        <TextField
          label="From"
          type="date"
          value={range.from}
          max={range.to}
          onChange={(e) => setRange({ from: e.target.value })}
        />
        <TextField
          label="To"
          type="date"
          value={range.to}
          min={range.from}
          max={todayIst()}
          onChange={(e) => setRange({ to: e.target.value })}
        />
      </Toolbar>
      {error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !data ? (
        <Loading />
      ) : (
        <>
          <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Stat label="Scans" value={count(data.total)} />
            <Stat label="Genuine" value={count(data.genuine)} />
            <Stat
              label="Suspect"
              value={count(data.suspect)}
              tone={data.suspect ? 'alert' : 'default'}
              href="/trust/suspect-scans"
            />
          </div>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[3fr_2fr]">
            <Card title="Where scans happen">
              {located.length === 0 ? (
                <EmptyState title="No scans in this period" />
              ) : (
                <svg
                  viewBox="0 0 300 330"
                  className="mx-auto h-auto w-full max-w-md"
                  role="img"
                  aria-label="Scans by city"
                >
                  <rect x="0" y="0" width="300" height="330" rx="12" className="fill-slate-50" />
                  {located.map((p) => {
                    const x = ((p.longitude! - LNG[0]) / (LNG[1] - LNG[0])) * 280 + 10;
                    const y = ((LAT[1] - p.latitude!) / (LAT[1] - LAT[0])) * 310 + 10;
                    const r = 4 + Math.sqrt(p.scans / max) * 14;
                    return (
                      <g key={p.city}>
                        <circle
                          cx={x}
                          cy={y}
                          r={r}
                          className={
                            p.suspect
                              ? 'fill-red-500/40 stroke-red-600'
                              : 'fill-teal/40 stroke-teal'
                          }
                          strokeWidth="1"
                        />
                        <title>{`${p.city}: ${p.scans} scans${p.suspect ? `, ${p.suspect} suspect` : ''}`}</title>
                        {r > 8 && (
                          <text
                            x={x}
                            y={y - r - 2}
                            textAnchor="middle"
                            className="fill-slate-600 text-[8px]"
                          >
                            {p.city}
                          </text>
                        )}
                      </g>
                    );
                  })}
                </svg>
              )}
            </Card>
            <Card title="By city" padded={false}>
              <DataTable
                caption="Scans by city"
                rows={data.places}
                rowKey={(p) => p.city}
                empty={<EmptyState title="No scans in this period" />}
                columns={[
                  {
                    key: 'c',
                    header: 'City',
                    primary: true,
                    cell: (p) => `${p.city}${p.state ? `, ${p.state}` : ''}`,
                  },
                  { key: 's', header: 'Scans', cell: (p) => count(p.scans), align: 'end' },
                  {
                    key: 'x',
                    header: 'Suspect',
                    align: 'end',
                    cell: (p) =>
                      p.suspect ? <Badge tone="danger">{count(p.suspect)}</Badge> : '0',
                  },
                ]}
              />
            </Card>
          </div>
        </>
      )}
    </div>
  );
}

/* Suspect-scan alerts */

interface AlertRow {
  id: string;
  code: string;
  reason: string;
  scanCount: number;
  cityCount: number;
  cities: string[];
  firstScanAt: string;
  lastScanAt: string;
  status: 'OPEN' | 'INVESTIGATING' | 'CLOSED';
  note: string | null;
  organization: OrgRef | null;
}

const REASON_LABEL: Record<string, string> = {
  MANY_SCANS: 'Scanned by many devices',
  MANY_CITIES: 'Scanned in many cities',
  UNKNOWN_CODE: 'Code never issued',
  RECALLED_UNIT: 'Recalled unit scanned',
  REVOKED_KEY: 'Signed with a revoked key',
};

/** Suspect-scan alerts (panel design page 3, Trust): codes that look copied or fake. */
export function SuspectScansPage() {
  const { can } = useAuth();
  const run = useAction();
  const [filters, setFilters] = useQueryState({ q: '', status: '', reason: '', page: '1' });
  const { data, error, reload } = useApi<PageOf<AlertRow> & { open: number }>(
    `/admin/authenticity/alerts${qs({ ...filters, pageSize: 25 })}`,
  );
  const [editing, setEditing] = useState<{ row: AlertRow; status: string; note: string } | null>(
    null,
  );
  return (
    <div>
      <PageHeader
        title="Suspect-scan alerts"
        description="Raised automatically when a code is scanned in too many places, by too many devices, or was never issued. Investigate with the brand, then close with what you found."
      />
      <Toolbar>
        <SearchInput
          label="Search alerts"
          placeholder="Code or Trustlon ID"
          value={filters.q}
          onChange={(q) => setFilters({ q, page: '1' })}
        />
        <FilterSelect
          label="Status"
          value={filters.status}
          onChange={(status) => setFilters({ status, page: '1' })}
          options={[
            { value: 'OPEN', label: 'Open' },
            { value: 'INVESTIGATING', label: 'Investigating' },
            { value: 'CLOSED', label: 'Closed' },
          ]}
        />
        <FilterSelect
          label="Reason"
          value={filters.reason}
          onChange={(reason) => setFilters({ reason, page: '1' })}
          options={Object.entries(REASON_LABEL).map(([value, label]) => ({ value, label }))}
        />
      </Toolbar>
      {error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !data ? (
        <Loading />
      ) : (
        <>
          <p className="mb-3 text-sm text-slate-600">{count(data.open)} alerts need attention.</p>
          <DataTable
            caption="Suspect-scan alerts"
            rows={data.items}
            rowKey={(a) => a.id}
            empty={<EmptyState title="No alerts" />}
            columns={[
              {
                key: 'code',
                header: 'Code',
                primary: true,
                cell: (a) => <code className="text-xs">{a.code}</code>,
              },
              {
                key: 'reason',
                header: 'Why',
                cell: (a) => REASON_LABEL[a.reason] ?? humanize(a.reason),
              },
              { key: 'brand', header: 'Brand', cell: (a) => <OrgCell org={a.organization} /> },
              {
                key: 'where',
                header: 'Scans',
                cell: (a) => (
                  <span>
                    {count(a.scanCount)} in {count(a.cityCount)}{' '}
                    {a.cityCount === 1 ? 'city' : 'cities'}
                    <span className="block text-xs text-slate-500">{a.cities.join(', ')}</span>
                  </span>
                ),
                hideOnMobile: true,
              },
              { key: 'last', header: 'Last scan', cell: (a) => dateTime(a.lastScanAt) },
              { key: 'status', header: 'Status', cell: (a) => <StatusBadge value={a.status} /> },
              {
                key: 'x',
                header: '',
                cell: (a) =>
                  can('trust:edit') &&
                  a.status !== 'CLOSED' && (
                    <Btn
                      size="sm"
                      onClick={() =>
                        setEditing({
                          row: a,
                          status: a.status === 'OPEN' ? 'INVESTIGATING' : 'CLOSED',
                          note: a.note ?? '',
                        })
                      }
                    >
                      Update
                    </Btn>
                  ),
              },
            ]}
          />
          <Pagination
            page={data.page}
            totalPages={data.totalPages}
            total={data.total}
            onPage={(page) => setFilters({ page: String(page) })}
          />
        </>
      )}
      <Dialog
        open={Boolean(editing)}
        title={editing ? `Alert ${editing.row.code}` : ''}
        onClose={() => setEditing(null)}
      >
        {editing && (
          <div className="space-y-4">
            <ListSelect
              label="Status"
              value={editing.status}
              onChange={(status) => setEditing({ ...editing, status })}
              options={[
                { value: 'OPEN', label: 'Open' },
                { value: 'INVESTIGATING', label: 'Investigating' },
                { value: 'CLOSED', label: 'Closed' },
              ]}
            />
            <TextArea
              label="Notes (saved in the audit log)"
              value={editing.note}
              onChange={(note) => setEditing({ ...editing, note })}
              maxLength={500}
            />
            <Actions>
              <Btn onClick={() => setEditing(null)}>Cancel</Btn>
              <Btn
                tone="primary"
                disabled={editing.status === 'CLOSED' && editing.note.trim().length < 3}
                onClick={async () => {
                  const ok = await run(
                    () =>
                      apiFetch(`/admin/authenticity/alerts/${editing.row.id}`, {
                        method: 'PATCH',
                        body: { status: editing.status, note: editing.note || undefined },
                      }),
                    'Alert updated',
                  );
                  if (ok) {
                    setEditing(null);
                    await reload();
                  }
                }}
              >
                Save
              </Btn>
            </Actions>
          </div>
        )}
      </Dialog>
    </div>
  );
}

/* Recalls */

interface RecallRow {
  id: string;
  recallNumber: string;
  productName: string | null;
  batch: string | null;
  title: string;
  reason: string;
  severity: 'LOW' | 'MEDIUM' | 'HIGH';
  status: 'ACTIVE' | 'CLOSED';
  stopSales: boolean;
  startedAt: string;
  closedAt: string | null;
  closeNote: string | null;
  units: number;
  scannedSince: number;
  organization: OrgRef;
}

const SEVERITY_TONE: Record<string, BadgeTone> = {
  LOW: 'neutral',
  MEDIUM: 'warning',
  HIGH: 'danger',
};

/** Recalls oversight (panel design page 3, Trust). */
export function RecallsPage() {
  const { can } = useAuth();
  const run = useAction();
  const [filters, setFilters] = useQueryState({ q: '', status: '', page: '1' });
  const { data, error, reload } = useApi<PageOf<RecallRow> & { active: number }>(
    `/admin/authenticity/recalls${qs({ ...filters, pageSize: 25 })}`,
  );
  const { data: brands } = useApi<PageOf<{ id: string; name: string; trustlonId: string }>>(
    can('trust:edit') ? `/admin/organizations${qs({ orgType: 'BRAND', pageSize: 100 })}` : null,
  );
  const [form, setForm] = useState<{
    organizationId: string;
    productId: string;
    batch: string;
    title: string;
    reason: string;
    severity: string;
    stopSales: boolean;
  } | null>(null);
  const { data: products } = useApi<{ items: Array<{ id: string; name: string }> }>(
    form?.organizationId ? `/admin/authenticity/brands/${form.organizationId}/products` : null,
  );
  const [closing, setClosing] = useState<RecallRow | null>(null);
  return (
    <div>
      <PageHeader
        title="Recalls oversight"
        description="Product recalls by brands. While a recall is active, scans of affected units warn the customer, and the product can be taken off sale."
        actions={
          can('trust:edit') && (
            <Btn
              tone="primary"
              size="sm"
              onClick={() =>
                setForm({
                  organizationId: '',
                  productId: '',
                  batch: '',
                  title: '',
                  reason: '',
                  severity: 'MEDIUM',
                  stopSales: true,
                })
              }
            >
              Record a recall
            </Btn>
          )
        }
      />
      <Toolbar>
        <SearchInput
          label="Search recalls"
          placeholder="Recall, product or Trustlon ID"
          value={filters.q}
          onChange={(q) => setFilters({ q, page: '1' })}
        />
        <FilterSelect
          label="Status"
          value={filters.status}
          onChange={(status) => setFilters({ status, page: '1' })}
          options={[
            { value: 'ACTIVE', label: 'Active' },
            { value: 'CLOSED', label: 'Closed' },
          ]}
        />
      </Toolbar>
      {error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !data ? (
        <Loading />
      ) : (
        <>
          <p className="mb-3 text-sm text-slate-600">{count(data.active)} active recalls.</p>
          <DataTable
            caption="Recalls"
            rows={data.items}
            rowKey={(r) => r.id}
            empty={<EmptyState title="No recalls" />}
            columns={[
              {
                key: 't',
                header: 'Recall',
                primary: true,
                cell: (r) => (
                  <span>
                    <span className="font-medium text-navy">{r.title}</span>
                    <span className="block text-xs text-slate-500">
                      {r.recallNumber} · {r.productName ?? 'All products'}
                      {r.batch ? ` · batch ${r.batch}` : ''}
                    </span>
                  </span>
                ),
              },
              { key: 'b', header: 'Brand', cell: (r) => <OrgCell org={r.organization} /> },
              {
                key: 'sev',
                header: 'Severity',
                cell: (r) => <Badge tone={SEVERITY_TONE[r.severity]}>{humanize(r.severity)}</Badge>,
              },
              {
                key: 'u',
                header: 'Units',
                cell: (r) => (
                  <span>
                    {count(r.units)} coded
                    <span className="block text-xs text-slate-500">
                      {count(r.scannedSince)} scans since
                    </span>
                  </span>
                ),
                hideOnMobile: true,
              },
              { key: 'start', header: 'Started', cell: (r) => date(r.startedAt) },
              {
                key: 'st',
                header: 'Status',
                cell: (r) =>
                  r.status === 'ACTIVE' ? (
                    <Badge tone="danger">Active{r.stopSales ? ' · off sale' : ''}</Badge>
                  ) : (
                    <Badge>Closed</Badge>
                  ),
              },
              {
                key: 'x',
                header: '',
                cell: (r) =>
                  r.status === 'ACTIVE' &&
                  can('trust:edit') && (
                    <Btn size="sm" onClick={() => setClosing(r)}>
                      Close
                    </Btn>
                  ),
              },
            ]}
          />
          <Pagination
            page={data.page}
            totalPages={data.totalPages}
            total={data.total}
            onPage={(page) => setFilters({ page: String(page) })}
          />
        </>
      )}
      <Dialog open={Boolean(form)} title="Record a recall" onClose={() => setForm(null)}>
        {form && (
          <form
            className="space-y-4"
            noValidate
            onSubmit={async (e) => {
              e.preventDefault();
              const ok = await run(
                () =>
                  apiFetch('/admin/authenticity/recalls', {
                    method: 'POST',
                    body: {
                      organizationId: form.organizationId,
                      productId: form.productId || undefined,
                      batch: form.batch || undefined,
                      title: form.title,
                      reason: form.reason,
                      severity: form.severity,
                      stopSales: form.stopSales,
                    },
                  }),
                'Recall recorded',
              );
              if (ok) {
                setForm(null);
                await reload();
              }
            }}
          >
            <ListSelect
              label="Brand"
              searchable
              value={form.organizationId}
              placeholder="Choose a brand"
              onChange={(organizationId) => setForm({ ...form, organizationId, productId: '' })}
              options={(brands?.items ?? []).map((b) => ({
                value: b.id,
                label: b.name,
                detail: b.trustlonId,
              }))}
            />
            <ListSelect
              label="Product"
              searchable
              value={form.productId}
              placeholder={form.organizationId ? 'Choose a product' : 'Choose the brand first'}
              disabled={!form.organizationId}
              onChange={(productId) => setForm({ ...form, productId })}
              options={(products?.items ?? []).map((p) => ({ value: p.id, label: p.name }))}
            />
            <TextField
              label="Batch (optional)"
              value={form.batch}
              maxLength={60}
              onChange={(e) => setForm({ ...form, batch: e.target.value })}
              hint="Leave empty to recall every unit of the product"
            />
            <TextField
              label="Title"
              value={form.title}
              maxLength={160}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
            />
            <TextArea
              label="Reason and what customers should do"
              value={form.reason}
              onChange={(reason) => setForm({ ...form, reason })}
              maxLength={1000}
              rows={4}
            />
            <ListSelect
              label="Severity"
              value={form.severity}
              onChange={(severity) => setForm({ ...form, severity })}
              options={[
                { value: 'LOW', label: 'Low' },
                { value: 'MEDIUM', label: 'Medium' },
                { value: 'HIGH', label: 'High: risk to health or safety' },
              ]}
            />
            <Toggle
              label="Take the product off sale"
              description="It comes back on sale when the recall is closed."
              checked={form.stopSales}
              onChange={(stopSales) => setForm({ ...form, stopSales })}
            />
            <Actions>
              <Btn onClick={() => setForm(null)}>Cancel</Btn>
              <Btn
                tone="danger"
                type="submit"
                disabled={
                  !form.organizationId ||
                  form.title.trim().length < 4 ||
                  form.reason.trim().length < 10
                }
              >
                Record recall
              </Btn>
            </Actions>
          </form>
        )}
      </Dialog>
      <ReasonDialog
        open={Boolean(closing)}
        title={closing ? `Close ${closing.recallNumber}` : ''}
        description="Closing puts the product back on sale if the recall took it off."
        confirmLabel="Close recall"
        reasonLabel="Outcome (saved in the audit log)"
        onClose={() => setClosing(null)}
        onConfirm={async (note) => {
          if (!closing) return;
          const ok = await run(
            () =>
              apiFetch(`/admin/authenticity/recalls/${closing.id}/close`, {
                method: 'POST',
                body: { note },
              }),
            'Recall closed',
          );
          if (ok) {
            setClosing(null);
            await reload();
          }
        }}
      />
    </div>
  );
}

/* Gateway reconciliation */

interface ReconRow {
  status: 'matched' | 'mismatch' | 'not_settled' | 'pending' | 'unknown';
  paymentId: string | null;
  orderId: string | null;
  orderNumber: string | null;
  placedAt: string | null;
  method: string | null;
  expectedPaise: number | null;
  settledAmountPaise: number | null;
  feePaise: number | null;
  taxPaise: number | null;
  settledPaise: number | null;
  differencePaise: number | null;
  utr: string | null;
  settledAt: string | null;
}

interface Recon extends PageOf<ReconRow> {
  summary: {
    payments: number;
    expectedPaise: number;
    settledPaise: number;
    feesPaise: number;
    matched: number;
    mismatch: number;
    notSettled: number;
    pending: number;
    unknown: number;
    lastImport: { importedAt: string; batchName: string | null } | null;
  };
}

const RECON_LABEL: Record<ReconRow['status'], { label: string; tone: BadgeTone }> = {
  matched: { label: 'Matched', tone: 'success' },
  mismatch: { label: 'Amount differs', tone: 'danger' },
  not_settled: { label: 'Not settled', tone: 'warning' },
  pending: { label: 'Waiting', tone: 'neutral' },
  unknown: { label: 'No matching order', tone: 'danger' },
};

/** Reads a gateway settlement report (CSV). Amounts in rupees, like Razorpay’s report. */
function parseSettlementCsv(text: string) {
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) throw new Error('The file has no rows');
  const split = (line: string) => {
    const out: string[] = [];
    let cur = '';
    let quoted = false;
    for (const ch of line) {
      if (ch === '"') quoted = !quoted;
      else if (ch === ',' && !quoted) {
        out.push(cur);
        cur = '';
      } else cur += ch;
    }
    out.push(cur);
    return out.map((c) => c.trim());
  };
  const head = split(lines[0]).map((h) => h.toLowerCase().replace(/\s+/g, '_'));
  const col = (...names: string[]) => head.findIndex((h) => names.includes(h));
  const id = col('payment_id', 'entity_id', 'id');
  const amount = col('amount', 'credit', 'gross_amount');
  const fee = col('fee', 'fees');
  const tax = col('tax', 'gst');
  const utr = col('utr', 'settlement_utr');
  const settled = col('settled_at', 'settled_on', 'settlement_date', 'date');
  if (id < 0 || amount < 0) throw new Error('The file needs payment_id and amount columns');
  const paise = (v: string | undefined) =>
    Math.round(Number((v ?? '0').replace(/[₹,\s]/g, '') || 0) * 100);
  return lines.slice(1).map((line) => {
    const c = split(line);
    const when = settled >= 0 ? c[settled] : '';
    const iso = /^\d{4}-\d{2}-\d{2}/.test(when)
      ? when.slice(0, 10)
      : /^(\d{2})[/-](\d{2})[/-](\d{4})/.test(when)
        ? when.replace(/^(\d{2})[/-](\d{2})[/-](\d{4}).*/, '$3-$2-$1')
        : undefined;
    return {
      paymentId: c[id],
      amountPaise: paise(c[amount]),
      feePaise: fee >= 0 ? paise(c[fee]) : 0,
      taxPaise: tax >= 0 ? paise(c[tax]) : 0,
      utr: utr >= 0 ? c[utr] || undefined : undefined,
      settledOn: iso,
    };
  });
}

/** Gateway reconciliation (panel design page 3, Finance): paid orders against the gateway’s settlements. */
export function GatewayReconciliationPage() {
  const { can } = useAuth();
  const run = useAction();
  const [filters, setFilters] = useQueryState({
    from: shiftDate(todayIst(), -29),
    to: todayIst(),
    view: 'all',
    page: '1',
  });
  const { data, error, reload } = useApi<Recon>(`/admin/finance-ops/reconciliation${qs(filters)}`);
  const [importing, setImporting] = useState(false);

  const upload = async (file: File) => {
    setImporting(true);
    await run(async () => {
      const rows = parseSettlementCsv(await file.text());
      let added = 0;
      let updated = 0;
      for (let i = 0; i < rows.length; i += 500) {
        const result = await apiFetch<{ added: number; updated: number }>(
          '/admin/finance-ops/settlements',
          {
            method: 'POST',
            body: { batchName: file.name.slice(0, 120), rows: rows.slice(i, i + 500) },
          },
        );
        added += result.added;
        updated += result.updated;
      }
      await reload();
      return { added, updated };
    }, 'Settlement report imported');
    setImporting(false);
  };

  return (
    <div>
      <PageHeader
        title="Gateway reconciliation"
        description="Each paid online order against the payment gateway’s settlement report. Import the report (CSV with payment_id, amount, fee, tax, utr, settled_at) to match them."
        actions={
          <span className="flex flex-wrap gap-2">
            {can('finance:export') && (
              <Btn
                size="sm"
                onClick={() =>
                  run(() =>
                    apiDownload(
                      `/admin/finance-ops/reconciliation${qs({ ...filters, format: 'csv' })}`,
                      'gateway-reconciliation.csv',
                    ),
                  )
                }
              >
                Export CSV
              </Btn>
            )}
            {can('finance:edit') && (
              <label className="inline-flex h-9 cursor-pointer items-center rounded-lg bg-teal px-3 text-sm font-semibold text-white hover:opacity-90">
                {importing ? 'Importing…' : 'Import settlement report'}
                <input
                  type="file"
                  accept=".csv,text/csv"
                  className="sr-only"
                  disabled={importing}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (file) void upload(file);
                  }}
                />
              </label>
            )}
          </span>
        }
      />
      <Toolbar>
        <TextField
          label="From"
          type="date"
          value={filters.from}
          max={filters.to}
          onChange={(e) => setFilters({ from: e.target.value, page: '1' })}
        />
        <TextField
          label="To"
          type="date"
          value={filters.to}
          min={filters.from}
          max={todayIst()}
          onChange={(e) => setFilters({ to: e.target.value, page: '1' })}
        />
        <FilterSelect
          label="Show"
          value={filters.view === 'all' ? '' : filters.view}
          onChange={(view) => setFilters({ view: view || 'all', page: '1' })}
          options={[
            { value: 'matched', label: 'Matched' },
            { value: 'mismatch', label: 'Amount differs' },
            { value: 'not_settled', label: 'Not settled' },
            { value: 'unknown', label: 'No matching order' },
          ]}
        />
      </Toolbar>
      {error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !data ? (
        <Loading />
      ) : (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-5">
            <Stat
              label="Online payments"
              value={count(data.summary.payments)}
              hint={moneyWhole(data.summary.expectedPaise)}
            />
            <Stat label="Matched" value={count(data.summary.matched)} />
            <Stat
              label="Amount differs"
              value={count(data.summary.mismatch)}
              tone={data.summary.mismatch ? 'alert' : 'default'}
            />
            <Stat
              label="Not settled after 3 days"
              value={count(data.summary.notSettled)}
              tone={data.summary.notSettled ? 'alert' : 'default'}
            />
            <Stat label="Gateway fees and tax" value={moneyWhole(data.summary.feesPaise)} />
          </div>
          <p className="mb-3 text-sm text-slate-600">
            {data.summary.lastImport
              ? `Last import ${dateTime(data.summary.lastImport.importedAt)}${data.summary.lastImport.batchName ? ` (${data.summary.lastImport.batchName})` : ''}.`
              : 'No settlement report imported yet.'}{' '}
            {data.summary.unknown > 0 &&
              `${data.summary.unknown} settled payments have no matching order.`}
          </p>
          <DataTable
            caption="Reconciliation"
            rows={data.items}
            rowKey={(r) => `${r.paymentId}-${r.orderId}`}
            empty={<EmptyState title="Nothing to show" />}
            columns={[
              {
                key: 'o',
                header: 'Order',
                primary: true,
                cell: (r) =>
                  r.orderId ? (
                    <Link
                      href={`/orders/${r.orderId}`}
                      className="font-medium text-navy hover:underline"
                    >
                      {r.orderNumber}
                    </Link>
                  ) : (
                    <span className="text-slate-500">—</span>
                  ),
              },
              {
                key: 'p',
                header: 'Payment ID',
                cell: (r) => <code className="text-xs">{r.paymentId ?? '—'}</code>,
                hideOnMobile: true,
              },
              {
                key: 'e',
                header: 'Charged',
                cell: (r) => (r.expectedPaise === null ? '—' : money(r.expectedPaise)),
                align: 'end',
              },
              {
                key: 's',
                header: 'Settled',
                cell: (r) => (r.settledAmountPaise === null ? '—' : money(r.settledAmountPaise)),
                align: 'end',
              },
              {
                key: 'd',
                header: 'Difference',
                align: 'end',
                cell: (r) =>
                  r.differencePaise ? (
                    <span className="font-medium text-red-600">{money(r.differencePaise)}</span>
                  ) : (
                    '—'
                  ),
              },
              {
                key: 'f',
                header: 'Fee + tax',
                cell: (r) =>
                  r.feePaise === null ? '—' : money((r.feePaise ?? 0) + (r.taxPaise ?? 0)),
                align: 'end',
                hideOnMobile: true,
              },
              { key: 'u', header: 'UTR', cell: (r) => r.utr ?? '—', hideOnMobile: true },
              {
                key: 'st',
                header: 'Status',
                cell: (r) => (
                  <Badge tone={RECON_LABEL[r.status].tone}>{RECON_LABEL[r.status].label}</Badge>
                ),
              },
            ]}
          />
          <Pagination
            page={data.page}
            totalPages={data.totalPages}
            total={data.total}
            onPage={(page) => setFilters({ page: String(page) })}
          />
        </>
      )}
    </div>
  );
}

/* Platform invoices */

interface InvoiceRow {
  id: string;
  invoiceNumber: string;
  period: string;
  lines: Array<{ label: string; amountPaise: number }>;
  subtotalPaise: number;
  gstPaise: number;
  totalPaise: number;
  status: 'ISSUED' | 'PAID' | 'VOID';
  issuedAt: string;
  dueOn: string;
  paidAt: string | null;
  paymentReference: string | null;
  voidReason: string | null;
  organization: OrgRef & { gstin: string | null; legalName: string | null; orgType: string };
}

const thisMonth = () => todayIst().slice(0, 7);
const lastMonth = () => {
  const [y, m] = thisMonth().split('-').map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
};

/** Platform invoices to brands and partners (panel design page 3, Finance). */
export function BrandInvoicesPage() {
  const { can } = useAuth();
  const run = useAction();
  const [filters, setFilters] = useQueryState({ q: '', period: '', status: '', page: '1' });
  const { data, error, reload } = useApi<
    PageOf<InvoiceRow> & { totals: Record<string, { count: number; totalPaise: number }> }
  >(`/admin/finance-ops/invoices${qs({ ...filters, pageSize: 25 })}`);
  const [generating, setGenerating] = useState<string | null>(null);
  const [view, setView] = useState<InvoiceRow | null>(null);
  const [paying, setPaying] = useState<InvoiceRow | null>(null);
  const [voiding, setVoiding] = useState<InvoiceRow | null>(null);
  return (
    <div>
      <PageHeader
        title="Platform invoices to brands"
        description="Trustlon’s monthly invoices to brands and partners: the plan fee and, for partners, the marketplace commission, with 18% GST."
        actions={
          <span className="flex flex-wrap gap-2">
            {can('finance:export') && (
              <Btn
                size="sm"
                onClick={() =>
                  run(() =>
                    apiDownload(
                      `/admin/finance-ops/invoices${qs({ ...filters, format: 'csv' })}`,
                      'platform-invoices.csv',
                    ),
                  )
                }
              >
                Export CSV
              </Btn>
            )}
            {can('finance:edit') && (
              <Btn tone="primary" size="sm" onClick={() => setGenerating(lastMonth())}>
                Issue invoices for a month
              </Btn>
            )}
          </span>
        }
      />
      {data && (
        <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Stat
            label="Unpaid"
            value={moneyWhole(data.totals.ISSUED?.totalPaise ?? 0)}
            hint={`${count(data.totals.ISSUED?.count)} invoices`}
          />
          <Stat
            label="Paid"
            value={moneyWhole(data.totals.PAID?.totalPaise ?? 0)}
            hint={`${count(data.totals.PAID?.count)} invoices`}
          />
          <Stat label="Void" value={count(data.totals.VOID?.count)} />
        </div>
      )}
      <Toolbar>
        <SearchInput
          label="Search invoices"
          placeholder="Invoice, name or Trustlon ID"
          value={filters.q}
          onChange={(q) => setFilters({ q, page: '1' })}
        />
        <TextField
          label="Month"
          type="month"
          value={filters.period}
          max={thisMonth()}
          onChange={(e) => setFilters({ period: e.target.value, page: '1' })}
        />
        <FilterSelect
          label="Status"
          value={filters.status}
          onChange={(status) => setFilters({ status, page: '1' })}
          options={[
            { value: 'ISSUED', label: 'Unpaid' },
            { value: 'PAID', label: 'Paid' },
            { value: 'VOID', label: 'Void' },
          ]}
        />
      </Toolbar>
      {error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !data ? (
        <Loading />
      ) : (
        <>
          <DataTable
            caption="Platform invoices"
            rows={data.items}
            rowKey={(r) => r.id}
            empty={
              <EmptyState
                title="No invoices yet"
                body="Issue a month’s invoices with the button above."
              />
            }
            columns={[
              {
                key: 'n',
                header: 'Invoice',
                primary: true,
                cell: (r) => (
                  <button
                    type="button"
                    className="font-mono text-xs font-medium text-teal-600 hover:underline"
                    onClick={() => setView(r)}
                  >
                    {r.invoiceNumber}
                  </button>
                ),
              },
              { key: 'o', header: 'Billed to', cell: (r) => <OrgCell org={r.organization} /> },
              { key: 'p', header: 'Month', cell: (r) => r.period },
              { key: 't', header: 'Total', cell: (r) => money(r.totalPaise), align: 'end' },
              { key: 'd', header: 'Due', cell: (r) => date(r.dueOn), hideOnMobile: true },
              {
                key: 's',
                header: 'Status',
                cell: (r) =>
                  r.status === 'ISSUED' ? (
                    <Badge tone={new Date(r.dueOn) < new Date() ? 'danger' : 'warning'}>
                      {new Date(r.dueOn) < new Date() ? 'Overdue' : 'Unpaid'}
                    </Badge>
                  ) : (
                    <StatusBadge value={r.status} />
                  ),
              },
              {
                key: 'x',
                header: '',
                cell: (r) =>
                  r.status === 'ISSUED' &&
                  can('finance:edit') && (
                    <span className="flex gap-1.5">
                      <Btn size="sm" onClick={() => setPaying(r)}>
                        Mark paid
                      </Btn>
                      <Btn size="sm" tone="ghost" onClick={() => setVoiding(r)}>
                        Void
                      </Btn>
                    </span>
                  ),
              },
            ]}
          />
          <Pagination
            page={data.page}
            totalPages={data.totalPages}
            total={data.total}
            onPage={(page) => setFilters({ page: String(page) })}
          />
        </>
      )}
      <Dialog
        open={generating !== null}
        title="Issue invoices for a month"
        onClose={() => setGenerating(null)}
      >
        {generating !== null && (
          <div className="space-y-4">
            <TextField
              label="Month"
              type="month"
              value={generating}
              max={thisMonth()}
              onChange={(e) => setGenerating(e.target.value)}
            />
            <p className="text-sm text-slate-600">
              Every brand and partner with a plan gets the plan fee; partners also get that month’s
              commission. Organizations that already have an invoice for the month are skipped.
            </p>
            <Actions>
              <Btn onClick={() => setGenerating(null)}>Cancel</Btn>
              <Btn
                tone="primary"
                disabled={!/^\d{4}-\d{2}$/.test(generating)}
                onClick={async () => {
                  const result = await run(() =>
                    apiFetch<{ created: number; skipped: number }>(
                      '/admin/finance-ops/invoices/generate',
                      {
                        method: 'POST',
                        body: { period: generating },
                      },
                    ),
                  );
                  if (result) {
                    setGenerating(null);
                    setFilters({ period: generating, page: '1' });
                    window.setTimeout(() => void reload(), 0);
                  }
                }}
              >
                Issue invoices
              </Btn>
            </Actions>
          </div>
        )}
      </Dialog>
      <Dialog
        open={Boolean(view)}
        title={view ? `Invoice ${view.invoiceNumber}` : ''}
        onClose={() => setView(null)}
      >
        {view && (
          <div className="space-y-4 text-sm">
            <KeyValues
              items={[
                [
                  'Billed to',
                  `${view.organization.legalName ?? view.organization.name} · ${view.organization.trustlonId}`,
                ],
                ['GSTIN', view.organization.gstin ?? '—'],
                ['Month', view.period],
                ['Issued', date(view.issuedAt)],
                ['Due', date(view.dueOn)],
                [
                  'Status',
                  view.status === 'PAID'
                    ? `Paid ${date(view.paidAt)} · ${view.paymentReference}`
                    : view.status === 'VOID'
                      ? `Void: ${view.voidReason}`
                      : 'Unpaid',
                ],
              ]}
            />
            <table className="w-full">
              <caption className="sr-only">Invoice lines</caption>
              <tbody className="divide-y divide-slate-100">
                {view.lines.map((l) => (
                  <tr key={l.label}>
                    <td className="py-1.5">{l.label}</td>
                    <td className="py-1.5 text-end">{money(l.amountPaise)}</td>
                  </tr>
                ))}
                <tr>
                  <td className="py-1.5 text-slate-600">GST 18%</td>
                  <td className="py-1.5 text-end">{money(view.gstPaise)}</td>
                </tr>
                <tr className="font-semibold">
                  <td className="py-1.5">Total</td>
                  <td className="py-1.5 text-end">{money(view.totalPaise)}</td>
                </tr>
              </tbody>
            </table>
            <Actions>
              <Btn onClick={() => window.print()}>Print</Btn>
              <Btn tone="primary" onClick={() => setView(null)}>
                Close
              </Btn>
            </Actions>
          </div>
        )}
      </Dialog>
      <ReasonDialog
        open={Boolean(paying)}
        title={paying ? `Mark ${paying.invoiceNumber} as paid` : ''}
        confirmLabel="Mark paid"
        reasonLabel="Payment reference (UTR)"
        onClose={() => setPaying(null)}
        onConfirm={async (reference) => {
          if (!paying) return;
          const ok = await run(
            () =>
              apiFetch(`/admin/finance-ops/invoices/${paying.id}/paid`, {
                method: 'POST',
                body: { reference },
              }),
            'Invoice marked as paid',
          );
          if (ok) {
            setPaying(null);
            await reload();
          }
        }}
      />
      <ReasonDialog
        open={Boolean(voiding)}
        title={voiding ? `Void ${voiding.invoiceNumber}` : ''}
        description="You can issue the month again for this organization after voiding."
        confirmLabel="Void invoice"
        tone="danger"
        onClose={() => setVoiding(null)}
        onConfirm={async (reason) => {
          if (!voiding) return;
          const ok = await run(
            () =>
              apiFetch(`/admin/finance-ops/invoices/${voiding.id}/void`, {
                method: 'POST',
                body: { reason },
              }),
            'Invoice voided',
          );
          if (ok) {
            setVoiding(null);
            await reload();
          }
        }}
      />
    </div>
  );
}

/* Support tickets */

interface TicketRow {
  id: string;
  ticketNumber: string;
  subject: string;
  category: string;
  status: string;
  customer: { id: string; fullName: string; email: string | null; mobile: string | null };
  order: { id: string; orderNumber: string } | null;
  messages: number;
  lastFrom: 'CUSTOMER' | 'AGENT' | 'SYSTEM' | null;
  lastMessageAt: string;
  createdAt: string;
}

interface TicketDetail {
  id: string;
  ticketNumber: string;
  subject: string;
  category: string;
  status: string;
  createdAt: string;
  user: { id: string; fullName: string; email: string | null; mobile: string | null };
  order: { id: string; orderNumber: string; totalPaise: number; placedAt: string } | null;
  messages: Array<{
    id: string;
    authorType: 'CUSTOMER' | 'AGENT' | 'SYSTEM';
    authorName: string;
    body: string;
    createdAt: string;
    attachments: Array<{ id: string; fileName: string }>;
  }>;
}

const TICKET_STATUSES = [
  { value: 'OPEN', label: 'Open' },
  { value: 'IN_PROGRESS', label: 'In progress' },
  { value: 'AWAITING_CUSTOMER', label: 'Waiting for customer' },
  { value: 'RESOLVED', label: 'Resolved' },
  { value: 'CLOSED', label: 'Closed' },
];

const CATEGORIES = [
  'ORDER',
  'DELIVERY',
  'RETURN_REFUND',
  'PAYMENT',
  'PRODUCT',
  'ACCOUNT',
  'OTHER',
].map((value) => ({
  value,
  label: humanize(value),
}));

/** All tickets (panel design page 3, Support and disputes). */
export function TicketsPage() {
  const [filters, setFilters] = useQueryState({
    q: '',
    status: '',
    category: '',
    state: 'open',
    page: '1',
  });
  const { data, error, reload } = useApi<PageOf<TicketRow> & { totals: Record<string, number> }>(
    `/admin/tickets${qs({ ...filters, state: !filters.status && filters.state === 'open' ? 'open' : undefined, pageSize: 25 })}`,
  );
  return (
    <div>
      <PageHeader
        title="All tickets"
        description="Every customer support ticket. Open one to read the conversation and reply."
      />
      {data && (
        <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat
            label="Open"
            value={count(data.totals.OPEN)}
            tone={data.totals.OPEN ? 'alert' : 'default'}
          />
          <Stat label="In progress" value={count(data.totals.IN_PROGRESS)} />
          <Stat label="Waiting for customer" value={count(data.totals.AWAITING_CUSTOMER)} />
          <Stat label="Resolved" value={count(data.totals.RESOLVED)} />
        </div>
      )}
      <Toolbar>
        <SearchInput
          label="Search tickets"
          placeholder="Ticket, subject, customer or order"
          value={filters.q}
          onChange={(q) => setFilters({ q, page: '1' })}
        />
        <FilterSelect
          label="Status"
          value={filters.status || (filters.state === 'open' ? 'OPEN_ALL' : '')}
          onChange={(v) =>
            v === 'OPEN_ALL'
              ? setFilters({ status: '', state: 'open', page: '1' })
              : setFilters({ status: v, state: v ? '' : 'all', page: '1' })
          }
          options={[{ value: 'OPEN_ALL', label: 'Not resolved yet' }, ...TICKET_STATUSES]}
        />
        <FilterSelect
          label="Topic"
          value={filters.category}
          onChange={(category) => setFilters({ category, page: '1' })}
          options={CATEGORIES}
        />
      </Toolbar>
      {error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !data ? (
        <Loading />
      ) : (
        <>
          <DataTable
            caption="Tickets"
            rows={data.items}
            rowKey={(t) => t.id}
            rowHref={(t) => `/support/tickets/${t.id}`}
            empty={<EmptyState title="No tickets" />}
            columns={[
              {
                key: 't',
                header: 'Ticket',
                primary: true,
                cell: (t) => (
                  <span>
                    <span className="font-medium text-navy">{t.subject}</span>
                    <span className="block text-xs text-slate-500">
                      {t.ticketNumber} · {humanize(t.category)}
                    </span>
                  </span>
                ),
              },
              { key: 'c', header: 'Customer', cell: (t) => t.customer.fullName },
              {
                key: 'o',
                header: 'Order',
                cell: (t) => t.order?.orderNumber ?? '—',
                hideOnMobile: true,
              },
              {
                key: 'l',
                header: 'Last message',
                cell: (t) => (
                  <span>
                    {dateTime(t.lastMessageAt)}
                    {t.lastFrom === 'CUSTOMER' && (
                      <Badge tone="warning" className="ms-1.5">
                        Customer replied
                      </Badge>
                    )}
                  </span>
                ),
              },
              { key: 's', header: 'Status', cell: (t) => <StatusBadge value={t.status} /> },
            ]}
          />
          <Pagination
            page={data.page}
            totalPages={data.totalPages}
            total={data.total}
            onPage={(page) => setFilters({ page: String(page) })}
          />
        </>
      )}
    </div>
  );
}

/** One ticket: the conversation, a reply box and the status. */
export function TicketDetailPage({ id }: { id: string }) {
  const { can } = useAuth();
  const run = useAction();
  const { data, error, reload, setData } = useApi<TicketDetail>(`/admin/tickets/${id}`);
  const [reply, setReply] = useState('');
  const [after, setAfter] = useState('AWAITING_CUSTOMER');
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return <Loading />;
  const editable = can('customers:edit');
  return (
    <div>
      <PageHeader
        back={{ href: '/support/tickets', label: 'All tickets' }}
        title={data.subject}
        description={`${data.ticketNumber} · ${humanize(data.category)} · opened ${dateTime(data.createdAt)}`}
        meta={<StatusBadge value={data.status} />}
      />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[2fr_1fr]">
        <Card title="Conversation">
          <ol className="space-y-3">
            {data.messages.map((m) => (
              <li
                key={m.id}
                className={
                  m.authorType === 'CUSTOMER'
                    ? 'me-8 rounded-lg bg-slate-50 p-3'
                    : m.authorType === 'AGENT'
                      ? 'ms-8 rounded-lg bg-teal-50 p-3'
                      : 'rounded-lg border border-dashed border-slate-200 p-3 text-slate-600'
                }
              >
                <p className="mb-1 text-xs font-medium text-slate-500">
                  {m.authorName} · {dateTime(m.createdAt)}
                </p>
                <p className="whitespace-pre-wrap text-sm text-navy">{m.body}</p>
                {m.attachments.length > 0 && (
                  <p className="mt-1 text-xs text-slate-500">
                    Attached: {m.attachments.map((a) => a.fileName).join(', ')}
                  </p>
                )}
              </li>
            ))}
          </ol>
          {editable && data.status !== 'CLOSED' && (
            <form
              className="mt-4 space-y-3 border-t border-slate-100 pt-4"
              onSubmit={async (e) => {
                e.preventDefault();
                const result = await run(
                  () =>
                    apiFetch<TicketDetail>(`/admin/tickets/${id}/reply`, {
                      method: 'POST',
                      body: { message: reply, status: after },
                    }),
                  'Reply sent',
                );
                if (result) {
                  setData(result);
                  setReply('');
                }
              }}
            >
              <TextArea
                label="Reply to the customer"
                value={reply}
                onChange={setReply}
                rows={4}
                maxLength={4000}
              />
              <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
                <ListSelect
                  label="Then"
                  value={after}
                  onChange={setAfter}
                  options={[
                    { value: 'AWAITING_CUSTOMER', label: 'Wait for the customer' },
                    { value: 'IN_PROGRESS', label: 'Keep in progress' },
                    { value: 'RESOLVED', label: 'Mark resolved' },
                  ]}
                />
                <Btn tone="primary" type="submit" disabled={reply.trim().length < 2}>
                  Send reply
                </Btn>
              </div>
            </form>
          )}
        </Card>
        <div className="space-y-4">
          <Card title="Customer">
            <KeyValues
              columns={1}
              items={[
                [
                  'Name',
                  <Link
                    key="n"
                    href={`/customers/${data.user.id}`}
                    className="text-teal-600 hover:underline"
                  >
                    {data.user.fullName}
                  </Link>,
                ],
                ['Email', data.user.email ?? '—'],
                ['Mobile', data.user.mobile ?? '—'],
                [
                  'Order',
                  data.order ? (
                    <Link
                      key="o"
                      href={`/orders/${data.order.id}`}
                      className="text-teal-600 hover:underline"
                    >
                      {data.order.orderNumber} · {money(data.order.totalPaise)}
                    </Link>
                  ) : (
                    '—'
                  ),
                ],
              ]}
            />
          </Card>
          {editable && (
            <Card title="Status">
              <ListSelect
                label="Ticket status"
                value={data.status}
                onChange={(status) =>
                  run(
                    async () =>
                      setData(
                        await apiFetch<TicketDetail>(`/admin/tickets/${id}/status`, {
                          method: 'POST',
                          body: { status },
                        }),
                      ),
                    'Status changed',
                  )
                }
                options={TICKET_STATUSES}
              />
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
