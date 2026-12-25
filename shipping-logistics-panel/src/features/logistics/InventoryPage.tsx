'use client';

import { useEffect, useState } from 'react';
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
  useToast,
} from '@/components/ui';
import { Dialog, TextField } from '@/design-system';
import { cn } from '@/design-system/utils/cn';
import { useAuth } from '@/features/auth/auth-provider';
import { count, date, dateTime, humanize } from '@/lib/format';
import { qs } from '@/lib/http';
import { useApi, useQueryState } from '@/lib/use-api';
import {
  type Adjustment,
  type CycleCount,
  logisticsApi,
  type Lot,
  type LotStatus,
  type MapBin,
  type Movement,
  type Page,
} from './api';
import { StockProductsView } from './StockPages';
import { binOptions, SelectField, useBins, useWarehouse, WarehousePicker } from './warehouse';

type Tab = 'products' | 'map' | 'lots' | 'counts' | 'adjustments';

const LOT_STATUSES: Array<{ value: LotStatus; label: string }> = [
  { value: 'AVAILABLE', label: 'Available' },
  { value: 'QUALITY_HOLD', label: 'Quality hold' },
  { value: 'QUARANTINE', label: 'Quarantine' },
  { value: 'RECALL_HOLD', label: 'Recall hold' },
];

const DAY = 86_400_000;

/** Inventory: bin map, lots by first expiry, holds, cycle counts and approved adjustments. */
export function InventoryPage() {
  const { current } = useWarehouse();
  const [query, setQuery] = useQueryState({
    tab: 'products',
    status: '',
    expiring: '',
    binId: '',
    q: '',
    page: '1',
  });
  const tab = query.tab as Tab;
  return (
    <>
      <PageHeader
        title="Inventory"
        description="Every product's stock: ready to sell, reserved for orders, on hold and coming in. Bins, lots, counts and adjustments below."
        actions={<WarehousePicker />}
      />
      <Tabs
        label="Inventory views"
        value={tab}
        onChange={(t) => setQuery({ tab: t, page: '1' })}
        tabs={[
          { key: 'products', label: 'Products' },
          { key: 'map', label: 'Bin map' },
          { key: 'lots', label: 'Lots' },
          { key: 'counts', label: 'Cycle counts' },
          { key: 'adjustments', label: 'Adjustments' },
        ]}
      />
      {tab === 'products' ? (
        <StockProductsView />
      ) : tab === 'lots' ? (
        <LotsView query={query} setQuery={setQuery} />
      ) : tab === 'adjustments' ? (
        <AdjustmentsView />
      ) : !current ? (
        <EmptyState
          title="Choose a warehouse"
          body="The bin map and cycle counts work on one warehouse at a time."
        />
      ) : tab === 'counts' ? (
        <CountsView warehouseId={current.id} />
      ) : (
        <BinMap
          warehouseId={current.id}
          onOpenBin={(binId) => setQuery({ tab: 'lots', binId, status: '', expiring: '', q: '', page: '1' })}
        />
      )}
    </>
  );
}

/* Bin map */

function BinMap({ warehouseId, onOpenBin }: { warehouseId: string; onOpenBin: (binId: string) => void }) {
  const { data, error, loading, reload } = useApi<MapBin[]>(
    `/admin/logistics/bin-map${qs({ warehouseId })}`,
  );
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (loading && !data) return <Loading />;
  if (!data?.length)
    return <EmptyState title="No bins" body="Make bins on the Warehouses and bins page." />;
  const zones = new Map<string, MapBin[]>();
  for (const b of data) zones.set(b.zone, [...(zones.get(b.zone) ?? []), b]);
  const used = data.filter((b) => b.units > 0).length;
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Bins" value={count(data.length)} hint={`${count(used)} in use`} />
        <Stat label="Units" value={count(data.reduce((t, b) => t + b.units, 0))} />
        <Stat
          label="Bins with held stock"
          value={count(data.filter((b) => b.onHold).length)}
          tone={data.some((b) => b.onHold) ? 'alert' : 'default'}
        />
        <Stat
          label="Bins with stock expiring in 30 days"
          value={count(data.filter((b) => b.expiringSoon).length)}
          tone={data.some((b) => b.expiringSoon) ? 'alert' : 'default'}
        />
      </div>
      <div className="flex flex-wrap gap-3 text-xs text-slate-600">
        <Legend className="border-slate-200 bg-white" label="Empty" />
        <Legend className="border-teal/40 bg-teal-50" label="Has stock" />
        <Legend className="border-amber-300 bg-amber-50" label="Expiring soon" />
        <Legend className="border-red-300 bg-red-50" label="On hold" />
      </div>
      {[...zones.entries()].map(([zone, bins]) => (
        <Card key={zone} title={`Zone ${zone}`} description={`${bins.length} bins`}>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-6 lg:grid-cols-8 xl:grid-cols-10">
            {bins.map((b) => {
              const fill = b.capacity ? Math.min(100, Math.round((b.units / b.capacity) * 100)) : null;
              return (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => onOpenBin(b.id)}
                  disabled={!b.units}
                  title={`${b.code}: ${b.units} units in ${b.lots} lots${b.capacity ? ` of ${b.capacity}` : ''}`}
                  className={cn(
                    'rounded-lg border p-2 text-start transition enabled:hover:border-navy disabled:cursor-default',
                    b.onHold
                      ? 'border-red-300 bg-red-50'
                      : b.expiringSoon
                        ? 'border-amber-300 bg-amber-50'
                        : b.units
                          ? 'border-teal/40 bg-teal-50'
                          : 'border-slate-200 bg-white',
                  )}
                >
                  <span className="block font-mono text-xs font-semibold text-navy">{b.code}</span>
                  <span className="block text-[11px] text-slate-600">
                    {b.units ? `${count(b.units)} u · ${b.lots} lot${b.lots === 1 ? '' : 's'}` : humanize(b.kind)}
                  </span>
                  {fill !== null && (
                    <span className="mt-1 block h-1 overflow-hidden rounded bg-slate-200" aria-hidden>
                      <span className="block h-full bg-navy" style={{ width: `${fill}%` }} />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </Card>
      ))}
    </div>
  );
}

function Legend({ className, label }: { className: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span aria-hidden className={cn('h-3 w-3 rounded border', className)} />
      {label}
    </span>
  );
}

/* Lots */

type LotQueryState = {
  tab: string;
  status: string;
  expiring: string;
  binId: string;
  q: string;
  page: string;
};

function LotsView({
  query,
  setQuery,
}: {
  query: LotQueryState;
  setQuery: (patch: Partial<LotQueryState>) => void;
}) {
  const { warehouseId } = useWarehouse();
  const [openId, setOpenId] = useState<string | null>(null);
  const { data, error, loading, reload } = useApi<
    Page<Lot> & { totals: Record<string, { lots: number; units: number }> }
  >(
    `/admin/logistics/lots${qs({
      warehouseId,
      status: query.status,
      expiringDays: query.expiring,
      binId: query.binId,
      q: query.q,
      page: query.page,
    })}`,
  );

  const columns: Array<Column<Lot>> = [
    {
      key: 'lot',
      header: 'Lot',
      primary: true,
      cell: (l) => (
        <button
          type="button"
          className="text-start font-medium text-navy hover:text-teal-600 hover:underline"
          onClick={() => setOpenId(l.id)}
        >
          {l.productName}
          <span className="block font-mono text-xs text-slate-500">{l.lotCode}</span>
        </button>
      ),
    },
    { key: 'batch', header: 'Batch', cell: (l) => l.batch ?? '—' },
    { key: 'expiry', header: 'Expiry', cell: (l) => <Expiry value={l.expiryOn} /> },
    {
      key: 'bin',
      header: 'Bin',
      cell: (l) => (
        <span className="font-mono text-xs">
          {l.warehouse.code} / {l.bin.code}
        </span>
      ),
    },
    { key: 'qty', header: 'Units', align: 'end', cell: (l) => count(l.quantity) },
    {
      key: 'status',
      header: 'Status',
      cell: (l) => (
        <span>
          <StatusBadge value={l.status} />
          {l.holdReason && <span className="mt-1 block text-xs text-slate-500">{l.holdReason}</span>}
        </span>
      ),
    },
  ];

  return (
    <>
      {data && (
        <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
          {LOT_STATUSES.map((s) => (
            <Stat
              key={s.value}
              label={s.label}
              value={count(data.totals[s.value]?.units ?? 0)}
              hint={`${count(data.totals[s.value]?.lots ?? 0)} lots`}
              tone={s.value !== 'AVAILABLE' && data.totals[s.value]?.lots ? 'alert' : 'default'}
            />
          ))}
        </div>
      )}
      <Toolbar>
        <SearchInput
          value={query.q}
          onChange={(q) => setQuery({ q, page: '1' })}
          placeholder="Lot, product, batch or bin"
        />
        <FilterSelect
          label="Status"
          value={query.status as LotStatus | ''}
          onChange={(status) => setQuery({ status, page: '1' })}
          options={LOT_STATUSES}
        />
        <FilterSelect
          label="Expiry"
          value={query.expiring as '30' | '60' | '90' | ''}
          onChange={(expiring) => setQuery({ expiring, page: '1' })}
          options={[
            { value: '30', label: 'Expiring in 30 days' },
            { value: '60', label: 'Expiring in 60 days' },
            { value: '90', label: 'Expiring in 90 days' },
          ]}
        />
        {query.binId && (
          <Btn size="sm" onClick={() => setQuery({ binId: '', page: '1' })}>
            Showing one bin · show all
          </Btn>
        )}
      </Toolbar>
      {error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : loading && !data ? (
        <Loading />
      ) : data ? (
        <>
          <p className="mb-2 text-xs text-slate-500">Sorted first expiry first out: pick from the top.</p>
          <DataTable
            caption="Stock lots"
            columns={columns}
            rows={data.items}
            rowKey={(l) => l.id}
            empty={<EmptyState title="No stock here" body="Received goods show here after the goods receipt." />}
          />
          <Pagination
            page={data.page}
            totalPages={data.totalPages}
            total={data.total}
            onPage={(page) => setQuery({ page: String(page) })}
          />
        </>
      ) : null}
      <LotDrawer id={openId} onClose={() => setOpenId(null)} onChanged={reload} />
    </>
  );
}

function Expiry({ value }: { value: string | null }) {
  if (!value) return <span className="text-slate-400">No expiry</span>;
  const days = Math.ceil((new Date(value).getTime() - Date.now()) / DAY);
  return (
    <span className={cn(days <= 0 ? 'font-medium text-red-700' : days <= 30 && 'font-medium text-amber-700')}>
      {date(value)}
      <span className="block text-xs">{days <= 0 ? 'Expired' : `${days} days`}</span>
    </span>
  );
}

type LotAction = 'hold' | 'release' | 'move' | 'adjust' | 'adjust-confirm' | null;

function LotDrawer({ id, onClose, onChanged }: { id: string | null; onClose: () => void; onChanged: () => void }) {
  const { can } = useAuth();
  const run = useAction();
  const notify = useToast();
  const { data, error, loading, setData } = useApi<Lot & { movements: Movement[]; warehouse: { id: string; code: string } }>(
    id ? `/admin/logistics/lots/${id}` : null,
  );
  const { data: bins } = useBins(data?.warehouse.id);
  const [action, setAction] = useState<LotAction>(null);
  const [holdStatus, setHoldStatus] = useState<LotStatus>('QUARANTINE');
  const [binId, setBinId] = useState('');
  const [qty, setQty] = useState('');
  const [delta, setDelta] = useState('');
  const editable = can('logistics:edit');

  useEffect(() => {
    setAction(null);
    setBinId('');
    setQty('');
    setDelta('');
  }, [id]);

  const lot = data && data.id === id ? data : null;
  const held = lot ? lot.status !== 'AVAILABLE' : false;
  const deltaN = Number(delta);
  const qtyN = qty ? Number(qty) : undefined;

  return (
    <>
      <Dialog open={Boolean(id)} title={lot ? lot.lotCode : 'Lot'} onClose={onClose} variant="drawer">
        {error ? (
          <ErrorState error={error} />
        ) : loading || !lot ? (
          <Loading />
        ) : (
          <div className="space-y-5">
            <div>
              <p className="font-semibold text-navy">{lot.productName}</p>
              <p className="text-sm text-slate-600">
                {count(lot.quantity)} units in {lot.warehouse.code} / {lot.bin.code}
                {lot.batch ? ` · batch ${lot.batch}` : ''}
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <StatusBadge value={lot.status} />
                {lot.expiryOn && <Badge>Expires {date(lot.expiryOn)}</Badge>}
              </div>
              {lot.holdReason && <p className="mt-2 text-sm text-slate-600">{lot.holdReason}</p>}
            </div>
            {editable && (
              <div className="flex flex-wrap gap-2">
                {held ? (
                  <Btn size="sm" tone="primary" onClick={() => setAction('release')}>
                    Release to available
                  </Btn>
                ) : null}
                <Btn size="sm" onClick={() => setAction('hold')}>
                  {held ? 'Change hold' : 'Put on hold'}
                </Btn>
                <Btn size="sm" onClick={() => setAction('move')}>
                  Move
                </Btn>
                <Btn size="sm" onClick={() => setAction('adjust')}>
                  Adjust count
                </Btn>
              </div>
            )}
            {action === 'move' && (
              <div className="space-y-3 rounded-lg bg-slate-50 p-3">
                <SelectField
                  label="To bin"
                  value={binId}
                  onChange={setBinId}
                  placeholder="Choose a bin"
                  options={binOptions(
                    (bins ?? []).filter((b) => b.code !== lot.bin.code),
                    held ? ['QUARANTINE'] : ['STORAGE', 'PICK', 'QUARANTINE', 'DISPATCH'],
                  )}
                />
                <TextField
                  label="Units to move"
                  inputMode="numeric"
                  value={qty}
                  placeholder={`All ${lot.quantity}`}
                  hint="Leave empty to move the whole lot; fewer units split it into a new lot."
                  onChange={(e) => setQty(e.target.value.replace(/\D/g, '').slice(0, 6))}
                />
                <Btn
                  tone="primary"
                  size="sm"
                  disabled={!binId || (qtyN !== undefined && (qtyN < 1 || qtyN > lot.quantity))}
                  onClick={async () => {
                    const r = await run(() => logisticsApi.move(lot.id, binId, qtyN), 'Moved');
                    if (r) {
                      setData(r as typeof lot);
                      setAction(null);
                      onChanged();
                    }
                  }}
                >
                  Move
                </Btn>
              </div>
            )}
            {action === 'adjust' && (
              <div className="space-y-3 rounded-lg bg-slate-50 p-3">
                <TextField
                  label="Change in units"
                  inputMode="numeric"
                  value={delta}
                  placeholder="-2 or 5"
                  hint="A warehouse manager approves every adjustment before stock changes."
                  onChange={(e) => setDelta(e.target.value.replace(/[^\d-]/g, '').slice(0, 7))}
                />
                <Btn
                  tone="primary"
                  size="sm"
                  disabled={!Number.isInteger(deltaN) || deltaN === 0 || lot.quantity + deltaN < 0}
                  onClick={() => setAction('adjust-confirm')}
                >
                  Continue
                </Btn>
              </div>
            )}
            <div>
              <h3 className="mb-2 text-sm font-semibold text-navy">History</h3>
              <ol className="space-y-2 text-sm">
                {lot.movements.map((m) => (
                  <li key={m.id} className="rounded-lg border border-slate-200 p-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium text-navy">
                        {humanize(m.kind)}
                        {m.quantity ? ` · ${m.quantity > 0 && m.kind === 'ADJUST' ? '+' : ''}${m.quantity}` : ''}
                      </span>
                      <span className="text-xs text-slate-500">{dateTime(m.createdAt)}</span>
                    </div>
                    <p className="text-xs text-slate-600">
                      {[m.fromBin && `from ${m.fromBin}`, m.toBin && `to ${m.toBin}`, m.reference, m.actorName]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                    {m.note && <p className="text-xs text-slate-500">{m.note}</p>}
                  </li>
                ))}
              </ol>
            </div>
          </div>
        )}
      </Dialog>
      {lot && (
        <>
          <ReasonDialog
            open={action === 'hold' || action === 'release'}
            title={action === 'release' ? `Release ${lot.lotCode}?` : `Hold ${lot.lotCode}`}
            description={
              action === 'release'
                ? lot.status === 'RECALL_HOLD'
                  ? 'Only a warehouse manager can release a recall hold.'
                  : 'The lot can be picked again.'
                : 'Held stock is never picked. Move it to a quarantine bin.'
            }
            confirmLabel={action === 'release' ? 'Release' : 'Put on hold'}
            onClose={() => setAction(null)}
            onConfirm={async (reason) => {
              const r = await logisticsApi.hold(lot.id, action === 'release' ? 'AVAILABLE' : holdStatus, reason);
              setData(r as typeof lot);
              onChanged();
            }}
          >
            {action === 'hold' && (
              <SelectField
                label="Hold type"
                value={holdStatus}
                onChange={(v) => setHoldStatus(v as LotStatus)}
                options={LOT_STATUSES.filter((s) => s.value !== 'AVAILABLE' && s.value !== lot.status)}
              />
            )}
          </ReasonDialog>
          <ReasonDialog
            open={action === 'adjust-confirm'}
            title={`Adjust ${lot.lotCode} by ${deltaN > 0 ? '+' : ''}${deltaN}?`}
            description={`Stock changes from ${lot.quantity} to ${lot.quantity + deltaN} units after a warehouse manager approves.`}
            confirmLabel="Ask for approval"
            placeholder="Damaged in storage, count found extra, …"
            onClose={() => setAction(null)}
            onConfirm={async (reason) => {
              const r = await logisticsApi.adjust(lot.id, deltaN, reason);
              setDelta('');
              onChanged();
              notify(
                r.status === 'APPROVED'
                  ? 'Stock adjusted'
                  : 'Sent for approval; stock changes once a manager approves',
              );
            }}
          />
        </>
      )}
    </>
  );
}

/* Cycle counts */

function CountsView({ warehouseId }: { warehouseId: string }) {
  const { can } = useAuth();
  const run = useAction();
  const { data: bins } = useBins(warehouseId);
  const { data, error, loading, reload } = useApi<CycleCount[]>(
    `/admin/logistics/cycle-counts${qs({ warehouseId })}`,
  );
  const [binId, setBinId] = useState('');
  const { data: lots } = useApi<Page<Lot>>(
    binId ? `/admin/logistics/lots${qs({ binId, pageSize: 100 })}` : null,
  );
  const [counted, setCounted] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  useEffect(() => setCounted({}), [binId]);
  const rows = lots?.items ?? [];
  const ready = rows.length > 0 && rows.every((l) => counted[l.id] !== undefined && counted[l.id] !== '');

  return (
    <div className="space-y-6">
      {can('logistics:edit') && (
        <Card
          title="Count a bin"
          description="Count every lot in the bin. Differences become adjustments a manager approves."
        >
          <div className="max-w-sm">
            <SelectField
              label="Bin"
              value={binId}
              onChange={setBinId}
              placeholder="Choose a bin"
              options={binOptions(bins ?? [])}
            />
          </div>
          {binId && (
            <div className="mt-4 space-y-2">
              {rows.length === 0 ? (
                <p className="text-sm text-slate-500">This bin has no stock to count.</p>
              ) : (
                rows.map((l) => {
                  const diff = counted[l.id] ? Number(counted[l.id]) - l.quantity : 0;
                  return (
                    <div key={l.id} className="grid items-end gap-3 rounded-lg border border-slate-200 p-3 sm:grid-cols-3">
                      <div>
                        <p className="font-medium text-navy">{l.productName}</p>
                        <p className="font-mono text-xs text-slate-500">{l.lotCode}</p>
                      </div>
                      <TextField
                        label="Counted units"
                        inputMode="numeric"
                        value={counted[l.id] ?? ''}
                        onChange={(e) =>
                          setCounted({ ...counted, [l.id]: e.target.value.replace(/\D/g, '').slice(0, 6) })
                        }
                      />
                      <p className={cn('text-sm', diff ? 'font-medium text-amber-700' : 'text-slate-500')}>
                        {counted[l.id] ? (diff ? `${diff > 0 ? '+' : ''}${diff} vs system` : 'Matches') : ''}
                      </p>
                    </div>
                  );
                })
              )}
              {rows.length > 0 && (
                <div className="flex justify-end">
                  <Btn
                    tone="primary"
                    loading={busy}
                    disabled={!ready}
                    onClick={async () => {
                      setBusy(true);
                      const r = await run(() =>
                        logisticsApi.count(
                          binId,
                          rows.map((l) => ({ lotId: l.id, counted: Number(counted[l.id]) })),
                        ),
                      );
                      setBusy(false);
                      if (r) {
                        setBinId('');
                        void reload();
                      }
                    }}
                  >
                    Save count
                  </Btn>
                </div>
              )}
            </div>
          )}
        </Card>
      )}
      {error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : loading && !data ? (
        <Loading />
      ) : (
        <DataTable
          caption="Recent cycle counts"
          rows={data ?? []}
          rowKey={(c) => c.id}
          columns={[
            { key: 'bin', header: 'Bin', primary: true, cell: (c) => <span className="font-mono">{c.binCode}</span> },
            { key: 'lots', header: 'Lots', align: 'end', cell: (c) => count(c.lines.length) },
            {
              key: 'variance',
              header: 'Variance',
              align: 'end',
              cell: (c) => (
                <span className={cn(c.variance !== 0 && 'font-medium text-amber-700')}>
                  {c.variance > 0 ? '+' : ''}
                  {c.variance}
                </span>
              ),
            },
            { key: 'by', header: 'Counted by', cell: (c) => c.countedBy ?? '—' },
            { key: 'at', header: 'When', cell: (c) => dateTime(c.createdAt) },
          ]}
          empty={<EmptyState title="No counts yet" body="Count a few bins each day to keep stock right." />}
        />
      )}
    </div>
  );
}

/* Adjustments */

function AdjustmentsView() {
  const { can, profile } = useAuth();
  const { warehouseId } = useWarehouse();
  const [status, setStatus] = useState<'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED' | ''>('PENDING_APPROVAL');
  const [page, setPage] = useState(1);
  const [deciding, setDeciding] = useState<{ row: Adjustment; approve: boolean } | null>(null);
  const { data, error, loading, reload } = useApi<Page<Adjustment>>(
    `/admin/logistics/adjustments${qs({ warehouseId, status, page })}`,
  );
  const checker = can('logistics:approve');

  const columns: Array<Column<Adjustment>> = [
    {
      key: 'lot',
      header: 'Lot',
      primary: true,
      cell: (a) => (
        <span>
          {a.productName}
          <span className="block font-mono text-xs text-slate-500">{a.lotCode}</span>
        </span>
      ),
    },
    {
      key: 'delta',
      header: 'Change',
      align: 'end',
      cell: (a) => (
        <span className={cn('font-semibold tabular-nums', a.delta < 0 ? 'text-red-700' : 'text-emerald-700')}>
          {a.delta > 0 ? '+' : ''}
          {a.delta}
        </span>
      ),
    },
    {
      key: 'reason',
      header: 'Reason',
      cell: (a) => (
        <span>
          {a.reason}
          <span className="block text-xs text-slate-500">
            {a.source === 'COUNT' ? 'From a cycle count' : 'Manual'} · {a.requestedByName ?? '—'} ·{' '}
            {dateTime(a.createdAt)}
          </span>
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      cell: (a) => (
        <span>
          <StatusBadge value={a.status} />
          {a.checkerName && (
            <span className="mt-1 block text-xs text-slate-500">
              {a.checkerName}
              {a.decisionNote ? `: ${a.decisionNote}` : ''}
            </span>
          )}
        </span>
      ),
    },
    {
      key: 'act',
      header: '',
      align: 'end',
      cell: (a) =>
        a.status === 'PENDING_APPROVAL' && a.approvalRequestId && checker ? (
          a.requestedById === profile?.user.id ? (
            <span className="text-xs text-slate-500">Another manager approves</span>
          ) : (
            <span className="flex justify-end gap-2">
              <Btn size="sm" tone="primary" onClick={() => setDeciding({ row: a, approve: true })}>
                Approve
              </Btn>
              <Btn size="sm" onClick={() => setDeciding({ row: a, approve: false })}>
                Reject
              </Btn>
            </span>
          )
        ) : null,
    },
  ];

  return (
    <>
      <Toolbar>
        <FilterSelect
          label="Status"
          value={status}
          onChange={(v) => {
            setStatus(v);
            setPage(1);
          }}
          options={[
            { value: 'PENDING_APPROVAL', label: 'Waiting for approval' },
            { value: 'APPROVED', label: 'Approved' },
            { value: 'REJECTED', label: 'Rejected' },
          ]}
        />
      </Toolbar>
      {error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : loading && !data ? (
        <Loading />
      ) : data ? (
        <>
          <DataTable
            caption="Stock adjustments"
            columns={columns}
            rows={data.items}
            rowKey={(a) => a.id}
            empty={<EmptyState title="Nothing here" body="Adjustments from counts and lot changes show here." />}
          />
          <Pagination page={data.page} totalPages={data.totalPages} total={data.total} onPage={setPage} />
        </>
      ) : null}
      {deciding && (
        <ReasonDialog
          open
          title={`${deciding.approve ? 'Approve' : 'Reject'} ${deciding.row.delta > 0 ? '+' : ''}${deciding.row.delta} on ${deciding.row.lotCode}?`}
          description={deciding.approve ? 'Stock changes as soon as you approve.' : 'Stock stays as it is.'}
          confirmLabel={deciding.approve ? 'Approve' : 'Reject'}
          tone={deciding.approve ? 'primary' : 'danger'}
          reasonLabel="Note"
          onClose={() => setDeciding(null)}
          onConfirm={async (note) => {
            await logisticsApi.decide(deciding.row.approvalRequestId!, deciding.approve, note);
            void reload();
          }}
        />
      )}
    </>
  );
}
