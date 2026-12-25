'use client';

import { useRef, useState } from 'react';
import {
  Badge,
  Btn,
  Card,
  type Column,
  DataTable,
  EmptyState,
  ErrorState,
  FilterSelect,
  KeyValues,
  LinkBtn,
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
import { TextField } from '@/design-system';
import { cn } from '@/design-system/utils/cn';
import { useAuth } from '@/features/auth/auth-provider';
import { count, date, dateTime, money } from '@/lib/format';
import { qs } from '@/lib/http';
import { useApi, useQueryState } from '@/lib/use-api';
import {
  CHANNEL_LABELS,
  type Courier,
  logisticsApi,
  type ManifestDetail,
  type ManifestRow,
  type Page,
  type PickDetail,
  type PickRow,
  type PickStatus,
  type Quote,
  SHIPMENT_LABELS,
  shippingApi,
  type Sources,
} from './api';
import { SelectField, useWarehouse, WarehousePicker } from './warehouse';

const TABS: Array<{ key: PickStatus | 'NEW' | 'MANIFESTS' | ''; label: string }> = [
  { key: 'NEW', label: 'To pick list' },
  { key: 'OPEN', label: 'Open' },
  { key: 'PICKING', label: 'Picking' },
  { key: 'PICKED', label: 'To pack' },
  { key: 'PACKED', label: 'To dispatch' },
  { key: 'DISPATCHED', label: 'Dispatched' },
  { key: 'MANIFESTS', label: 'Pickup manifests' },
  { key: '', label: 'All' },
];

/** Outbound: pick lists from orders and purchase orders, pick, pack and dispatch. */
export function OutboundList() {
  const { warehouseId, current } = useWarehouse();
  const [query, setQuery] = useQueryState({ status: 'NEW', q: '', page: '1' });
  const manifests = query.status === 'MANIFESTS';
  const listing = query.status !== 'NEW' && !manifests;
  const { data, error, loading, reload } = useApi<Page<PickRow> & { totals: Record<string, number> }>(
    `/admin/logistics/outbound${qs({
      warehouseId,
      status: listing ? query.status : 'OPEN',
      q: listing ? query.q : '',
      page: listing ? query.page : '1',
    })}`,
  );

  const columns: Array<Column<PickRow>> = [
    { key: 'no', header: 'Pick list', primary: true, cell: (p) => p.pickNumber },
    {
      key: 'for',
      header: 'For',
      cell: (p) => (
        <span>
          {p.sourceType === 'PO' ? 'Purchase order' : 'Order'} {p.sourceNumber}
          {p.shipTo && <span className="block text-xs text-slate-500">{p.shipTo}</span>}
        </span>
      ),
    },
    {
      key: 'units',
      header: 'Units',
      align: 'end',
      cell: (p) => (
        <span>
          {count(p.picked)} / {count(p.units)}
          {p.short > 0 && <span className="block text-xs text-amber-700">{p.short} not in stock</span>}
        </span>
      ),
    },
    { key: 'value', header: 'Value', align: 'end', hideOnMobile: true, cell: (p) => money(p.valuePaise) },
    { key: 'made', header: 'Made', hideOnMobile: true, cell: (p) => dateTime(p.createdAt) },
    { key: 'status', header: 'Status', cell: (p) => <StatusBadge value={p.status} /> },
  ];

  return (
    <>
      <PageHeader
        title="Outbound"
        description="Make pick lists from Trustlon orders, Fulfilled by Trustlon channel orders and partner purchase orders, then pick, pack and dispatch."
        actions={<WarehousePicker />}
      />
      <Tabs
        label="Outbound stage"
        value={query.status as PickStatus | 'NEW' | 'MANIFESTS' | ''}
        onChange={(status) => setQuery({ status, page: '1' })}
        tabs={TABS.map((t) => ({
          ...t,
          count: t.key && t.key !== 'NEW' && t.key !== 'MANIFESTS' ? data?.totals[t.key] : undefined,
        }))}
      />
      {manifests ? (
        <ManifestsView />
      ) : !listing ? (
        current ? (
          <SourcesView warehouseId={current.id} onMade={() => setQuery({ status: 'OPEN', page: '1' })} />
        ) : (
          <EmptyState title="Choose a warehouse" body="Pick lists are made for one warehouse at a time." />
        )
      ) : (
        <>
          <Toolbar>
            <SearchInput
              value={query.q}
              onChange={(q) => setQuery({ q, page: '1' })}
              placeholder="Pick list, order or PO number, or city"
            />
          </Toolbar>
          {error ? (
            <ErrorState error={error} onRetry={reload} />
          ) : loading && !data ? (
            <Loading />
          ) : data ? (
            <>
              <DataTable
                caption="Pick lists"
                columns={columns}
                rows={data.items}
                rowKey={(p) => p.id}
                rowHref={(p) => `/outbound/${p.id}`}
                empty={<EmptyState title="No pick lists here" />}
              />
              <Pagination
                page={data.page}
                totalPages={data.totalPages}
                total={data.total}
                onPage={(page) => setQuery({ page: String(page) })}
              />
            </>
          ) : null}
        </>
      )}
    </>
  );
}

function SourcesView({ warehouseId, onMade }: { warehouseId: string; onMade: () => void }) {
  const { can } = useAuth();
  const run = useAction();
  const { data, error, loading, reload } = useApi<Sources>(
    `/admin/logistics/outbound/sources${qs({ warehouseId })}`,
  );
  const [chosen, setChosen] = useState<Record<string, 'ORDER' | 'PO' | 'MCF'>>({});
  const [busy, setBusy] = useState(false);
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (loading && !data) return <Loading />;
  if (!data) return null;
  if (data.note) return <EmptyState title="No brand on this warehouse" body={data.note} />;
  const toggle = (id: string, type: 'ORDER' | 'PO' | 'MCF') =>
    setChosen((c) => {
      const next = { ...c };
      if (next[id]) delete next[id];
      else next[id] = type;
      return next;
    });
  const picked = Object.keys(chosen).length;
  const all = [
    ...(data.channelOrders ?? []).map((o) => ({
      ...o,
      type: 'MCF' as const,
      who: `${CHANNEL_LABELS[o.channel]} ${o.channelOrderRef} · ${o.items}`,
      orderNumber: null,
    })),
    ...data.orders.map((o) => ({ ...o, type: 'ORDER' as const, who: o.items })),
    ...data.purchaseOrders.map((p) => ({ ...p, type: 'PO' as const, who: p.partner, orderNumber: null })),
  ];
  if (!all.length)
    return (
      <EmptyState
        title="Nothing waiting"
        body="Confirmed orders and accepted purchase orders show here until they get a pick list."
      />
    );
  return (
    <Card
      title="Waiting for a pick list"
      description="Stock is set aside first expiry first out. Anything not in stock shows as short."
      actions={
        can('logistics:edit') && (
          <>
            <Btn
              size="sm"
              onClick={() =>
                setChosen(
                  picked === all.length ? {} : Object.fromEntries(all.map((s) => [s.id, s.type])),
                )
              }
            >
              {picked === all.length ? 'Clear' : 'Choose all'}
            </Btn>
            <Btn
              size="sm"
              tone="primary"
              loading={busy}
              disabled={!picked}
              onClick={async () => {
                setBusy(true);
                const r = await run(() =>
                  logisticsApi.createPickLists(
                    warehouseId,
                    Object.entries(chosen).map(([id, type]) => ({ id, type })),
                  ),
                );
                setBusy(false);
                if (r) {
                  setChosen({});
                  onMade();
                }
              }}
            >
              Make {picked || ''} pick list{picked === 1 ? '' : 's'}
            </Btn>
          </>
        )
      }
      padded={false}
    >
      <ul className="divide-y divide-slate-100">
        {all.map((s) => (
          <li key={s.id}>
            <label className="flex cursor-pointer items-start gap-3 px-4 py-3 hover:bg-slate-50 sm:px-5">
              <input
                type="checkbox"
                className="mt-1 h-4 w-4 accent-navy"
                checked={Boolean(chosen[s.id])}
                disabled={!can('logistics:edit')}
                onChange={() => toggle(s.id, s.type)}
              />
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-navy">{s.number}</span>
                  <Badge tone={s.type === 'PO' ? 'navy' : s.type === 'MCF' ? 'success' : 'info'}>
                    {s.type === 'PO' ? 'Purchase order' : s.type === 'MCF' ? 'Fulfilled by Trustlon' : 'Trustlon order'}
                  </Badge>
                  {'speed' in s && s.speed !== 'STANDARD' && <Badge tone="warning">{s.speed === 'PRIORITY' ? 'Priority' : 'Expedited'}</Badge>}
                  {'paymentMode' in s && <Badge>{s.paymentMode === 'COD' ? 'COD' : 'Prepaid'}</Badge>}
                  {s.valuePaise > 5_000_000 && <Badge tone="warning">E-way bill</Badge>}
                </span>
                <span className="block truncate text-sm text-slate-600">{s.who}</span>
              </span>
              <span className="shrink-0 text-end text-sm">
                <span className="block font-medium tabular-nums text-navy">{count(s.units)} units</span>
                <span className="block text-xs text-slate-500">
                  {money(s.valuePaise)} · {date(s.createdAt)}
                </span>
              </span>
            </label>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/* Detail */

interface DraftPackage {
  key: number;
  kind: 'CASE' | 'PALLET';
  units: string;
  weightKg: string;
}

export function OutboundDetailPage({ id }: { id: string }) {
  const { can } = useAuth();
  const run = useAction();
  const { data, error, loading, reload, setData } = useApi<PickDetail>(`/admin/logistics/outbound/${id}`);
  const [code, setCode] = useState('');
  const [shortReason, setShortReason] = useState('');
  const [boxes, setBoxes] = useState<DraftPackage[]>([{ key: 1, kind: 'CASE', units: '', weightKg: '' }]);
  const [busy, setBusy] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const scanRef = useRef<HTMLInputElement>(null);

  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (loading && !data) return <Loading />;
  if (!data) return null;

  const editable = can('logistics:edit');
  const picking = data.status === 'OPEN' || data.status === 'PICKING';
  const units = data.lines.reduce((t, l) => t + l.quantity, 0);
  const picked = data.lines.reduce((t, l) => t + l.pickedQty, 0);
  const packed = data.packages.reduce((t, p) => t + p.units, 0);
  const short = units - picked;
  const boxUnits = boxes.reduce((t, b) => t + (Number(b.units) || 0), 0);
  const boxesOk =
    boxes.every((b) => Number(b.units) >= 1 && (!b.weightKg || Number(b.weightKg) > 0)) &&
    boxUnits <= picked - packed;

  const scan = async () => {
    const value = code.trim().toUpperCase();
    if (!value) return;
    setBusy(true);
    const r = await run(() => logisticsApi.scan(id, value));
    setBusy(false);
    if (r) setData(r);
    setCode('');
    scanRef.current?.focus();
  };

  return (
    <>
      <PageHeader
        back={{ href: '/outbound', label: 'Outbound' }}
        title={data.pickNumber}
        description={`${data.sourceType === 'PO' ? 'Purchase order' : 'Order'} ${data.sourceNumber}${data.shipTo ? ` → ${data.shipTo}` : ''}`}
        meta={
          <>
            <StatusBadge value={data.status} />
            {data.ewayBillNeeded && <Badge tone="warning">E-way bill needed</Badge>}
          </>
        }
        actions={
          editable &&
          data.status !== 'DISPATCHED' &&
          data.status !== 'CANCELLED' && (
            <Btn tone="danger" onClick={() => setCancelling(true)}>
              Cancel pick list
            </Btn>
          )
        }
      />
      <div className="space-y-6">
        <Card title="Summary">
          <KeyValues
            columns={3}
            items={[
              ['Warehouse', `${data.warehouse.code} · ${data.warehouse.name}`],
              ['Value', money(data.valuePaise)],
              ['Units', `${count(picked)} picked of ${count(units)}`],
              ['Picker', data.pickerName ?? '—'],
              ['Picked', data.pickedAt ? dateTime(data.pickedAt) : '—'],
              ['Packed', data.packedAt ? dateTime(data.packedAt) : '—'],
              ['Dispatched', data.dispatchedAt ? dateTime(data.dispatchedAt) : '—'],
              ['E-way bill', data.ewayBill ?? (data.ewayBillNeeded ? 'Needed before dispatch' : 'Not needed')],
            ]}
          />
        </Card>

        {picking && editable && (
          <Card
            title="Scan to pick"
            description="Scan the lot label (LOT-…) or a unit’s printed code. Each scan picks one unit."
          >
            <form
              className="flex flex-col gap-2 sm:flex-row sm:items-end"
              onSubmit={(e) => {
                e.preventDefault();
                void scan();
              }}
            >
              <div className="flex-1">
                <TextField
                  ref={scanRef}
                  label="Scan or type a code"
                  value={code}
                  autoFocus
                  autoComplete="off"
                  maxLength={80}
                  onChange={(e) => setCode(e.target.value)}
                />
              </div>
              <Btn type="submit" tone="primary" loading={busy} disabled={!code.trim()}>
                Pick
              </Btn>
            </form>
          </Card>
        )}

        <Card title="Lines" description="Walk the bins in this order." padded={false}>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3">Bin</th>
                  <th className="px-4 py-3">Product</th>
                  <th className="px-4 py-3">Lot</th>
                  <th className="px-4 py-3 text-end">Picked</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.lines.map((l) => (
                  <tr key={l.id} className={cn(!l.lotId && 'bg-amber-50/60')}>
                    <td className="px-4 py-3 font-mono text-xs">{l.binCode ?? '—'}</td>
                    <td className="px-4 py-3 text-navy">{l.productName}</td>
                    <td className="px-4 py-3 font-mono text-xs">
                      {l.lotCode ?? <span className="font-sans text-amber-700">Not in stock</span>}
                    </td>
                    <td
                      className={cn(
                        'px-4 py-3 text-end tabular-nums',
                        l.pickedQty === l.quantity ? 'text-emerald-700' : 'text-navy',
                      )}
                    >
                      {l.pickedQty} / {l.quantity}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {picking && editable && (
            <div className="space-y-3 border-t border-slate-100 p-4 sm:p-5">
              {short > 0 && picked > 0 && (
                <TextField
                  label={`${short} units not picked: why?`}
                  value={shortReason}
                  maxLength={300}
                  onChange={(e) => setShortReason(e.target.value)}
                />
              )}
              <div className="flex justify-end">
                <Btn
                  tone="primary"
                  loading={busy}
                  disabled={!picked || (short > 0 && shortReason.trim().length < 3)}
                  onClick={async () => {
                    setBusy(true);
                    const r = await run(() => logisticsApi.confirmPick(id, shortReason.trim()), 'Picking done');
                    setBusy(false);
                    if (r) setData(r);
                  }}
                >
                  Confirm picking
                </Btn>
              </div>
            </div>
          )}
        </Card>

        {(data.status === 'PICKED' || data.packages.length > 0) && (
          <Card
            title="Packing"
            description={`${count(packed)} of ${count(picked)} picked units packed. Each case or pallet gets an SSCC label.`}
            actions={
              data.packages.length > 0 && (
                <Btn size="sm" onClick={() => printLabels(data)}>
                  Print labels
                </Btn>
              )
            }
          >
            {data.packages.length > 0 && (
              <ul className="mb-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {data.packages.map((p, i) => (
                  <li key={p.id} className="rounded-lg border border-slate-200 p-3">
                    <p className="text-xs text-slate-500">
                      {p.kind === 'PALLET' ? 'Pallet' : 'Case'} {i + 1} · {p.units} units
                      {p.weightGrams ? ` · ${(p.weightGrams / 1000).toFixed(1)} kg` : ''}
                    </p>
                    <p className="mt-1 font-mono text-sm font-semibold text-navy">{p.label}</p>
                  </li>
                ))}
              </ul>
            )}
            {data.status === 'PICKED' && editable && (
              <div className="space-y-3">
                {boxes.map((b, i) => (
                  <div key={b.key} className="grid items-end gap-3 rounded-lg bg-slate-50 p-3 sm:grid-cols-4">
                    <SelectField
                      label={`Package ${data.packages.length + i + 1}`}
                      value={b.kind}
                      onChange={(kind) =>
                        setBoxes(boxes.map((x) => (x.key === b.key ? { ...x, kind: kind as 'CASE' | 'PALLET' } : x)))
                      }
                      options={[
                        { value: 'CASE', label: 'Case' },
                        { value: 'PALLET', label: 'Pallet' },
                      ]}
                    />
                    <TextField
                      label="Units inside"
                      inputMode="numeric"
                      value={b.units}
                      onChange={(e) =>
                        setBoxes(
                          boxes.map((x) =>
                            x.key === b.key ? { ...x, units: e.target.value.replace(/\D/g, '').slice(0, 6) } : x,
                          ),
                        )
                      }
                    />
                    <TextField
                      label="Weight (kg)"
                      inputMode="decimal"
                      value={b.weightKg}
                      onChange={(e) =>
                        setBoxes(
                          boxes.map((x) =>
                            x.key === b.key ? { ...x, weightKg: e.target.value.replace(/[^\d.]/g, '').slice(0, 7) } : x,
                          ),
                        )
                      }
                    />
                    <Btn
                      tone="ghost"
                      size="sm"
                      disabled={boxes.length === 1}
                      onClick={() => setBoxes(boxes.filter((x) => x.key !== b.key))}
                    >
                      Remove
                    </Btn>
                  </div>
                ))}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Btn
                    size="sm"
                    onClick={() =>
                      setBoxes([...boxes, { key: Math.max(...boxes.map((x) => x.key)) + 1, kind: 'CASE', units: '', weightKg: '' }])
                    }
                  >
                    Add package
                  </Btn>
                  <span className={cn('text-sm', boxUnits > picked - packed ? 'text-red-700' : 'text-slate-600')}>
                    {boxUnits} of {picked - packed} units left to pack
                  </span>
                  <Btn
                    tone="primary"
                    loading={busy}
                    disabled={!boxesOk}
                    onClick={async () => {
                      setBusy(true);
                      const r = await run(
                        () =>
                          logisticsApi.pack(
                            id,
                            boxes.map((b) => ({
                              kind: b.kind,
                              units: Number(b.units),
                              weightGrams: b.weightKg ? Math.round(Number(b.weightKg) * 1000) : undefined,
                            })),
                          ),
                        'Packed',
                      );
                      setBusy(false);
                      if (r) {
                        setData(r);
                        setBoxes([{ key: 1, kind: 'CASE', units: '', weightKg: '' }]);
                      }
                    }}
                  >
                    Save packages
                  </Btn>
                </div>
              </div>
            )}
          </Card>
        )}

        {data.status === 'PACKED' && editable && !data.shipment && (
          <BookShipment pick={data} onBooked={setData} />
        )}

        {data.shipment && (
          <Card
            title="Shipment"
            actions={
              <LinkBtn size="sm" href={`/shipments/${data.shipment.id}`}>
                Open shipment
              </LinkBtn>
            }
          >
            <KeyValues
              columns={3}
              items={[
                ['Shipment', data.shipment.shipmentNumber],
                ['Status', <StatusBadge key="s" value={data.shipment.status} label={SHIPMENT_LABELS[data.shipment.status]} />],
                [
                  'Carrier',
                  data.shipment.mode === 'HYPERLOCAL'
                    ? `Trustlon riders${data.shipment.rider ? ` · ${data.shipment.rider.name}` : ''}`
                    : `${data.shipment.courier?.name ?? '—'} · AWB ${data.shipment.awb ?? '—'}`,
                ],
                ['Freight', data.shipment.freightPaise === null ? '—' : money(data.shipment.freightPaise)],
              ]}
            />
          </Card>
        )}
      </div>
      <ReasonDialog
        open={cancelling}
        title={`Cancel ${data.pickNumber}?`}
        description={
          data.status === 'PICKED' || data.status === 'PACKED'
            ? 'Picked units go back to their lots and the order can get a new pick list.'
            : 'The order can get a new pick list.'
        }
        confirmLabel="Cancel pick list"
        tone="danger"
        onClose={() => setCancelling(false)}
        onConfirm={async (reason) => setData(await logisticsApi.cancelPick(id, reason))}
      />
    </>
  );
}

export const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** Opens a print view with one 100 × 150 mm SSCC label per package. */
function printLabels(data: PickDetail) {
  const win = window.open('', '_blank', 'noopener=no,width=480,height=720');
  if (!win) return;
  const labels = data.packages
    .map(
      (p, i) => `
      <section class="label">
        <p class="small">FROM ${escapeHtml(data.warehouse.name)} (${escapeHtml(data.warehouse.code)})</p>
        <p class="to">TO ${escapeHtml(data.shipTo ?? data.sourceNumber)}</p>
        <p class="small">${data.sourceType === 'PO' ? 'PO' : 'Order'} ${escapeHtml(data.sourceNumber)} · ${escapeHtml(data.pickNumber)}</p>
        <p class="small">${p.kind === 'PALLET' ? 'Pallet' : 'Case'} ${i + 1} of ${data.packages.length} · ${p.units} units${p.weightGrams ? ` · ${(p.weightGrams / 1000).toFixed(1)} kg` : ''}</p>
        <p class="small">SSCC</p>
        <p class="sscc">${escapeHtml(p.label)}</p>
        ${data.ewayBill ? `<p class="small">E-way bill ${escapeHtml(data.ewayBill)}</p>` : ''}
      </section>`,
    )
    .join('');
  win.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(data.pickNumber)} labels</title>
    <style>
      @page { size: 100mm 150mm; margin: 0; }
      body { margin: 0; font-family: Arial, sans-serif; color: #000; }
      .label { box-sizing: border-box; width: 100mm; height: 150mm; padding: 8mm; page-break-after: always; border: 1px dashed #999; }
      .small { font-size: 11px; margin: 0 0 6px; }
      .to { font-size: 18px; font-weight: bold; margin: 8px 0 12px; }
      .sscc { font-family: 'Courier New', monospace; font-size: 20px; font-weight: bold; letter-spacing: 1px; margin: 0 0 12px; }
      @media print { .label { border: 0; } }
    </style></head><body>${labels}<script>window.onload = () => window.print();</script></body></html>`);
  win.document.close();
}

/** Books the packed pick list: a courier from the price check with its AWB, or Trustlon riders. */
function BookShipment({ pick, onBooked }: { pick: PickDetail; onBooked: (p: PickDetail) => void }) {
  const run = useAction();
  const weight = pick.packages.reduce((t, p) => t + (p.weightGrams ?? 0), 0) || pick.packages.length * 500 || 500;
  const pincode = pick.destination?.pincode ?? null;
  const cod = pick.destination?.codPaise ?? 0;
  const { data: quote, error, loading } = useApi<Quote>(
    pincode
      ? `/admin/logistics/couriers/quote?warehouseId=${pick.warehouse.id}&pincode=${pincode}&weightGrams=${weight}&codPaise=${cod}`
      : null,
  );
  const [courierId, setCourierId] = useState('');
  const [awb, setAwb] = useState('');
  const [ewayBill, setEwayBill] = useState('');
  const [busy, setBusy] = useState(false);
  const chosen = quote?.options.find((o) => o.courierId === courierId) ?? null;
  const local = chosen?.kind === 'HYPERLOCAL';
  const ewayOk = !ewayBill || /^\d{12}$/.test(ewayBill);
  const awbOk = /^[A-Z0-9-]{6,40}$/.test(awb);
  const ready = Boolean(chosen) && ewayOk && (local || awbOk) && (!pick.ewayBillNeeded || Boolean(ewayBill));

  return (
    <Card
      title="Book shipment"
      description={
        pincode
          ? `To PIN ${pincode}${quote?.city ? ` (${quote.city})` : ''} · ${(weight / 1000).toFixed(1)} kg${cod ? ` · collect ${money(cod)} cash` : ''}`
          : 'No PIN code on this order: choose a courier and enter its AWB.'
      }
    >
      {error ? (
        <ErrorState error={error} />
      ) : loading ? (
        <Loading label="Checking couriers…" />
      ) : quote ? (
        <fieldset>
          <legend className="sr-only">Courier</legend>
          <ul className="space-y-2">
            {quote.options.map((o) => (
              <li key={o.courierId}>
                <label
                  className={cn(
                    'flex items-center gap-3 rounded-lg border p-3',
                    o.available ? 'cursor-pointer border-slate-200 hover:border-teal' : 'border-slate-100 bg-slate-50 opacity-70',
                    courierId === o.courierId && 'border-teal bg-teal-50',
                  )}
                >
                  <input
                    type="radio"
                    name="courier"
                    className="h-4 w-4 accent-navy"
                    disabled={!o.available}
                    checked={courierId === o.courierId}
                    onChange={() => setCourierId(o.courierId)}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-navy">{o.name}</span>
                      {o.kind === 'HYPERLOCAL' && <Badge tone="info">Same day</Badge>}
                      {o.score?.grade && <Badge tone={o.score.grade === 'A' ? 'success' : o.score.grade === 'D' ? 'danger' : 'neutral'}>Grade {o.score.grade}</Badge>}
                    </span>
                    <span className="block text-xs text-slate-500">
                      {o.available
                        ? `${o.tatDays ? `${o.tatDays} day${o.tatDays === 1 ? '' : 's'}` : 'Today'} · ${o.zone.toLowerCase()} zone${o.score?.onTimePercent != null ? ` · ${o.score.onTimePercent}% on time` : ''}`
                        : o.reason}
                    </span>
                  </span>
                  <span className="shrink-0 text-end text-sm tabular-nums text-navy">
                    {o.totalPaise === null ? '—' : money(o.totalPaise)}
                    {o.codChargePaise ? <span className="block text-xs text-slate-500">incl. COD {money(o.codChargePaise)}</span> : null}
                  </span>
                </label>
              </li>
            ))}
          </ul>
        </fieldset>
      ) : (
        <CourierSelect value={courierId} onChange={setCourierId} />
      )}
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        {!local && (
          <TextField
            label="AWB from the courier"
            value={awb}
            maxLength={40}
            hint="Book on the courier's portal and enter the AWB printed on the label."
            error={awb && !awbOk ? 'Use the AWB as printed' : undefined}
            onChange={(e) => setAwb(e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, ''))}
          />
        )}
        <TextField
          label={pick.ewayBillNeeded ? 'E-way bill number' : 'E-way bill number (optional)'}
          inputMode="numeric"
          value={ewayBill}
          maxLength={12}
          hint={pick.ewayBillNeeded ? 'Goods over ₹50,000 need an e-way bill before dispatch.' : undefined}
          error={ewayOk ? undefined : 'An e-way bill number has 12 digits'}
          onChange={(e) => setEwayBill(e.target.value.replace(/\D/g, ''))}
        />
      </div>
      <div className="mt-4 flex justify-end">
        <Btn
          tone="primary"
          loading={busy}
          disabled={!ready}
          onClick={async () => {
            setBusy(true);
            const r = await run(
              () =>
                logisticsApi.dispatch(pick.id, {
                  mode: local ? 'HYPERLOCAL' : 'COURIER',
                  courierId: local ? undefined : courierId,
                  awb: local ? undefined : awb,
                  ewayBill: ewayBill || undefined,
                }),
              local ? 'Booked for riders' : 'Shipment booked',
            );
            setBusy(false);
            if (r) onBooked(r);
          }}
        >
          {local ? 'Send to riders' : 'Book shipment'}
        </Btn>
      </div>
    </Card>
  );
}

/** Fallback when there is no PIN code to price: every active courier. */
function CourierSelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { data } = useApi<Courier[]>('/admin/logistics/couriers');
  return (
    <SelectField
      label="Courier"
      value={value}
      onChange={onChange}
      placeholder="Choose a courier"
      options={(data ?? []).filter((c) => c.active).map((c) => ({ value: c.id, label: c.name }))}
    />
  );
}

/* Pickup manifests (Outbound › Manifests) */

export function ManifestsView() {
  const { can } = useAuth();
  const run = useAction();
  const { warehouseId, current } = useWarehouse();
  const [status, setStatus] = useState<'OPEN' | 'HANDED_OVER' | ''>('');
  const [page, setPage] = useState(1);
  const { data, error, loading, reload } = useApi<
    Page<ManifestRow> & { ready: Array<{ courierId: string; courierName: string; shipments: number }> }
  >(`/admin/logistics/manifests${qs({ warehouseId, status, page })}`);
  const [busy, setBusy] = useState<string | null>(null);
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (loading && !data) return <Loading />;
  if (!data) return null;
  return (
    <div className="space-y-6">
      {can('shipments:create') && (
        <Card title="Ready for a manifest" description="Booked courier shipments waiting for the pickup van">
          {!current ? (
            <p className="text-sm text-slate-500">Choose a warehouse to make a manifest.</p>
          ) : data.ready.length === 0 ? (
            <p className="text-sm text-slate-500">Nothing booked is waiting.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {data.ready.map((r) => (
                <li key={r.courierId} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span className="text-navy">
                    <span className="font-medium">{r.courierName}</span> · {count(r.shipments)} shipments
                  </span>
                  <Btn
                    size="sm"
                    tone="primary"
                    loading={busy === r.courierId}
                    onClick={async () => {
                      setBusy(r.courierId);
                      const m = await run(() => shippingApi.createManifest(current.id, r.courierId), 'Manifest made');
                      setBusy(null);
                      if (m) window.location.href = `/outbound/manifests/${m.id}`;
                    }}
                  >
                    Make manifest
                  </Btn>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}
      <Toolbar>
        <FilterSelect
          label="Status"
          value={status}
          onChange={(v) => {
            setStatus(v);
            setPage(1);
          }}
          options={[
            { value: 'OPEN', label: 'Open' },
            { value: 'HANDED_OVER', label: 'Handed over' },
          ]}
        />
      </Toolbar>
      <DataTable
        caption="Pickup manifests"
        rows={data.items}
        rowKey={(m) => m.id}
        rowHref={(m) => `/outbound/manifests/${m.id}`}
        columns={[
          { key: 'no', header: 'Manifest', primary: true, cell: (m) => m.manifestNumber },
          { key: 'courier', header: 'Courier', cell: (m) => m.courier.name },
          { key: 'count', header: 'Shipments', align: 'end', cell: (m) => count(m.shipments) },
          {
            key: 'handed',
            header: 'Handed over',
            cell: (m) => (m.handedOverAt ? `${dateTime(m.handedOverAt)} to ${m.handedTo}` : '—'),
          },
          { key: 'status', header: 'Status', cell: (m) => <StatusBadge value={m.status} /> },
        ]}
        empty={<EmptyState title="No manifests" body="Make one when the courier's pickup is due." />}
      />
      <Pagination page={data.page} totalPages={data.totalPages} total={data.total} onPage={setPage} />
    </div>
  );
}

export function ManifestDetailPage({ id }: { id: string }) {
  const { can } = useAuth();
  const run = useAction();
  const { data, error, loading, reload, setData } = useApi<ManifestDetail>(`/admin/logistics/manifests/${id}`);
  const [handing, setHanding] = useState(false);
  const [handedTo, setHandedTo] = useState('');
  const [vehicle, setVehicle] = useState('');
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (loading && !data) return <Loading />;
  if (!data) return null;
  const open = data.status === 'OPEN';
  const totals = {
    packages: data.shipments.reduce((t, s) => t + s.packages, 0),
    weight: data.shipments.reduce((t, s) => t + (s.weightGrams ?? 0), 0),
    cod: data.shipments.reduce((t, s) => t + s.codPaise, 0),
  };
  return (
    <>
      <PageHeader
        back={{ href: '/outbound?status=MANIFESTS', label: 'Manifests' }}
        title={data.manifestNumber}
        description={`${data.courier.name} pickup from ${data.warehouse?.code ?? ''} ${data.warehouse?.name ?? ''}`}
        meta={<StatusBadge value={data.status} />}
        actions={
          <>
            <Btn onClick={() => printManifest(data)}>Print manifest</Btn>
            {open && can('shipments:edit') && (
              <Btn tone="primary" disabled={!data.shipments.length} onClick={() => setHanding(true)}>
                Hand over
              </Btn>
            )}
          </>
        }
      />
      <Card title="Summary" className="mb-6">
        <KeyValues
          columns={3}
          items={[
            ['Shipments', count(data.shipments.length)],
            ['Packages', count(totals.packages)],
            ['Weight', `${(totals.weight / 1000).toFixed(1)} kg`],
            ['Cash to collect', money(totals.cod)],
            ['Made by', data.createdByName ?? '—'],
            ['Handed over', data.handedOverAt ? `${dateTime(data.handedOverAt)} to ${data.handedTo}${data.vehicleNumber ? ` (${data.vehicleNumber})` : ''}` : '—'],
          ]}
        />
      </Card>
      <DataTable
        caption="Shipments on this manifest"
        rows={data.shipments}
        rowKey={(s) => s.id}
        rowHref={(s) => `/shipments/${s.id}`}
        columns={[
          { key: 'awb', header: 'AWB', primary: true, cell: (s) => s.awb ?? s.shipmentNumber },
          { key: 'for', header: 'For', cell: (s) => <span>{s.sourceNumber}<span className="block text-xs text-slate-500">{s.shipTo}</span></span> },
          { key: 'pkg', header: 'Packages', align: 'end', cell: (s) => count(s.packages) },
          { key: 'cod', header: 'COD', align: 'end', cell: (s) => (s.codPaise ? money(s.codPaise) : '—') },
          { key: 'status', header: 'Status', cell: (s) => <StatusBadge value={s.status} label={SHIPMENT_LABELS[s.status]} /> },
          {
            key: 'remove',
            header: '',
            align: 'end',
            hideOnMobile: true,
            cell: (s) =>
              open && can('shipments:edit') ? (
                <Btn
                  size="sm"
                  tone="ghost"
                  onClick={async () => {
                    const r = await run(() => shippingApi.removeFromManifest(id, s.id), 'Taken off the manifest');
                    if (r) setData(r);
                  }}
                >
                  Remove
                </Btn>
              ) : null,
          },
        ]}
      />
      <ReasonDialog
        open={handing}
        title="Hand over to the courier"
        description="Every shipment on this manifest counts as picked up, and customers see their orders as shipped."
        confirmLabel="Hand over"
        reasonRequired={false}
        reasonLabel="Note (optional)"
        canConfirm={handedTo.trim().length >= 2}
        onClose={() => setHanding(false)}
        onConfirm={async () => setData(await shippingApi.handover(id, handedTo.trim(), vehicle || undefined))}
      >
        <TextField label="Pickup person's name" value={handedTo} maxLength={80} onChange={(e) => setHandedTo(e.target.value)} />
        <TextField
          label="Vehicle number (optional)"
          value={vehicle}
          maxLength={20}
          onChange={(e) => setVehicle(e.target.value.toUpperCase().replace(/[^A-Z0-9 -]/g, ''))}
        />
      </ReasonDialog>
    </>
  );
}

/** A4 manifest for the pickup person to sign. */
function printManifest(m: ManifestDetail) {
  const win = window.open('', '_blank', 'width=900,height=700');
  if (!win) return;
  const rows = m.shipments
    .map(
      (s, i) => `<tr><td>${i + 1}</td><td>${escapeHtml(s.awb ?? s.shipmentNumber)}</td><td>${escapeHtml(s.sourceNumber)}</td><td>${escapeHtml(s.shipTo ?? '')}</td><td>${s.packages}</td><td>${((s.weightGrams ?? 0) / 1000).toFixed(1)}</td><td>${s.codPaise ? (s.codPaise / 100).toFixed(2) : '-'}</td><td>${escapeHtml(s.ewayBill ?? '')}</td></tr>`,
    )
    .join('');
  win.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(m.manifestNumber)}</title>
    <style>body{font-family:Arial,sans-serif;font-size:12px;margin:16mm}table{width:100%;border-collapse:collapse}td,th{border:1px solid #999;padding:4px;text-align:left}h1{font-size:18px;margin:0 0 4px}.sig{margin-top:40px;display:flex;justify-content:space-between}</style></head><body>
    <h1>Pickup manifest ${escapeHtml(m.manifestNumber)}</h1>
    <p>${escapeHtml(m.courier.name)} · From ${escapeHtml(m.warehouse?.name ?? '')}, ${escapeHtml([m.warehouse?.address, m.warehouse?.city, m.warehouse?.pincode].filter(Boolean).join(', '))} · ${new Date().toLocaleString('en-IN')}</p>
    <table><thead><tr><th>#</th><th>AWB</th><th>Order</th><th>Ship to</th><th>Pkgs</th><th>Kg</th><th>COD ₹</th><th>E-way bill</th></tr></thead><tbody>${rows}</tbody></table>
    <div class="sig"><div>Handed over by: ____________________</div><div>Received by (courier): ____________________</div></div>
    <script>window.onload = () => window.print();</script></body></html>`);
  win.document.close();
}
