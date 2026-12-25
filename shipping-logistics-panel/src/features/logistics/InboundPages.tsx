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
  KeyValues,
  Loading,
  PageHeader,
  Pagination,
  ReasonDialog,
  SearchInput,
  StatusBadge,
  Tabs,
  Toolbar,
  useAction,
} from '@/components/ui';
import { Dialog, TextField } from '@/design-system';
import { cn } from '@/design-system/utils/cn';
import { useAuth } from '@/features/auth/auth-provider';
import { count, date, dateTime, todayIst } from '@/lib/format';
import { qs } from '@/lib/http';
import { useApi, useQueryState } from '@/lib/use-api';
import {
  type InboundDetail,
  type InboundRow,
  type InboundSource,
  type InboundStatus,
  logisticsApi,
  type Page,
} from './api';
import { binOptions, SelectField, useBins, useWarehouse, WarehousePicker } from './warehouse';

const TABS: Array<{ key: InboundStatus | ''; label: string }> = [
  { key: '', label: 'All' },
  { key: 'EXPECTED', label: 'Expected' },
  { key: 'RECEIVING', label: 'Receiving' },
  { key: 'RECEIVED', label: 'Waiting putaway' },
  { key: 'PUT_AWAY', label: 'Put away' },
  { key: 'CANCELLED', label: 'Cancelled' },
];

const SOURCES: Array<{ value: InboundSource; label: string }> = [
  { value: 'FACTORY', label: 'Own factory' },
  { value: 'SUPPLIER', label: 'Supplier' },
  { value: 'TRANSFER', label: 'Transfer from another warehouse' },
  { value: 'RETURN', label: 'Customer or partner return' },
];

/** Inbound: receipts expected from factories and suppliers, goods receipt and putaway. */
export function InboundList() {
  const { can } = useAuth();
  const { warehouseId, current } = useWarehouse();
  const [query, setQuery] = useQueryState({ status: '', q: '', page: '1' });
  const [creating, setCreating] = useState(false);
  const { data, error, loading, reload } = useApi<Page<InboundRow> & { totals: Record<string, number> }>(
    `/admin/logistics/inbound${qs({ warehouseId, status: query.status, q: query.q, page: query.page })}`,
  );

  const columns: Array<Column<InboundRow>> = [
    { key: 'no', header: 'Receipt', primary: true, cell: (r) => r.receiptNumber },
    {
      key: 'from',
      header: 'From',
      cell: (r) => (
        <span>
          {r.supplierName}
          <span className="block text-xs text-slate-500">
            {SOURCES.find((s) => s.value === r.source)?.label}
            {r.reference ? ` · ${r.reference}` : ''}
          </span>
        </span>
      ),
    },
    { key: 'wh', header: 'Warehouse', hideOnMobile: true, cell: (r) => r.warehouseCode },
    {
      key: 'expected',
      header: 'Expected on',
      cell: (r) => (
        <span className={cn(r.late && 'font-medium text-amber-700')}>
          {date(r.expectedOn)}
          {r.late && ' · late'}
        </span>
      ),
    },
    {
      key: 'units',
      header: 'Units',
      align: 'end',
      cell: (r) =>
        r.status === 'EXPECTED'
          ? count(r.expectedUnits)
          : `${count(r.receivedUnits)} / ${count(r.expectedUnits)}${r.damagedUnits ? ` (${r.damagedUnits} damaged)` : ''}`,
    },
    { key: 'status', header: 'Status', cell: (r) => <StatusBadge value={r.status} /> },
  ];

  return (
    <>
      <PageHeader
        title="Inbound"
        description="Expected receipts, goods receipt with quality check, and putaway to storage bins."
        actions={
          <>
            <WarehousePicker />
            {can('logistics:create') && (
              <Btn tone="primary" disabled={!current} onClick={() => setCreating(true)} title={current ? undefined : 'Choose a warehouse first'}>
                New receipt
              </Btn>
            )}
          </>
        }
      />
      <Tabs
        label="Receipt status"
        value={query.status as InboundStatus | ''}
        onChange={(status) => setQuery({ status, page: '1' })}
        tabs={TABS.map((t) => ({
          ...t,
          count: t.key ? data?.totals[t.key] : undefined,
        }))}
      />
      <Toolbar>
        <SearchInput
          value={query.q}
          onChange={(q) => setQuery({ q, page: '1' })}
          placeholder="Receipt, supplier or reference"
        />
      </Toolbar>
      {error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : loading && !data ? (
        <Loading />
      ) : data ? (
        <>
          <DataTable
            caption="Inbound receipts"
            columns={columns}
            rows={data.items}
            rowKey={(r) => r.id}
            rowHref={(r) => `/inbound/${r.id}`}
            empty={<EmptyState title="No receipts" body="New receipts show here when goods are on the way." />}
          />
          <Pagination
            page={data.page}
            totalPages={data.totalPages}
            total={data.total}
            onPage={(page) => setQuery({ page: String(page) })}
          />
        </>
      ) : null}
      {current && (
        <CreateReceipt
          open={creating}
          warehouseId={current.id}
          onClose={() => setCreating(false)}
          onDone={(id) => {
            window.location.href = `/inbound/${id}`;
          }}
        />
      )}
    </>
  );
}

interface DraftLine {
  key: number;
  productId: string | null;
  productName: string;
  batch: string;
  expiryOn: string;
  expectedQty: string;
}

const blankLine = (key: number): DraftLine => ({
  key,
  productId: null,
  productName: '',
  batch: '',
  expiryOn: '',
  expectedQty: '',
});

function CreateReceipt({
  open,
  warehouseId,
  onClose,
  onDone,
}: {
  open: boolean;
  warehouseId: string;
  onClose: () => void;
  onDone: (id: string) => void;
}) {
  const run = useAction();
  const [source, setSource] = useState<InboundSource>('FACTORY');
  const [supplierName, setSupplier] = useState('');
  const [reference, setReference] = useState('');
  const [expectedOn, setExpectedOn] = useState(todayIst());
  const [lines, setLines] = useState<DraftLine[]>([blankLine(1)]);
  const [busy, setBusy] = useState(false);
  const linesOk = lines.every(
    (l) => l.productName.trim().length >= 2 && Number(l.expectedQty) >= 1 && Number.isInteger(Number(l.expectedQty)),
  );
  const ok = supplierName.trim().length >= 2 && Boolean(expectedOn) && linesOk;
  const update = (key: number, patch: Partial<DraftLine>) =>
    setLines((all) => all.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  return (
    <Dialog open={open} title="New inbound receipt" onClose={() => !busy && onClose()} className="sm:max-w-3xl">
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!ok) return;
          setBusy(true);
          const r = await run(
            () =>
              logisticsApi.createInbound({
                warehouseId,
                source,
                supplierName: supplierName.trim(),
                reference: reference.trim() || undefined,
                expectedOn,
                lines: lines.map((l) => ({
                  productId: l.productId ?? undefined,
                  productName: l.productName.trim(),
                  batch: l.batch.trim() || undefined,
                  expiryOn: l.expiryOn || undefined,
                  expectedQty: Number(l.expectedQty),
                })),
              }),
            'Receipt created',
          );
          setBusy(false);
          if (r) onDone(r.id);
        }}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField
            label="Coming from"
            value={source}
            onChange={(v) => setSource(v as InboundSource)}
            options={SOURCES}
          />
          <TextField
            label="Factory or supplier name"
            value={supplierName}
            maxLength={120}
            onChange={(e) => setSupplier(e.target.value)}
          />
          <TextField
            label="Reference (invoice, ASN or PO)"
            value={reference}
            maxLength={40}
            onChange={(e) => setReference(e.target.value)}
          />
          <TextField
            label="Expected on"
            type="date"
            value={expectedOn}
            onChange={(e) => setExpectedOn(e.target.value)}
          />
        </div>
        <fieldset className="space-y-3">
          <legend className="mb-1 text-sm font-semibold text-navy">Products</legend>
          {lines.map((l, i) => (
            <div key={l.key} className="grid gap-3 rounded-lg border border-slate-200 p-3 sm:grid-cols-12 sm:items-end">
              <div className="sm:col-span-5">
                <ProductInput
                  label={`Product ${i + 1}`}
                  name={l.productName}
                  linked={Boolean(l.productId)}
                  onChange={(productName, productId) => update(l.key, { productName, productId })}
                />
              </div>
              <div className="sm:col-span-2">
                <TextField
                  label="Batch"
                  value={l.batch}
                  maxLength={40}
                  onChange={(e) => update(l.key, { batch: e.target.value })}
                />
              </div>
              <div className="sm:col-span-2">
                <TextField
                  label="Expiry"
                  type="date"
                  value={l.expiryOn}
                  onChange={(e) => update(l.key, { expiryOn: e.target.value })}
                />
              </div>
              <div className="sm:col-span-2">
                <TextField
                  label="Units"
                  inputMode="numeric"
                  value={l.expectedQty}
                  onChange={(e) => update(l.key, { expectedQty: e.target.value.replace(/\D/g, '').slice(0, 6) })}
                />
              </div>
              <div className="sm:col-span-1">
                <Btn
                  tone="ghost"
                  size="sm"
                  disabled={lines.length === 1}
                  aria-label={`Remove product ${i + 1}`}
                  onClick={() => setLines((all) => all.filter((x) => x.key !== l.key))}
                >
                  Remove
                </Btn>
              </div>
            </div>
          ))}
          <Btn
            size="sm"
            disabled={lines.length >= 100}
            onClick={() => setLines((all) => [...all, blankLine(Math.max(...all.map((x) => x.key)) + 1)])}
          >
            Add product
          </Btn>
        </fieldset>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Btn onClick={onClose} disabled={busy}>
            Cancel
          </Btn>
          <Btn type="submit" tone="primary" loading={busy} disabled={!ok}>
            Create receipt
          </Btn>
        </div>
      </form>
    </Dialog>
  );
}

/** Product name with catalogue suggestions; a linked product can be picked for orders later. */
function ProductInput({
  label,
  name,
  linked,
  onChange,
}: {
  label: string;
  name: string;
  linked: boolean;
  onChange: (name: string, productId: string | null) => void;
}) {
  const [term, setTerm] = useState('');
  const [found, setFound] = useState<Array<{ id: string; name: string }>>([]);
  useEffect(() => {
    if (term.trim().length < 2) {
      setFound([]);
      return;
    }
    const timer = window.setTimeout(() => {
      logisticsApi
        .products(term)
        .then(setFound)
        .catch(() => setFound([]));
    }, 250);
    return () => window.clearTimeout(timer);
  }, [term]);
  return (
    <div className="relative">
      <TextField
        label={label}
        value={name}
        maxLength={200}
        autoComplete="off"
        hint={linked ? 'Linked to the catalogue' : 'Pick from the list so orders can use this stock'}
        onChange={(e) => {
          onChange(e.target.value, null);
          setTerm(e.target.value);
        }}
      />
      {found.length > 0 && (
        <ul className="absolute z-10 mt-1 max-h-56 w-full overflow-y-auto rounded-lg border border-slate-200 bg-white py-1 shadow-lg">
          {found.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                className="block w-full px-3 py-2 text-start text-sm text-navy hover:bg-slate-50"
                onClick={() => {
                  onChange(p.name, p.id);
                  setFound([]);
                  setTerm('');
                }}
              >
                {p.name}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/* Detail: receive and put away */

interface ReceiveDraft {
  receivedQty: string;
  damagedQty: string;
  qcStatus: 'PASSED' | 'HELD' | 'REJECTED';
  qcNote: string;
}

export function InboundDetailPage({ id }: { id: string }) {
  const { can } = useAuth();
  const run = useAction();
  const { data, error, loading, reload, setData } = useApi<InboundDetail>(`/admin/logistics/inbound/${id}`);
  const { data: bins } = useBins(data?.warehouse.id);
  const [drafts, setDrafts] = useState<Record<string, ReceiveDraft>>({});
  const [targets, setTargets] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [cancelling, setCancelling] = useState(false);

  useEffect(() => {
    if (!data) return;
    setDrafts((current) => {
      const next = { ...current };
      for (const l of data.lines)
        if (!next[l.id])
          next[l.id] = {
            receivedQty: String(l.receivedQty || l.expectedQty),
            damagedQty: String(l.damagedQty || 0),
            qcStatus: 'PASSED',
            qcNote: '',
          };
      return next;
    });
  }, [data]);

  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (loading && !data) return <Loading />;
  if (!data) return null;

  const receiving = data.status === 'EXPECTED' || data.status === 'RECEIVING';
  const toReceive = data.lines.filter((l) => l.qcStatus === 'PENDING');
  const toPutAway = data.lines.filter((l) => l.lot && l.lot.bin.kind === 'RECEIVING' && l.lot.quantity > 0);
  const editable = can('logistics:edit');

  const draftOk = (l: (typeof data.lines)[number]) => {
    const d = drafts[l.id];
    if (!d) return false;
    const got = Number(d.receivedQty);
    const bad = Number(d.damagedQty);
    return Number.isInteger(got) && got >= 0 && Number.isInteger(bad) && bad >= 0 && bad <= got && (d.qcStatus === 'PASSED' || d.qcNote.trim().length >= 3);
  };

  return (
    <>
      <PageHeader
        back={{ href: '/inbound', label: 'Inbound' }}
        title={data.receiptNumber}
        description={`${data.supplierName}${data.reference ? ` · ${data.reference}` : ''} → ${data.warehouse.code} ${data.warehouse.name}`}
        meta={<StatusBadge value={data.status} />}
        actions={
          editable &&
          data.status === 'EXPECTED' && (
            <Btn tone="danger" onClick={() => setCancelling(true)}>
              Cancel receipt
            </Btn>
          )
        }
      />
      <div className="space-y-6">
        <Card title="Receipt">
          <KeyValues
            columns={3}
            items={[
              ['Expected on', date(data.expectedOn)],
              ['Created by', data.createdByName ?? '—'],
              ['Received', data.receivedAt ? `${dateTime(data.receivedAt)} by ${data.receivedBy ?? '—'}` : '—'],
              ['Put away', data.putAwayAt ? dateTime(data.putAwayAt) : '—'],
              ['Products', count(data.lines.length)],
              ['Units expected', count(data.lines.reduce((t, l) => t + l.expectedQty, 0))],
            ]}
          />
        </Card>

        {receiving && editable && toReceive.length > 0 ? (
          <Card
            title="Goods receipt and quality check"
            description="Count what arrived. Passed units go into stock, held units wait in quality hold, rejected units are not stocked."
          >
            <div className="space-y-3">
              {toReceive.map((l) => {
                const d = drafts[l.id];
                if (!d) return null;
                const set = (patch: Partial<ReceiveDraft>) => setDrafts({ ...drafts, [l.id]: { ...d, ...patch } });
                return (
                  <div key={l.id} className="grid gap-3 rounded-lg border border-slate-200 p-3 lg:grid-cols-12 lg:items-end">
                    <div className="lg:col-span-3">
                      <p className="font-medium text-navy">{l.productName}</p>
                      <p className="text-xs text-slate-500">
                        {count(l.expectedQty)} expected
                        {l.batch ? ` · batch ${l.batch}` : ''}
                        {l.expiryOn ? ` · expires ${date(l.expiryOn)}` : ''}
                      </p>
                    </div>
                    <div className="lg:col-span-2">
                      <TextField
                        label="Received"
                        inputMode="numeric"
                        value={d.receivedQty}
                        onChange={(e) => set({ receivedQty: e.target.value.replace(/\D/g, '').slice(0, 6) })}
                      />
                    </div>
                    <div className="lg:col-span-2">
                      <TextField
                        label="Damaged"
                        inputMode="numeric"
                        value={d.damagedQty}
                        error={Number(d.damagedQty) > Number(d.receivedQty) ? 'More than received' : undefined}
                        onChange={(e) => set({ damagedQty: e.target.value.replace(/\D/g, '').slice(0, 6) })}
                      />
                    </div>
                    <div className="lg:col-span-2">
                      <SelectField
                        label="Quality check"
                        value={d.qcStatus}
                        onChange={(v) => set({ qcStatus: v as ReceiveDraft['qcStatus'] })}
                        options={[
                          { value: 'PASSED', label: 'Passed' },
                          { value: 'HELD', label: 'Hold' },
                          { value: 'REJECTED', label: 'Rejected' },
                        ]}
                      />
                    </div>
                    <div className="lg:col-span-3">
                      <TextField
                        label={d.qcStatus === 'PASSED' ? 'Note (optional)' : 'Why'}
                        value={d.qcNote}
                        maxLength={300}
                        onChange={(e) => set({ qcNote: e.target.value })}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="mt-4 flex justify-end">
              <Btn
                tone="primary"
                loading={busy}
                disabled={!toReceive.every(draftOk)}
                onClick={async () => {
                  setBusy(true);
                  const r = await run(
                    () =>
                      logisticsApi.receive(id, {
                        lines: toReceive.map((l) => ({
                          lineId: l.id,
                          receivedQty: Number(drafts[l.id].receivedQty),
                          damagedQty: Number(drafts[l.id].damagedQty),
                          qcStatus: drafts[l.id].qcStatus,
                          qcNote: drafts[l.id].qcNote.trim() || undefined,
                        })),
                      }),
                    'Goods received',
                  );
                  setBusy(false);
                  if (r) setData(r);
                }}
              >
                Save goods receipt
              </Btn>
            </div>
          </Card>
        ) : null}

        {editable && toPutAway.length > 0 && (
          <Card
            title="Putaway"
            description="Move received lots from the receiving dock to storage. Held lots can only go to a quarantine bin."
          >
            <div className="space-y-3">
              {toPutAway.map((l) => {
                const held = l.lot!.status !== 'AVAILABLE';
                return (
                  <div key={l.id} className="grid gap-3 rounded-lg border border-slate-200 p-3 sm:grid-cols-12 sm:items-end">
                    <div className="sm:col-span-6">
                      <p className="font-medium text-navy">
                        {l.productName} <span className="font-mono text-xs text-slate-500">{l.lot!.lotCode}</span>
                      </p>
                      <p className="text-xs text-slate-500">
                        {count(l.lot!.quantity)} units in {l.lot!.bin.code}{' '}
                        {held && <Badge tone="warning">On hold</Badge>}
                      </p>
                    </div>
                    <div className="sm:col-span-6">
                      <SelectField
                        label="Put into bin"
                        value={targets[l.lot!.id] ?? ''}
                        onChange={(v) => setTargets({ ...targets, [l.lot!.id]: v })}
                        placeholder="Choose a bin"
                        options={binOptions(bins ?? [], held ? ['QUARANTINE'] : ['STORAGE', 'PICK'])}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="mt-4 flex justify-end">
              <Btn
                tone="primary"
                loading={busy}
                disabled={!toPutAway.some((l) => targets[l.lot!.id])}
                onClick={async () => {
                  setBusy(true);
                  const moves = toPutAway
                    .filter((l) => targets[l.lot!.id])
                    .map((l) => ({ lotId: l.lot!.id, binId: targets[l.lot!.id] }));
                  const r = await run(() => logisticsApi.putaway(id, moves), 'Put away');
                  setBusy(false);
                  if (r) {
                    setData(r);
                    setTargets({});
                  }
                }}
              >
                Put away chosen lots
              </Btn>
            </div>
          </Card>
        )}

        <Card title="Lines" padded={false}>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3">Product</th>
                  <th className="px-4 py-3">Batch / expiry</th>
                  <th className="px-4 py-3 text-end">Expected</th>
                  <th className="px-4 py-3 text-end">Received</th>
                  <th className="px-4 py-3 text-end">Damaged</th>
                  <th className="px-4 py-3">Quality</th>
                  <th className="px-4 py-3">Lot and bin</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.lines.map((l) => (
                  <tr key={l.id} className="align-top">
                    <td className="px-4 py-3 text-navy">{l.productName}</td>
                    <td className="px-4 py-3 text-slate-600">
                      {l.batch ?? '—'}
                      {l.expiryOn && <span className="block text-xs">{date(l.expiryOn)}</span>}
                    </td>
                    <td className="px-4 py-3 text-end tabular-nums">{count(l.expectedQty)}</td>
                    <td className="px-4 py-3 text-end tabular-nums">{count(l.receivedQty)}</td>
                    <td className="px-4 py-3 text-end tabular-nums">{count(l.damagedQty)}</td>
                    <td className="px-4 py-3">
                      <StatusBadge value={l.qcStatus} />
                      {l.qcNote && <span className="mt-1 block text-xs text-slate-500">{l.qcNote}</span>}
                    </td>
                    <td className="px-4 py-3">
                      {l.lot ? (
                        <span>
                          <span className="font-mono text-xs">{l.lot.lotCode}</span>
                          <span className="block text-xs text-slate-500">
                            {l.lot.bin.code} · {count(l.lot.quantity)} units
                          </span>
                        </span>
                      ) : (
                        '—'
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
      <ReasonDialog
        open={cancelling}
        title="Cancel this receipt?"
        description="Use this when the goods are not coming. The receipt stays in the list as cancelled."
        confirmLabel="Cancel receipt"
        tone="danger"
        onClose={() => setCancelling(false)}
        onConfirm={async (reason) => setData(await logisticsApi.cancelInbound(id, reason))}
      />
    </>
  );
}
