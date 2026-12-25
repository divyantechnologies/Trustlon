'use client';

import { useState } from 'react';
import {
  Badge,
  Btn,
  Card,
  type Column,
  DataTable,
  EmptyState,
  ErrorState,
  FilterSelect,
  Loading,
  PageHeader,
  Pagination,
  ReasonDialog,
  SearchInput,
  Stat,
  StatusBadge,
  Tabs,
  Toolbar,
  useAction,
} from '@/components/ui';
import { TextField } from '@/design-system';
import { cn } from '@/design-system/utils/cn';
import { useAuth } from '@/features/auth/auth-provider';
import { count, date, dateTime, money } from '@/lib/format';
import { qs } from '@/lib/http';
import { useApi, useQueryState } from '@/lib/use-api';
import { ProductCodes, ProductSearch, type SearchBy } from '@/components/ProductSearch';
import {
  BADGE_LABELS,
  type BadgeKey,
  type BadgeOverview,
  type BadgeStatus,
  type CodOverview,
  type CodRow,
  type CodStatus,
  type Courier,
  fulfilmentApi,
  SHIPMENT_LABELS,
} from './api';
import { BadgeStatusChip } from './StockPages';
import { useWarehouse, WarehousePicker } from './warehouse';

/* Badges */

/** Fulfilment badges: which products show which badge, and which ones lapsed and why. */
export function BadgesPage() {
  const { can } = useAuth();
  const run = useAction();
  const [query, setQuery] = useQueryState({ badge: '', status: '', q: '', by: 'all', page: '1' });
  const [busy, setBusy] = useState(false);
  const { data, error, loading, reload } = useApi<BadgeOverview>(
    `/admin/logistics/badges${qs({ ...query, by: query.q ? query.by : '' })}`,
  );
  const keys = Object.keys(BADGE_LABELS) as BadgeKey[];
  const columns: Array<Column<BadgeOverview['items'][number]>> = [
    {
      key: 'p',
      header: 'Product',
      primary: true,
      cell: (r) => (
        <span className="block min-w-48">
          {r.productName}
          <ProductCodes brand={r.brand} sku={r.sku} tuin={r.tuin} />
        </span>
      ),
    },
    ...keys
      .filter((k) => !query.badge || query.badge === k)
      .map(
        (k): Column<BadgeOverview['items'][number]> => ({
          key: k,
          header: BADGE_LABELS[k],
          cell: (r) => {
            const b = r.badges.find((x) => x.badge === k);
            if (!b) return <span className="text-xs text-slate-400">—</span>;
            return (
              <span className="block max-w-48" title={b.reason}>
                <BadgeStatusChip status={b.status} />
                <span className="mt-1 block text-xs text-slate-500">
                  {b.status === 'ACTIVE' && b.validUntil ? `Until ${date(b.validUntil)}` : b.status === 'EXPIRED' && b.expiredAt ? `Since ${date(b.expiredAt)}` : ''}
                </span>
                {b.status !== 'ACTIVE' && <span className="block truncate text-xs text-slate-500">{b.reason}</span>}
              </span>
            );
          },
        }),
      ),
  ];
  return (
    <>
      <PageHeader
        title="Badges"
        description="Fulfilment badges show on products in the store while their rule holds. They are checked after every stock change and every 10 minutes; when a rule stops holding, the badge expires."
        actions={
          can('logistics:edit') && (
            <Btn
              tone="primary"
              loading={busy}
              onClick={async () => {
                setBusy(true);
                const r = await run(fulfilmentApi.refresh, 'Badges checked');
                setBusy(false);
                if (r) void reload();
              }}
            >
              Check all now
            </Btn>
          )
        }
      />
      {error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : loading && !data ? (
        <Loading />
      ) : data ? (
        <div className="space-y-6">
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-5">
            {data.definitions.map((d) => (
              <button
                key={d.badge}
                type="button"
                onClick={() => setQuery({ badge: query.badge === d.badge ? '' : d.badge, page: '1' })}
                aria-pressed={query.badge === d.badge}
                className={cn(
                  'rounded-lg border bg-white p-4 text-start transition hover:border-teal',
                  query.badge === d.badge ? 'border-teal ring-2 ring-teal/20' : 'border-slate-200',
                )}
              >
                <p className="font-semibold text-navy">{d.label}</p>
                <p className="mt-1 text-xs text-slate-500">{d.rule}</p>
                <p className="mt-3 flex flex-wrap gap-1.5">
                  <Badge tone="success">{count(d.active)} applicable</Badge>
                  {d.expired > 0 && <Badge tone="danger">{count(d.expired)} expired</Badge>}
                  <Badge>{count(d.notApplicable)} not applicable</Badge>
                </p>
              </button>
            ))}
          </div>
          <Toolbar>
            <ProductSearch
              value={query.q}
              by={(query.by || 'all') as SearchBy}
              onChange={({ q, by }) => setQuery({ q, by, page: '1' })}
            />
            <FilterSelect
              label="Status"
              value={query.status as BadgeStatus | ''}
              onChange={(status) => setQuery({ status, page: '1' })}
              options={[
                { value: 'ACTIVE', label: 'Applicable' },
                { value: 'EXPIRED', label: 'Expired' },
                { value: 'NOT_APPLICABLE', label: 'Not applicable' },
              ]}
            />
          </Toolbar>
          <DataTable
            caption="Badges by product"
            columns={columns}
            rows={data.items}
            rowKey={(r) => r.productId}
            rowHref={(r) => `/inventory/products/${r.productId}`}
            empty={<EmptyState title="No products here" body="Badges are worked out for products of brands with a Trustlon warehouse." />}
          />
          <Pagination page={data.page} totalPages={data.totalPages} total={data.total} onPage={(page) => setQuery({ page: String(page) })} />
        </div>
      ) : null}
    </>
  );
}

/* Cash on delivery */

const COD_TABS: Array<{ key: CodStatus; label: string }> = [
  { key: 'PENDING', label: 'To collect' },
  { key: 'COLLECTED', label: 'With courier or rider' },
  { key: 'REMITTED', label: 'Remitted' },
];

/** Cash on delivery: from the door to Trustlon's bank. Prepaid orders never appear here. */
export function CodPage() {
  const { can } = useAuth();
  const { warehouseId } = useWarehouse();
  const [query, setQuery] = useQueryState({ status: 'COLLECTED', courierId: '', q: '', page: '1' });
  const [chosen, setChosen] = useState<string[]>([]);
  const [remitting, setRemitting] = useState(false);
  const [ref, setRef] = useState('');
  const { data: couriers } = useApi<Courier[]>('/admin/logistics/couriers');
  const { data, error, loading, reload } = useApi<CodOverview>(`/admin/logistics/cod${qs({ warehouseId, ...query })}`);
  const editable = can('shipments:edit') && query.status === 'COLLECTED';
  const chosenTotal = (data?.items ?? []).filter((r) => chosen.includes(r.id)).reduce((t, r) => t + r.codPaise, 0);

  const columns: Array<Column<CodRow>> = [
    ...(editable
      ? [
          {
            key: 'pick',
            header: '',
            cell: (r: CodRow) => (
              <input
                type="checkbox"
                aria-label={`Choose ${r.awb ?? r.shipmentNumber}`}
                className="h-4 w-4 accent-navy"
                checked={chosen.includes(r.id)}
                onChange={() => setChosen((c) => (c.includes(r.id) ? c.filter((x) => x !== r.id) : [...c, r.id]))}
              />
            ),
          },
        ]
      : []),
    {
      key: 'awb',
      header: 'Shipment',
      primary: true,
      cell: (r) => (
        <a href={`/shipments/${r.id}`} className="font-medium text-navy hover:text-teal-600 hover:underline">
          {r.awb && r.awb !== r.shipmentNumber ? r.awb : r.shipmentNumber}
          <span className="block text-xs font-normal text-slate-500">
            {r.sourceType === 'MCF' ? 'Channel order' : 'Order'} {r.sourceNumber}
          </span>
        </a>
      ),
    },
    { key: 'carrier', header: 'Collected by', cell: (r) => r.carrier },
    { key: 'amount', header: 'Cash', align: 'end', cell: (r) => <span className="font-semibold tabular-nums">{money(r.codPaise)}</span> },
    {
      key: 'when',
      header: query.status === 'REMITTED' ? 'Remitted' : query.status === 'COLLECTED' ? 'Collected' : 'Shipment',
      cell: (r) =>
        query.status === 'REMITTED' ? (
          <span>
            {r.codRemittedAt ? date(r.codRemittedAt) : '—'}
            <span className="block text-xs text-slate-500">Ref {r.codRemittanceRef}</span>
          </span>
        ) : query.status === 'COLLECTED' ? (
          <span className={cn((r.ageDays ?? 0) > 7 && 'font-medium text-amber-700')}>
            {r.codCollectedAt ? dateTime(r.codCollectedAt) : '—'}
            {r.ageDays !== null && <span className="block text-xs">{r.ageDays} days with them</span>}
          </span>
        ) : (
          <StatusBadge value={r.status} label={SHIPMENT_LABELS[r.status]} />
        ),
    },
  ];

  return (
    <>
      <PageHeader
        title="COD and payments"
        description="Prepaid orders are paid online at checkout. Cash-on-delivery orders are tracked here from the door until the courier or rider pays the cash to Trustlon."
        actions={<WarehousePicker />}
      />
      {error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : loading && !data ? (
        <Loading />
      ) : data ? (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Prepaid (online), 30 days" value={money(data.summary.prepaid30.paise)} hint={`${count(data.summary.prepaid30.count)} shipments, nothing to collect`} />
            <Stat label="COD to collect" value={money(data.summary.toCollect.paise)} hint={`${count(data.summary.toCollect.count)} on the way`} />
            <Stat
              label="With couriers and riders"
              value={money(data.summary.withCarrier.paise)}
              hint={`${count(data.summary.withCarrier.count)} delivered, not paid to us yet`}
              tone={data.summary.withCarrier.count ? 'alert' : 'default'}
            />
            <Stat label="Remitted to Trustlon" value={money(data.summary.remitted.paise)} hint={`${count(data.summary.remitted.count)} shipments`} />
          </div>
          {data.byCarrier.length > 0 && (
            <Card title="Who holds the cash" padded={false}>
              <DataTable
                caption="Cash by carrier"
                rows={data.byCarrier}
                rowKey={(c) => c.courierId}
                columns={[
                  { key: 'n', header: 'Courier or riders', primary: true, cell: (c) => c.name },
                  { key: 't', header: 'To collect', align: 'end', cell: (c) => `${money(c.toCollectPaise)} · ${c.toCollectCount}` },
                  { key: 'w', header: 'Collected, not remitted', align: 'end', cell: (c) => `${money(c.withCarrierPaise)} · ${c.withCarrierCount}` },
                  {
                    key: 'o',
                    header: 'Oldest',
                    align: 'end',
                    cell: (c) => (c.oldestDays === null ? '—' : <span className={c.oldestDays > 7 ? 'font-medium text-amber-700' : ''}>{c.oldestDays} days</span>),
                  },
                ]}
              />
            </Card>
          )}
          <Tabs
            label="Cash stage"
            value={query.status as CodStatus}
            onChange={(status) => {
              setQuery({ status, page: '1' });
              setChosen([]);
            }}
            tabs={COD_TABS.map((t) => ({
              ...t,
              count: t.key === 'PENDING' ? data.summary.toCollect.count : t.key === 'COLLECTED' ? data.summary.withCarrier.count : data.summary.remitted.count,
            }))}
          />
          <Toolbar>
            <SearchInput value={query.q} onChange={(q) => setQuery({ q, page: '1' })} placeholder="AWB, order or remittance reference" />
            <FilterSelect
              label="Carrier"
              value={query.courierId}
              onChange={(courierId) => setQuery({ courierId, page: '1' })}
              options={(couriers ?? []).map((c) => ({ value: c.id, label: c.name }))}
            />
            {editable && (
              <Btn tone="primary" disabled={!chosen.length} onClick={() => setRemitting(true)}>
                Mark {chosen.length || ''} remitted{chosen.length ? ` · ${money(chosenTotal)}` : ''}
              </Btn>
            )}
          </Toolbar>
          <DataTable
            caption="COD shipments"
            columns={columns}
            rows={data.items}
            rowKey={(r) => r.id}
            empty={<EmptyState title="Nothing here" />}
          />
          <Pagination page={data.page} totalPages={data.totalPages} total={data.total} onPage={(page) => setQuery({ page: String(page) })} />
        </div>
      ) : null}
      <ReasonDialog
        open={remitting}
        title={`Mark ${chosen.length} shipments remitted?`}
        description={`Total ${money(chosenTotal)}. Check the amount against the courier's remittance report or the bank statement first.`}
        confirmLabel="Mark remitted"
        reasonRequired={false}
        reasonLabel="Note (optional)"
        canConfirm={/^[A-Za-z0-9-/]{4,60}$/.test(ref)}
        onClose={() => setRemitting(false)}
        onConfirm={async () => {
          await fulfilmentApi.remit(chosen, ref);
          setChosen([]);
          setRef('');
          void reload();
        }}
      >
        <TextField label="UTR or remittance number" value={ref} maxLength={60} onChange={(e) => setRef(e.target.value.trim())} />
      </ReasonDialog>
    </>
  );
}
