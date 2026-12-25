'use client';

import { useEffect, useState } from 'react';
import {
  Badge,
  type BadgeTone,
  Btn,
  Card,
  type Column,
  DataTable,
  EmptyState,
  ErrorState,
  Loading,
  PageHeader,
  Pagination,
  Stat,
  StatusBadge,
  Toggle,
  useAction,
} from '@/components/ui';
import { Dialog, TextField } from '@/design-system';
import { ProductCodes, ProductSearch, type SearchBy } from '@/components/ProductSearch';
import { cn } from '@/design-system/utils/cn';
import { useAuth } from '@/features/auth/auth-provider';
import { ago, count, date, dateTime, humanize, money } from '@/lib/format';
import { qs } from '@/lib/http';
import { useApi } from '@/lib/use-api';
import {
  BADGE_LABELS,
  type BadgeKey,
  type BadgeState,
  fulfilmentApi,
  type Page,
  type StockProductDetail,
  type StockProductRow,
  type StockTotals,
} from './api';
import { useWarehouse } from './warehouse';

const DAY = 86_400_000;

type Filter = '' | 'out' | 'low' | 'hold' | 'expiring' | 'unsynced';
const FILTERS: Array<{ key: Filter; label: string }> = [
  { key: '', label: 'All products' },
  { key: 'out', label: 'Out of stock' },
  { key: 'low', label: 'Running low' },
  { key: 'hold', label: 'On hold' },
  { key: 'expiring', label: 'Expiring in 30 days' },
  { key: 'unsynced', label: 'Store stock differs' },
];

/** Short labels for the small badge chips in tables. */
const BADGE_SHORT: Record<BadgeKey, string> = {
  FULFILLED_BY_TRUSTLON: 'FBT',
  FAST_DELIVERY: 'Same day',
  COD_AVAILABLE: 'COD',
  FRESH_STOCK: 'Fresh',
  VERIFIED_AUTHENTIC: 'Authentic',
};

/** One bar showing where the units are: ready, set aside, held, on the dock. */
function StockBar({ ready, reserved, hold, dock }: { ready: number; reserved: number; hold: number; dock: number }) {
  const total = ready + reserved + hold + dock;
  if (!total) return <div className="h-2 rounded-full bg-slate-100" aria-hidden />;
  const part = (n: number, cls: string, label: string) =>
    n > 0 ? <span className={cn('h-full', cls)} style={{ width: `${(n / total) * 100}%` }} title={`${label}: ${n}`} /> : null;
  return (
    <div className="flex h-2 overflow-hidden rounded-full bg-slate-100" aria-hidden>
      {part(ready, 'bg-teal', 'Ready to sell')}
      {part(reserved, 'bg-navy', 'Reserved')}
      {part(hold, 'bg-amber-400', 'On hold')}
      {part(dock, 'bg-slate-300', 'On the dock')}
    </div>
  );
}

function Legend() {
  const item = (cls: string, label: string) => (
    <span className="inline-flex items-center gap-1.5">
      <span className={cn('h-2.5 w-2.5 rounded-full', cls)} />
      {label}
    </span>
  );
  return (
    <div className="flex flex-wrap gap-4 text-xs text-slate-600">
      {item('bg-teal', 'Ready to sell')}
      {item('bg-navy', 'Reserved for orders')}
      {item('bg-amber-400', 'On hold')}
      {item('bg-slate-300', 'On the receiving dock')}
    </div>
  );
}

function Expiry({ value }: { value: string | null }) {
  if (!value) return <span className="text-slate-400">—</span>;
  const days = Math.ceil((new Date(value).getTime() - Date.now()) / DAY);
  return (
    <span className={cn(days <= 30 ? 'font-medium text-amber-700' : 'text-slate-700', days <= 0 && 'text-red-700')}>
      {date(value)}
      <span className="block text-xs">{days <= 0 ? 'Expired' : `${days} days`}</span>
    </span>
  );
}

/** Inventory › Products: every product's stock, flow and store stock in one table. */
export function StockProductsView() {
  const { can } = useAuth();
  const run = useAction();
  const { warehouseId } = useWarehouse();
  const [filter, setFilter] = useState<Filter>('');
  const [search, setSearch] = useState<{ q: string; by: SearchBy }>({ q: '', by: 'all' });
  const { q, by } = search;
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState(false);
  const { data, error, loading, reload } = useApi<Page<StockProductRow> & { totals: StockTotals }>(
    `/admin/logistics/stock/products${qs({ warehouseId, filter, q, by: q ? by : '', page })}`,
  );
  useEffect(() => setPage(1), [warehouseId, filter, q, by]);

  const columns: Array<Column<StockProductRow>> = [
    {
      key: 'product',
      header: 'Product',
      primary: true,
      cell: (r) => (
        <span className="block min-w-48">
          <span className="block">{r.productName}</span>
          <ProductCodes brand={r.brand} sku={r.sku} tuin={r.tuin} />
          {r.pricePaise !== null && <span className="block text-xs font-normal text-slate-500">{money(r.pricePaise)}{r.seller ? ` · ${r.seller}` : ''}</span>}
        </span>
      ),
    },
    {
      key: 'stock',
      header: 'In warehouse',
      cell: (r) => (
        <span className="block min-w-32">
          <span className="flex justify-between text-xs text-slate-600">
            <span className="font-semibold tabular-nums text-navy">{count(r.onHand)} units</span>
            <span>{r.lots} lot{r.lots === 1 ? '' : 's'}</span>
          </span>
          <span className="mt-1 block">
            <StockBar ready={r.available - r.reserved > 0 ? r.available - r.reserved : 0} reserved={r.reserved} hold={r.onHold} dock={r.atDock} />
          </span>
        </span>
      ),
    },
    {
      key: 'ready',
      header: 'Ready to sell',
      align: 'end',
      cell: (r) => (
        <span className={cn('font-semibold tabular-nums', r.storeSellable === 0 ? 'text-red-700' : 'text-teal-600')}>
          {count(r.sellable)}
          {r.demand > 0 && <span className="block text-xs font-normal text-slate-500">{count(r.demand)} ordered</span>}
        </span>
      ),
    },
    { key: 'hold', header: 'On hold', align: 'end', hideOnMobile: true, cell: (r) => (r.onHold ? <span className="text-amber-700">{count(r.onHold)}</span> : '—') },
    { key: 'in', header: 'Coming in', align: 'end', hideOnMobile: true, cell: (r) => (r.inbound ? count(r.inbound) : '—') },
    {
      key: 'flow',
      header: '30 days',
      hideOnMobile: true,
      cell: (r) => (
        <span className="block min-w-28 whitespace-nowrap text-xs text-slate-600">
          <span className="block">In {count(r.received30)} · Out {count(r.shipped30)}</span>
          {r.returned30 > 0 && <span className="block">Returned {count(r.returned30)}</span>}
          {r.daysOfCover !== null && (
            <span className={cn('block', r.daysOfCover < 7 && 'font-medium text-amber-700')}>
              {r.daysOfCover > 365 ? 'Lasts over a year' : `Lasts ~${r.daysOfCover} days`}
            </span>
          )}
        </span>
      ),
    },
    {
      key: 'store',
      header: 'Store stock',
      align: 'end',
      cell: (r) => {
        const target = Math.max(0, r.storeSellable - r.safetyStock);
        return (
          <span>
            <span className="tabular-nums">{r.storeStock === null ? '—' : count(r.storeStock)}</span>
            <span className="block text-xs">
              {!r.syncEnabled ? (
                <span className="text-slate-500">Manual</span>
              ) : r.storeStock === target ? (
                <span className="text-teal-600">In sync</span>
              ) : (
                <span className="text-amber-700">Will be {target}</span>
              )}
            </span>
          </span>
        );
      },
    },
    { key: 'expiry', header: 'Soonest expiry', hideOnMobile: true, cell: (r) => <Expiry value={r.nearestExpiry} /> },
    {
      key: 'badges',
      header: 'Badges',
      cell: (r) =>
        r.badges.length ? (
          <span className="flex max-w-40 flex-wrap gap-1">
            {r.badges.map((b) => (
              <span key={b} title={BADGE_LABELS[b]} className="rounded bg-teal-50 px-1.5 py-0.5 text-[11px] font-medium text-teal-600">
                {BADGE_SHORT[b]}
              </span>
            ))}
          </span>
        ) : (
          <span className="text-xs text-slate-400">None</span>
        ),
    },
  ];

  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (loading && !data) return <Loading />;
  if (!data) return null;
  const t = data.totals;
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-8">
        <Stat label="Products" value={count(t.products)} />
        <Stat label="Units in warehouse" value={count(t.onHand)} />
        <Stat label="Ready to sell" value={count(t.sellable)} />
        <Stat label="Reserved for orders" value={count(t.reserved)} />
        <Stat label="On hold" value={count(t.onHold)} tone={t.onHold ? 'alert' : 'default'} />
        <Stat label="Coming in" value={count(t.inbound)} />
        <Stat label="Shipped in 30 days" value={count(t.shipped30)} />
        <Stat label="Out of stock" value={count(t.outOfStock)} hint={`${count(t.low)} running low`} tone={t.outOfStock ? 'alert' : 'default'} />
      </div>
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Show">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              type="button"
              onClick={() => setFilter(f.key)}
              aria-pressed={filter === f.key}
              className={cn(
                'h-8 rounded-full border px-3 text-xs font-medium transition',
                filter === f.key ? 'border-navy bg-navy text-white' : 'border-slate-300 bg-white text-navy hover:bg-slate-50',
              )}
            >
              {f.label}
            </button>
          ))}
        </div>
        <div className="flex flex-col gap-2 sm:flex-row">
          <ProductSearch value={q} by={by} onChange={setSearch} className="sm:w-96" />
          {can('logistics:edit') && (
            <Btn
              loading={busy}
              onClick={async () => {
                setBusy(true);
                const r = await run(fulfilmentApi.refresh, undefined);
                setBusy(false);
                if (r) void reload();
              }}
              title="Sync store stock and recheck badges now"
            >
              Refresh stock and badges
            </Btn>
          )}
        </div>
      </div>
      <Legend />
      <DataTable
        caption="Stock by product"
        columns={columns}
        rows={data.items}
        rowKey={(r) => r.productId}
        rowHref={(r) => `/inventory/products/${r.productId}`}
        empty={<EmptyState title="No products here" body="Products show once goods are received into a warehouse." />}
      />
      <Pagination page={data.page} totalPages={data.totalPages} total={data.total} onPage={setPage} />
    </div>
  );
}

const BADGE_TONE: Record<string, BadgeTone> = { ACTIVE: 'success', NOT_APPLICABLE: 'neutral', EXPIRED: 'danger' };
const BADGE_STATUS_LABEL: Record<string, string> = { ACTIVE: 'Applicable', NOT_APPLICABLE: 'Not applicable', EXPIRED: 'Expired' };

export function BadgeStatusChip({ status }: { status: string }) {
  return <Badge tone={BADGE_TONE[status] ?? 'neutral'}>{BADGE_STATUS_LABEL[status] ?? status}</Badge>;
}

export function BadgeLine({ b }: { b: BadgeState }) {
  return (
    <div className="flex flex-col gap-1 py-3 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0">
        <p className="font-medium text-navy">{b.label ?? BADGE_LABELS[b.badge]}</p>
        <p className="text-sm text-slate-600">{b.reason}</p>
        {b.rule && <p className="text-xs text-slate-500">Rule: {b.rule}</p>}
      </div>
      <div className="shrink-0 text-start sm:text-end">
        <BadgeStatusChip status={b.status} />
        <p className="mt-1 text-xs text-slate-500">
          {b.status === 'ACTIVE' && b.validUntil
            ? `Valid until ${date(b.validUntil)}`
            : b.status === 'ACTIVE' && b.activatedAt
              ? `Since ${date(b.activatedAt)}`
              : b.status === 'EXPIRED' && b.expiredAt
                ? `Expired ${date(b.expiredAt)}`
                : b.checkedAt
                  ? `Checked ${ago(b.checkedAt)}`
                  : ''}
        </p>
      </div>
    </div>
  );
}

const KIND_LABEL: Record<string, string> = {
  RECEIVE: 'Received',
  PUTAWAY: 'Put away',
  PICK: 'Picked',
  DISPATCH: 'Shipped',
  ADJUST: 'Adjusted',
  HOLD: 'Put on hold',
  RELEASE: 'Released',
  RETURN: 'Returned',
  MOVE: 'Moved',
  SCRAP: 'Scrapped',
};

/** One product: where it is, how it moved, what is waiting, store stock and badges. */
export function StockProductPage({ id }: { id: string }) {
  const { can } = useAuth();
  const run = useAction();
  const { data, error, loading, reload, setData } = useApi<StockProductDetail>(`/admin/logistics/stock/products/${id}`);
  const [sync, setSync] = useState(true);
  const [safety, setSafety] = useState('0');
  useEffect(() => {
    if (!data) return;
    setSync(data.sku?.syncEnabled ?? true);
    setSafety(String(data.sku?.safetyStock ?? 0));
  }, [data]);
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (loading && !data) return <Loading />;
  if (!data) return null;
  const s = data.stock;
  const p = data.product;
  const f = data.flow90;
  const target = s ? Math.max(0, s.sellable - (data.sku?.safetyStock ?? 0)) : 0;
  const steps: Array<[string, number, string]> = [
    ['Received', f.received, 'Goods receipts'],
    ['Shipped', f.shipped, 'Handed to couriers and riders'],
    ['Delivered', f.delivered, 'Confirmed at the door'],
    ['Returned', f.returned, 'Back from customers or RTO'],
  ];
  return (
    <>
      <PageHeader
        back={{ href: '/inventory', label: 'Inventory' }}
        title={p.name}
        description={[p.brand, p.seller ? `sold by ${p.seller}` : null, p.category, p.pricePaise !== null ? money(p.pricePaise) : null].filter(Boolean).join(' · ')}
        meta={
          <>
            {p.tuin && <Badge tone="navy">TUIN {p.tuin}</Badge>}
            <Badge tone={p.sku ? 'info' : 'warning'}>{p.sku ? `SKU ${p.sku}` : 'No SKU yet'}</Badge>
            {p.selfShip && <Badge tone="warning">Seller ships some orders (self-ship)</Badge>}
          </>
        }
        actions={can('logistics:edit') && p.slug ? <CodesButton id={id} sku={p.sku} onSaved={setData} /> : undefined}
      />
      <div className="space-y-6">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7">
          <Stat label="In warehouses" value={count(s?.onHand ?? 0)} />
          <Stat label="Ready to sell" value={count(s?.sellable ?? 0)} tone={s?.sellable ? 'default' : 'alert'} />
          <Stat label="Reserved on pick lists" value={count(s?.reserved ?? 0)} />
          <Stat label="Ordered, not picked" value={count(s?.demand ?? 0)} />
          <Stat label="On hold" value={count(s?.onHold ?? 0)} tone={s?.onHold ? 'alert' : 'default'} />
          <Stat label="On the dock" value={count(s?.atDock ?? 0)} />
          <Stat label="Coming in" value={count(s?.inbound ?? 0)} />
        </div>

        <Card title="Stock flow" description="Last 90 days, in units">
          <ol className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {steps.map(([label, n, hint], i) => (
              <li key={label} className="relative rounded-lg border border-slate-200 bg-slate-50 p-3">
                <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                  {i + 1}. {label}
                </p>
                <p className="mt-1 text-2xl font-semibold tabular-nums text-navy">{count(n)}</p>
                <p className="text-xs text-slate-500">{hint}</p>
              </li>
            ))}
          </ol>
          {f.adjusted !== 0 && <p className="mt-3 text-xs text-slate-500">Stock adjustments: {f.adjusted > 0 ? '+' : ''}{f.adjusted} units</p>}
        </Card>

        <div className="grid gap-6 lg:grid-cols-2">
          <Card title="Store stock" description="What customers can buy on Trustlon">
            <div className="flex items-end justify-between gap-4">
              <div>
                <p className="text-3xl font-semibold tabular-nums text-navy">{p.stock === null ? '—' : count(p.stock)}</p>
                <p className="text-sm text-slate-600">
                  {sync
                    ? p.stock === target
                      ? 'In step with the warehouse'
                      : `Becomes ${target} at the next sync`
                    : 'Set by the brand, not the warehouse'}
                </p>
                {data.sku?.lastSyncedAt && <p className="text-xs text-slate-500">Last synced {ago(data.sku.lastSyncedAt)}</p>}
              </div>
            </div>
            {can('logistics:edit') && (
              <form
                className="mt-4 space-y-3 border-t border-slate-100 pt-4"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const r = await run(() => fulfilmentApi.saveSku(id, sync, Number(safety) || 0), 'Saved');
                  if (r) setData(r);
                }}
              >
                <Toggle
                  label="Follow warehouse stock"
                  description="Store stock = ready to sell − safety stock, updated after every stock change."
                  checked={sync}
                  onChange={setSync}
                />
                <TextField
                  label="Safety stock (units kept back)"
                  inputMode="numeric"
                  value={safety}
                  maxLength={6}
                  onChange={(e) => setSafety(e.target.value.replace(/\D/g, ''))}
                />
                <Btn type="submit" tone="primary">
                  Save
                </Btn>
              </form>
            )}
          </Card>
          <Card title="Badges" description="Shown on the product in the store while applicable">
            <div className="divide-y divide-slate-100">
              {data.badges.map((b) => (
                <BadgeLine key={b.badge} b={b} />
              ))}
            </div>
          </Card>
        </div>

        <Card title="Where it is" padded={false}>
          <DataTable
            caption="Stock by warehouse"
            rows={data.warehouses}
            rowKey={(w) => w.id}
            columns={[
              { key: 'w', header: 'Warehouse', primary: true, cell: (w) => `${w.code} · ${w.name}` },
              { key: 'h', header: 'Units', align: 'end', cell: (w) => count(w.onHand) },
              { key: 'a', header: 'Pickable', align: 'end', cell: (w) => count(w.available) },
              { key: 'o', header: 'On hold', align: 'end', cell: (w) => (w.onHold ? count(w.onHold) : '—') },
            ]}
            empty={<p className="p-4 text-sm text-slate-500">Not in any warehouse right now.</p>}
          />
        </Card>

        <Card title="Lots" description="Pick from the top: soonest expiry first" padded={false}>
          <DataTable
            caption="Lots"
            rows={data.lots}
            rowKey={(l) => l.id}
            columns={[
              { key: 'l', header: 'Lot', primary: true, cell: (l) => <span className="font-mono text-xs">{l.lotCode}</span> },
              { key: 'b', header: 'Batch', cell: (l) => l.batch ?? '—' },
              { key: 'e', header: 'Expiry', cell: (l) => <Expiry value={l.expiryOn} /> },
              { key: 'w', header: 'Bin', cell: (l) => <span className="font-mono text-xs">{l.warehouse.code} / {l.bin.code}</span> },
              { key: 'q', header: 'Units', align: 'end', cell: (l) => count(l.quantity) },
              {
                key: 's',
                header: 'Status',
                cell: (l) => (
                  <span>
                    <StatusBadge value={l.status} />
                    {l.holdReason && <span className="mt-1 block text-xs text-slate-500">{l.holdReason}</span>}
                  </span>
                ),
              },
            ]}
            empty={<p className="p-4 text-sm text-slate-500">No stock.</p>}
          />
        </Card>

        {data.openPicks.length > 0 && (
          <Card title="Waiting to leave" padded={false}>
            <DataTable
              caption="Open pick lists"
              rows={data.openPicks}
              rowKey={(o) => o.id}
              rowHref={(o) => `/outbound/${o.id}`}
              columns={[
                { key: 'p', header: 'Pick list', primary: true, cell: (o) => o.pickNumber },
                { key: 'f', header: 'For', cell: (o) => `${o.sourceType === 'MCF' ? 'Channel order' : o.sourceType === 'PO' ? 'Purchase order' : 'Order'} ${o.sourceNumber}` },
                { key: 'q', header: 'Units', align: 'end', cell: (o) => `${o.pickedQty} / ${o.quantity}` },
                { key: 's', header: 'Status', cell: (o) => <StatusBadge value={o.status} /> },
              ]}
            />
          </Card>
        )}

        <Card title="Stock ledger" description="Every movement, newest first" padded={false}>
          <DataTable
            caption="Stock ledger"
            rows={data.ledger}
            rowKey={(m) => m.id}
            columns={[
              { key: 'when', header: 'When', primary: true, cell: (m) => dateTime(m.createdAt) },
              { key: 'k', header: 'What', cell: (m) => KIND_LABEL[m.kind] ?? humanize(m.kind) },
              {
                key: 'q',
                header: 'Units',
                align: 'end',
                cell: (m) => (
                  <span className={cn('tabular-nums', m.quantity < 0 ? 'text-red-700' : m.quantity > 0 ? 'text-navy' : 'text-slate-400')}>
                    {m.quantity > 0 && !['PUTAWAY', 'MOVE', 'DISPATCH'].includes(m.kind) ? '+' : ''}
                    {m.quantity || '—'}
                  </span>
                ),
              },
              { key: 'lot', header: 'Lot', hideOnMobile: true, cell: (m) => <span className="font-mono text-xs">{m.lotCode ?? '—'}</span> },
              {
                key: 'where',
                header: 'Bins',
                hideOnMobile: true,
                cell: (m) => [m.fromBin, m.toBin].filter(Boolean).join(' → ') || '—',
              },
              {
                key: 'ref',
                header: 'Reference',
                cell: (m) => (
                  <span className="text-xs text-slate-600">
                    {m.reference ?? '—'}
                    {m.actorName && <span className="block">{m.actorName}</span>}
                  </span>
                ),
              },
            ]}
            empty={<p className="p-4 text-sm text-slate-500">No movements yet.</p>}
          />
        </Card>
      </div>
    </>
  );
}

/** Staff set or change a product's SKU (TUIN is fixed by Trustlon). */
function CodesButton({ id, sku, onSaved }: { id: string; sku: string | null; onSaved: (d: StockProductDetail) => void }) {
  const run = useAction();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(sku ?? '');
  const [busy, setBusy] = useState(false);
  useEffect(() => setValue(sku ?? ''), [sku]);
  return (
    <>
      <Btn onClick={() => setOpen(true)}>{sku ? 'Change SKU' : 'Add SKU'}</Btn>
      <Dialog open={open} title="Product SKU" onClose={() => !busy && setOpen(false)}>
        <form
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            const r = await run(() => fulfilmentApi.saveCodes(id, value.trim()), 'SKU saved');
            setBusy(false);
            if (r) {
              onSaved(r);
              setOpen(false);
            }
          }}
        >
          <TextField
            label="SKU"
            value={value}
            maxLength={64}
            placeholder="e.g. HN-TWL-4"
            onChange={(e) => setValue(e.target.value)}
            hint="The seller’s own code. Unique within the seller’s products; leave empty to remove it."
          />
          <div className="flex justify-end gap-2">
            <Btn onClick={() => setOpen(false)} disabled={busy}>
              Cancel
            </Btn>
            <Btn type="submit" tone="primary" loading={busy}>
              Save
            </Btn>
          </div>
        </form>
      </Dialog>
    </>
  );
}
