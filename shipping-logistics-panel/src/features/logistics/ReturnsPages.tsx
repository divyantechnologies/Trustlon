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
  LinkBtn,
  Loading,
  PageHeader,
  Pagination,
  SearchInput,
  Tabs,
  Toolbar,
  useAction,
} from '@/components/ui';
import { TextField } from '@/design-system';
import { useAuth } from '@/features/auth/auth-provider';
import { count, date, dateTime, money } from '@/lib/format';
import { qs } from '@/lib/http';
import { useApi, useQueryState } from '@/lib/use-api';
import { type Courier, type Page, type ReturnDetail, type ReturnRow, type ReturnStage, type Rider, shippingApi } from './api';
import { ShipmentBadge } from './ShipmentsPages';
import { binOptions, SelectField, useBins, useWarehouse, WarehousePicker } from './warehouse';

const STAGES: Array<{ key: ReturnStage; label: string }> = [
  { key: 'pickup', label: 'To pick up' },
  { key: 'in_transit', label: 'On the way back' },
  { key: 'inspect', label: 'To inspect' },
  { key: 'done', label: 'Inspected' },
];

/** Returns: approved customer returns for this warehouse's brand, picked up and inspected. */
export function ReturnsList() {
  const { warehouseId } = useWarehouse();
  const [query, setQuery] = useQueryState({ stage: 'pickup', q: '', page: '1' });
  const { data, error, loading, reload } = useApi<Page<ReturnRow> & { totals: Record<ReturnStage, number> }>(
    `/admin/logistics/returns${qs({ warehouseId, ...query })}`,
  );
  const columns: Array<Column<ReturnRow>> = [
    {
      key: 'no',
      header: 'Return',
      primary: true,
      cell: (r) => (
        <span>
          {r.returnNumber}
          <span className="block text-xs font-normal text-slate-500">Order {r.subOrderNumber}</span>
        </span>
      ),
    },
    {
      key: 'who',
      header: 'Customer',
      cell: (r) => (
        <span>
          {r.customer}
          <span className="block text-xs text-slate-500">{r.place}</span>
        </span>
      ),
    },
    { key: 'why', header: 'Reason', hideOnMobile: true, cell: (r) => r.reason },
    { key: 'units', header: 'Units', align: 'end', cell: (r) => count(r.units) },
    {
      key: 'pickup',
      header: query.stage === 'done' ? 'Outcome' : 'Pickup',
      cell: (r) =>
        r.inspection ? (
          <span className="text-xs text-slate-600">
            {r.inspection.restocked} restocked · {r.inspection.refurbish} refurbish · {r.inspection.scrapped} scrapped
          </span>
        ) : r.shipment ? (
          <span>
            <ShipmentBadge status={r.shipment.status} />
            <span className="block text-xs text-slate-500">{r.shipment.carrier}</span>
          </span>
        ) : (
          <span className="text-xs text-slate-500">
            {r.pickupScheduledFor ? `Due ${date(r.pickupScheduledFor)}` : 'Not booked'}
          </span>
        ),
    },
  ];
  return (
    <>
      <PageHeader
        title="Returns"
        description="Reverse pickups for approved returns, then inspection: restock, refurbish or scrap. Support and Finance refund once it is received."
        actions={<WarehousePicker />}
      />
      <Tabs
        label="Return stage"
        value={query.stage as ReturnStage}
        onChange={(stage) => setQuery({ stage, page: '1' })}
        tabs={STAGES.map((s) => ({ ...s, count: data?.totals[s.key] }))}
      />
      <Toolbar>
        <SearchInput value={query.q} onChange={(q) => setQuery({ q, page: '1' })} placeholder="Return or order number" />
      </Toolbar>
      {error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : loading && !data ? (
        <Loading />
      ) : data ? (
        <>
          <DataTable
            caption="Returns"
            columns={columns}
            rows={data.items}
            rowKey={(r) => r.id}
            rowHref={(r) => `/returns/${r.id}`}
            empty={<EmptyState title="Nothing here" body="Returns approved by Support for this brand show here." />}
          />
          <Pagination page={data.page} totalPages={data.totalPages} total={data.total} onPage={(page) => setQuery({ page: String(page) })} />
        </>
      ) : null}
    </>
  );
}

interface InspectRow {
  key: number;
  orderItemId: string;
  quantity: string;
  outcome: 'RESTOCK' | 'REFURBISH' | 'SCRAP';
  binId: string;
  note: string;
}

export function ReturnDetailPage({ id }: { id: string }) {
  const { can } = useAuth();
  const { data, error, loading, reload, setData } = useApi<ReturnDetail>(`/admin/logistics/returns/${id}`);
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (loading && !data) return <Loading />;
  if (!data) return null;
  const a = data.pickupAddress;
  const editable = can('logistics:edit');
  const active = data.shipments.find((s) => s.status !== 'CANCELLED') ?? null;
  return (
    <>
      <PageHeader
        back={{ href: '/returns', label: 'Returns' }}
        title={data.returnNumber}
        description={`${data.user.fullName} · order ${data.subOrder.subOrderNumber} · ${data.reasonLabel}`}
        meta={
          <>
            <Badge tone="info">{data.status.toLowerCase().replace(/_/g, ' ')}</Badge>
            {data.stage && <Badge>{STAGES.find((s) => s.key === data.stage)?.label}</Badge>}
          </>
        }
      />
      <div className="space-y-6">
        <Card title="Return">
          <KeyValues
            columns={3}
            items={[
              ['Pickup from', [a.name, a.line1, a.line2, a.city, a.pincode].filter(Boolean).join(', ')],
              ['Phone', a.mobile ?? '—'],
              ['Refund', money(data.refundAmountPaise)],
              ['Customer note', data.comments ?? '—'],
              ['Photos', data.photos ? `${data.photos} (see Support panel)` : 'None'],
              ['Requested', dateTime(data.requestedAt)],
            ]}
          />
          <ul className="mt-4 divide-y divide-slate-100 rounded-lg border border-slate-200">
            {data.items.map((i) => (
              <li key={i.id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                <span className="text-navy">{i.orderItem.productName}</span>
                <span className="tabular-nums text-slate-600">{i.quantity} unit{i.quantity === 1 ? '' : 's'}</span>
              </li>
            ))}
          </ul>
        </Card>

        {data.stage === 'pickup' && editable && <SchedulePickup ret={data} onDone={setData} />}

        {active && (
          <Card
            title="Pickup"
            actions={
              <LinkBtn size="sm" href={`/shipments/${active.id}`}>
                Open shipment
              </LinkBtn>
            }
          >
            <KeyValues
              columns={3}
              items={[
                ['Shipment', active.shipmentNumber],
                ['Status', <ShipmentBadge key="s" status={active.status} />],
                ['Carrier', active.mode === 'HYPERLOCAL' ? `Rider ${active.rider?.name ?? ''}` : `${active.courier?.name ?? ''} · AWB ${active.awb ?? ''}`],
              ]}
            />
          </Card>
        )}

        {(data.stage === 'inspect' || (data.stage === 'in_transit' && data.status === 'PICKED_UP')) && editable && (
          <InspectCard ret={data} onDone={setData} />
        )}

        {data.inspection && (
          <Card title="Inspection" description={`${data.inspection.inspectedBy ?? ''} · ${dateTime(data.inspection.createdAt)}`}>
            <ul className="divide-y divide-slate-100">
              {data.inspection.lines.map((l, i) => (
                <li key={i} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                  <span className="text-navy">
                    {l.quantity} × {l.productName}
                  </span>
                  <span className="flex items-center gap-2">
                    <Badge tone={l.outcome === 'RESTOCK' ? 'success' : l.outcome === 'REFURBISH' ? 'warning' : 'danger'}>
                      {l.outcome === 'RESTOCK' ? 'Restocked' : l.outcome === 'REFURBISH' ? 'Refurbish' : 'Scrapped'}
                    </Badge>
                    {l.binCode && <span className="font-mono text-xs text-slate-500">{l.binCode}</span>}
                  </span>
                </li>
              ))}
            </ul>
            {data.inspection.note && <p className="mt-2 text-sm text-slate-600">{data.inspection.note}</p>}
          </Card>
        )}

        <Card title="Timeline">
          <ol className="space-y-2 text-sm">
            {data.events.map((e) => (
              <li key={e.id}>
                <span className="font-medium text-navy">{e.title}</span>
                {e.note && <span className="text-slate-600"> · {e.note}</span>}
                <span className="block text-xs text-slate-500">{dateTime(e.occurredAt)}</span>
              </li>
            ))}
          </ol>
        </Card>
      </div>
    </>
  );
}

function SchedulePickup({ ret, onDone }: { ret: ReturnDetail; onDone: (r: ReturnDetail) => void }) {
  const run = useAction();
  const [warehouseId, setWarehouseId] = useState(ret.warehouses[0]?.id ?? '');
  const [mode, setMode] = useState<'HYPERLOCAL' | 'COURIER'>('HYPERLOCAL');
  const [courierId, setCourierId] = useState('');
  const [awb, setAwb] = useState('');
  const [riderId, setRiderId] = useState('');
  const [busy, setBusy] = useState(false);
  const { data: couriers } = useApi<Courier[]>('/admin/logistics/couriers');
  const { data: riders } = useApi<Rider[]>(warehouseId ? `/admin/logistics/riders?warehouseId=${warehouseId}` : null);
  if (!ret.warehouses.length)
    return (
      <Card title="Book pickup">
        <p className="text-sm text-slate-600">This brand has no warehouse yet. Add one on Warehouses and bins.</p>
      </Card>
    );
  const ok =
    Boolean(warehouseId) &&
    (mode === 'HYPERLOCAL' ? Boolean(riderId) : Boolean(courierId) && /^[A-Z0-9-]{6,40}$/.test(awb));
  return (
    <Card title="Book pickup" description="A rider for the same city, or a courier's reverse pickup with its AWB">
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField
          label="Bring to"
          value={warehouseId}
          onChange={setWarehouseId}
          options={ret.warehouses.map((w) => ({ value: w.id, label: `${w.code} · ${w.name}` }))}
        />
        <SelectField
          label="Picked up by"
          value={mode}
          onChange={(v) => setMode(v as typeof mode)}
          options={[
            { value: 'HYPERLOCAL', label: 'Trustlon rider' },
            { value: 'COURIER', label: 'Courier reverse pickup' },
          ]}
        />
        {mode === 'HYPERLOCAL' ? (
          <SelectField
            label="Rider"
            value={riderId}
            onChange={setRiderId}
            placeholder="Choose a rider"
            options={(riders ?? []).filter((r) => r.active).map((r) => ({ value: r.id, label: `${r.name}${r.online ? ' · online' : ''}` }))}
          />
        ) : (
          <>
            <SelectField
              label="Courier"
              value={courierId}
              onChange={setCourierId}
              placeholder="Choose a courier"
              options={(couriers ?? []).filter((c) => c.active && c.kind === 'COURIER').map((c) => ({ value: c.id, label: c.name }))}
            />
            <TextField label="Reverse AWB" value={awb} maxLength={40} onChange={(e) => setAwb(e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, ''))} />
          </>
        )}
      </div>
      <div className="mt-4 flex justify-end">
        <Btn
          tone="primary"
          loading={busy}
          disabled={!ok}
          onClick={async () => {
            setBusy(true);
            const r = await run(
              () =>
                shippingApi.schedulePickup(ret.id, {
                  warehouseId,
                  mode,
                  ...(mode === 'HYPERLOCAL' ? { riderId } : { courierId, awb }),
                }),
              'Pickup booked',
            );
            setBusy(false);
            if (r) onDone(r.detail);
          }}
        >
          Book pickup
        </Btn>
      </div>
    </Card>
  );
}

function InspectCard({ ret, onDone }: { ret: ReturnDetail; onDone: (r: ReturnDetail) => void }) {
  const run = useAction();
  const [warehouseId, setWarehouseId] = useState(ret.warehouses[0]?.id ?? '');
  const { data: bins } = useBins(warehouseId);
  const [rows, setRows] = useState<InspectRow[]>([]);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setRows(
      ret.items.map((i, n) => ({ key: n + 1, orderItemId: i.orderItemId, quantity: String(i.quantity), outcome: 'RESTOCK', binId: '', note: '' })),
    );
  }, [ret.items]);
  const update = (key: number, patch: Partial<InspectRow>) => setRows((all) => all.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const balanced = ret.items.every(
    (i) => rows.filter((r) => r.orderItemId === i.orderItemId).reduce((t, r) => t + (Number(r.quantity) || 0), 0) === i.quantity,
  );
  const ok = Boolean(warehouseId) && balanced && rows.every((r) => Number(r.quantity) >= 1 && (r.outcome === 'SCRAP' || r.binId));
  return (
    <Card title="Inspect" description="Say what happened to every unit. Restocked units go to storage, refurbish units to quarantine.">
      <div className="mb-4 max-w-sm">
        <SelectField
          label="Warehouse"
          value={warehouseId}
          onChange={setWarehouseId}
          options={ret.warehouses.map((w) => ({ value: w.id, label: `${w.code} · ${w.name}` }))}
        />
      </div>
      <div className="space-y-3">
        {rows.map((r) => {
          const item = ret.items.find((i) => i.orderItemId === r.orderItemId)!;
          return (
            <div key={r.key} className="grid gap-3 rounded-lg border border-slate-200 p-3 lg:grid-cols-12 lg:items-end">
              <div className="lg:col-span-3">
                <p className="font-medium text-navy">{item.orderItem.productName}</p>
                <p className="text-xs text-slate-500">{item.quantity} returned</p>
              </div>
              <div className="lg:col-span-2">
                <TextField label="Units" inputMode="numeric" value={r.quantity} onChange={(e) => update(r.key, { quantity: e.target.value.replace(/\D/g, '').slice(0, 4) })} />
              </div>
              <div className="lg:col-span-2">
                <SelectField
                  label="Outcome"
                  value={r.outcome}
                  onChange={(v) => update(r.key, { outcome: v as InspectRow['outcome'], binId: '' })}
                  options={[
                    { value: 'RESTOCK', label: 'Restock' },
                    { value: 'REFURBISH', label: 'Refurbish' },
                    { value: 'SCRAP', label: 'Scrap' },
                  ]}
                />
              </div>
              <div className="lg:col-span-3">
                {r.outcome !== 'SCRAP' && (
                  <SelectField
                    label="Bin"
                    value={r.binId}
                    onChange={(v) => update(r.key, { binId: v })}
                    placeholder="Choose a bin"
                    options={binOptions(bins ?? [], r.outcome === 'REFURBISH' ? ['QUARANTINE'] : ['STORAGE', 'PICK'])}
                  />
                )}
              </div>
              <div className="flex gap-2 lg:col-span-2">
                <Btn
                  size="sm"
                  onClick={() =>
                    setRows((all) => [...all, { ...r, key: Math.max(...all.map((x) => x.key)) + 1, quantity: '1', outcome: 'SCRAP', binId: '' }])
                  }
                >
                  Split
                </Btn>
                {rows.filter((x) => x.orderItemId === r.orderItemId).length > 1 && (
                  <Btn size="sm" tone="ghost" onClick={() => setRows((all) => all.filter((x) => x.key !== r.key))}>
                    Remove
                  </Btn>
                )}
              </div>
            </div>
          );
        })}
      </div>
      {!balanced && <p className="mt-3 text-sm text-amber-700">Units must add up to what was returned for each product.</p>}
      <div className="mt-4">
        <TextField label="Note (optional)" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
      </div>
      <div className="mt-4 flex justify-end">
        <Btn
          tone="primary"
          loading={busy}
          disabled={!ok}
          onClick={async () => {
            setBusy(true);
            const r = await run(
              () =>
                shippingApi.inspect(ret.id, {
                  warehouseId,
                  note: note || undefined,
                  lines: rows.map((x) => ({
                    orderItemId: x.orderItemId,
                    quantity: Number(x.quantity),
                    outcome: x.outcome,
                    binId: x.outcome === 'SCRAP' ? undefined : x.binId,
                  })),
                }),
              'Inspection saved; the return shows as received',
            );
            setBusy(false);
            if (r) onDone(r);
          }}
        >
          Save inspection
        </Btn>
      </div>
    </Card>
  );
}
