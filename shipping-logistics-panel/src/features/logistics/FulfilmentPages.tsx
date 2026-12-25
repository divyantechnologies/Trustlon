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
  KeyValues,
  LinkBtn,
  Loading,
  PageHeader,
  Pagination,
  ReasonDialog,
  SearchInput,
  Stat,
  StatusBadge,
  Tabs,
  TextArea,
  Toolbar,
  useAction,
} from '@/components/ui';
import { Dialog, TextField } from '@/design-system';
import { useAuth } from '@/features/auth/auth-provider';
import { count, dateTime, humanize, money } from '@/lib/format';
import { qs } from '@/lib/http';
import { useApi, useQueryState } from '@/lib/use-api';
import {
  CHANNEL_LABELS,
  type CatalogueProduct,
  type FulfilmentChannel,
  type FulfilmentDetail,
  type FulfilmentRow,
  type FulfilmentStatus,
  fulfilmentApi,
  type Page,
  SHIPMENT_LABELS,
} from './api';
import { SelectField, useWarehouse, WarehousePicker } from './warehouse';
import { ProductCodes, ProductSearch, type SearchBy } from '@/components/ProductSearch';

const STATUS_TABS: Array<{ key: FulfilmentStatus | ''; label: string }> = [
  { key: '', label: 'All' },
  { key: 'PROCESSING', label: 'Processing' },
  { key: 'UNFULFILLABLE', label: 'Short of stock' },
  { key: 'ON_HOLD', label: 'On hold' },
  { key: 'SHIPPED', label: 'Shipped' },
  { key: 'DELIVERED', label: 'Delivered' },
  { key: 'RETURNED', label: 'Returned' },
  { key: 'CANCELLED', label: 'Cancelled' },
];

const STATUS_LABEL: Record<FulfilmentStatus, string> = {
  PROCESSING: 'Processing',
  UNFULFILLABLE: 'Short of stock',
  ON_HOLD: 'On hold',
  SHIPPED: 'Shipped',
  DELIVERED: 'Delivered',
  RETURNED: 'Returned',
  CANCELLED: 'Cancelled',
};

const SPEED_LABEL = { STANDARD: 'Standard', EXPEDITED: 'Expedited', PRIORITY: 'Priority (same day)' } as const;

export const PaymentBadge = ({ mode, codPaise }: { mode: 'PREPAID' | 'COD'; codPaise?: number }) =>
  mode === 'COD' ? (
    <Badge tone="warning">COD{codPaise ? ` ${money(codPaise)}` : ''}</Badge>
  ) : (
    <Badge tone="success">Prepaid · online</Badge>
  );

/** Fulfilled by Trustlon: orders from other sales channels shipped from the brand's stock here. */
export function FulfilmentList() {
  const { can } = useAuth();
  const { warehouseId } = useWarehouse();
  const [query, setQuery] = useQueryState({ status: '', channel: '', paymentMode: '', q: '', page: '1' });
  const [creating, setCreating] = useState(false);
  const [importing, setImporting] = useState(false);
  const { data, error, loading, reload } = useApi<
    Page<FulfilmentRow> & {
      totals: Record<string, number>;
      summary: { orders: number; valuePaise: number; feePaise: number; codPaise: number };
    }
  >(`/admin/logistics/fulfilment${qs({ warehouseId, ...query })}`);

  const columns: Array<Column<FulfilmentRow>> = [
    {
      key: 'no',
      header: 'Order',
      primary: true,
      cell: (o) => (
        <span>
          {o.orderNumber}
          <span className="block text-xs font-normal text-slate-500">
            {CHANNEL_LABELS[o.channel]} · {o.channelOrderRef}
          </span>
        </span>
      ),
    },
    { key: 'brand', header: 'Brand', hideOnMobile: true, cell: (o) => o.brand },
    {
      key: 'to',
      header: 'Ship to',
      cell: (o) => (
        <span>
          {o.shipToName}
          <span className="block text-xs text-slate-500">
            {o.shipToCity} {o.shipToPincode}
          </span>
        </span>
      ),
    },
    {
      key: 'units',
      header: 'Units · value',
      align: 'end',
      cell: (o) => (
        <span>
          {count(o.units)}
          <span className="block text-xs text-slate-500">{money(o.valuePaise)}</span>
        </span>
      ),
    },
    { key: 'pay', header: 'Payment', cell: (o) => <PaymentBadge mode={o.paymentMode} /> },
    {
      key: 'wh',
      header: 'From',
      hideOnMobile: true,
      cell: (o) => (
        <span>
          {o.warehouseCode ?? '—'}
          {o.speed !== 'STANDARD' && <span className="block text-xs text-amber-700">{SPEED_LABEL[o.speed]}</span>}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      cell: (o) => (
        <span>
          <StatusBadge value={o.status} label={STATUS_LABEL[o.status]} />
          {o.shipment && o.status === 'SHIPPED' && (
            <span className="mt-1 block text-xs text-slate-500">{SHIPMENT_LABELS[o.shipment.status]}</span>
          )}
          {(o.status === 'UNFULFILLABLE' || o.status === 'ON_HOLD') && o.holdReason && (
            <span className="mt-1 block max-w-56 text-xs text-slate-500">{o.holdReason}</span>
          )}
        </span>
      ),
    },
    { key: 'when', header: 'Received', hideOnMobile: true, cell: (o) => dateTime(o.createdAt) },
  ];

  return (
    <>
      <PageHeader
        title="Fulfilled by Trustlon"
        description="Brands sell on their own website, Amazon, Flipkart or in stores; Trustlon picks, packs and ships those orders from the brand's stock in our warehouses."
        actions={
          <>
            <WarehousePicker />
            {can('logistics:create') && (
              <>
                <Btn onClick={() => setImporting(true)}>Import CSV</Btn>
                <Btn tone="primary" onClick={() => setCreating(true)}>
                  New order
                </Btn>
              </>
            )}
          </>
        }
      />
      {data && (
        <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="Orders" value={count(data.summary.orders)} hint="Not counting cancelled" />
          <Stat label="Order value" value={money(data.summary.valuePaise)} />
          <Stat label="Fulfilment fees" value={money(data.summary.feePaise)} hint="Before shipping" />
          <Stat label="Cash on delivery" value={money(data.summary.codPaise)} />
        </div>
      )}
      <Tabs
        label="Order status"
        value={query.status as FulfilmentStatus | ''}
        onChange={(status) => setQuery({ status, page: '1' })}
        tabs={STATUS_TABS.map((t) => ({ ...t, count: t.key ? (data?.totals[t.key] ?? 0) : undefined }))}
      />
      <Toolbar>
        <SearchInput value={query.q} onChange={(q) => setQuery({ q, page: '1' })} placeholder="Order, channel reference, name or PIN" />
        <FilterSelect
          label="Channel"
          value={query.channel as FulfilmentChannel | ''}
          onChange={(channel) => setQuery({ channel, page: '1' })}
          options={Object.entries(CHANNEL_LABELS).map(([value, label]) => ({ value: value as FulfilmentChannel, label }))}
        />
        <FilterSelect
          label="Payment"
          value={query.paymentMode as 'PREPAID' | 'COD' | ''}
          onChange={(paymentMode) => setQuery({ paymentMode, page: '1' })}
          options={[
            { value: 'PREPAID', label: 'Prepaid (online)' },
            { value: 'COD', label: 'Cash on delivery' },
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
            caption="Channel orders"
            columns={columns}
            rows={data.items}
            rowKey={(o) => o.id}
            rowHref={(o) => `/fulfilment/${o.id}`}
            empty={<EmptyState title="No channel orders" body="Add one, import a CSV from Amazon or Flipkart, or connect a channel later." />}
          />
          <Pagination page={data.page} totalPages={data.totalPages} total={data.total} onPage={(page) => setQuery({ page: String(page) })} />
        </>
      ) : null}
      <CreateOrder open={creating} onClose={() => setCreating(false)} />
      <ImportOrders open={importing} onClose={() => setImporting(false)} onDone={reload} />
    </>
  );
}

interface DraftLine {
  key: number;
  productId: string;
  name: string;
  quantity: string;
  sellable: number;
}

function BrandSelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { data } = useApi<Array<{ id: string; name: string; trustlonId: string | null }>>('/admin/logistics/brands');
  return (
    <SelectField
      label="Brand"
      value={value}
      onChange={onChange}
      placeholder="Choose a brand"
      options={(data ?? []).map((b) => ({ value: b.id, label: b.trustlonId ? `${b.name} (${b.trustlonId})` : b.name }))}
    />
  );
}

function CreateOrder({ open, onClose }: { open: boolean; onClose: () => void }) {
  const run = useAction();
  const [f, setF] = useState({
    organizationId: '',
    channel: 'OWN_WEBSITE' as FulfilmentChannel,
    channelOrderRef: '',
    speed: 'STANDARD',
    paymentMode: 'PREPAID',
    shipToName: '',
    shipToPhone: '',
    shipToLine1: '',
    shipToLine2: '',
    shipToCity: '',
    shipToState: '',
    shipToPincode: '',
  });
  const [lines, setLines] = useState<DraftLine[]>([]);
  const [search, setSearch] = useState<{ q: string; by: SearchBy }>({ q: '', by: 'all' });
  const [found, setFound] = useState<CatalogueProduct[]>([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!f.organizationId) return setFound([]);
    const t = window.setTimeout(() => {
      fulfilmentApi.catalogue(f.organizationId, search.q, search.by).then(setFound).catch(() => setFound([]));
    }, 250);
    return () => window.clearTimeout(t);
  }, [search, f.organizationId]);
  const set = (k: keyof typeof f, v: string) => setF({ ...f, [k]: v });
  const ok =
    f.organizationId &&
    f.channelOrderRef.trim().length >= 2 &&
    f.shipToName.trim().length >= 2 &&
    /^\+?\d{10,15}$/.test(f.shipToPhone.replace(/[\s-]/g, '')) &&
    f.shipToLine1.trim().length >= 3 &&
    f.shipToCity.trim().length >= 2 &&
    f.shipToState.trim().length >= 2 &&
    /^[1-9]\d{5}$/.test(f.shipToPincode) &&
    lines.length > 0 &&
    lines.every((l) => Number(l.quantity) >= 1);
  return (
    <Dialog open={open} title="New channel order" onClose={() => !busy && onClose()} className="sm:max-w-3xl">
      <form
        className="space-y-5"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!ok) return;
          setBusy(true);
          const r = await run(
            () =>
              fulfilmentApi.create({
                ...f,
                shipToLine2: f.shipToLine2 || undefined,
                lines: lines.map((l) => ({ productId: l.productId, quantity: Number(l.quantity) })),
              }),
            'Order received',
          );
          setBusy(false);
          if (r) window.location.href = `/fulfilment/${r.id}`;
        }}
      >
        <fieldset className="grid gap-4 sm:grid-cols-2">
          <legend className="mb-2 text-sm font-semibold text-navy">Order</legend>
          <BrandSelect value={f.organizationId} onChange={(v) => { set('organizationId', v); setLines([]); }} />
          <SelectField
            label="Sold on"
            value={f.channel}
            onChange={(v) => set('channel', v)}
            options={Object.entries(CHANNEL_LABELS).map(([value, label]) => ({ value, label }))}
          />
          <TextField label="Channel order number" value={f.channelOrderRef} maxLength={60} placeholder="e.g. 408-1234567-0012" onChange={(e) => set('channelOrderRef', e.target.value)} />
          <SelectField
            label="Payment"
            value={f.paymentMode}
            onChange={(v) => set('paymentMode', v)}
            options={[
              { value: 'PREPAID', label: 'Prepaid (paid online)' },
              { value: 'COD', label: 'Cash on delivery' },
            ]}
          />
          <SelectField
            label="Speed"
            value={f.speed}
            onChange={(v) => set('speed', v)}
            options={Object.entries(SPEED_LABEL).map(([value, label]) => ({ value, label }))}
          />
        </fieldset>
        <fieldset className="grid gap-4 sm:grid-cols-2">
          <legend className="mb-2 text-sm font-semibold text-navy">Ship to</legend>
          <TextField label="Name" value={f.shipToName} maxLength={100} onChange={(e) => set('shipToName', e.target.value)} />
          <TextField label="Mobile" inputMode="tel" value={f.shipToPhone} maxLength={16} onChange={(e) => set('shipToPhone', e.target.value)} />
          <TextField label="Address" value={f.shipToLine1} maxLength={200} onChange={(e) => set('shipToLine1', e.target.value)} />
          <TextField label="Address line 2 (optional)" value={f.shipToLine2} maxLength={200} onChange={(e) => set('shipToLine2', e.target.value)} />
          <TextField label="City" value={f.shipToCity} maxLength={80} onChange={(e) => set('shipToCity', e.target.value)} />
          <TextField label="State" value={f.shipToState} maxLength={60} onChange={(e) => set('shipToState', e.target.value)} />
          <TextField label="PIN code" inputMode="numeric" value={f.shipToPincode} maxLength={6} onChange={(e) => set('shipToPincode', e.target.value.replace(/\D/g, ''))} />
        </fieldset>
        <fieldset className="space-y-3">
          <legend className="mb-2 text-sm font-semibold text-navy">Products</legend>
          {!f.organizationId ? (
            <p className="text-sm text-slate-500">Choose the brand first.</p>
          ) : (
            <>
              <div>
                <p className="mb-1.5 text-sm font-medium text-navy">Find a product</p>
                <ProductSearch value={search.q} by={search.by} onChange={setSearch} suggestions={false} />
              </div>
              {found.length > 0 && (
                <ul className="max-h-48 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200">
                  {found.map((p) => (
                    <li key={p.id}>
                      <button
                        type="button"
                        disabled={lines.some((l) => l.productId === p.id)}
                        onClick={() => setLines([...lines, { key: Date.now(), productId: p.id, name: p.name, quantity: '1', sellable: p.sellable }])}
                        className="flex w-full items-center justify-between gap-2 px-3 py-2 text-start text-sm hover:bg-slate-50 disabled:opacity-50"
                      >
                        <span className="min-w-0">
                          <span className="block truncate text-navy">{p.name}</span>
                          <ProductCodes brand={p.brand} sku={p.sku} tuin={p.tuin} />
                        </span>
                        <span className={p.sellable ? 'text-xs text-teal-600' : 'text-xs text-red-700'}>
                          {p.sellable} ready · {money(p.pricePaise)}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {lines.map((l) => (
                <div key={l.key} className="flex items-end gap-3 rounded-lg border border-slate-200 p-3">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium text-navy">{l.name}</p>
                    <p className={Number(l.quantity) > l.sellable ? 'text-xs text-amber-700' : 'text-xs text-slate-500'}>
                      {l.sellable} ready to sell{Number(l.quantity) > l.sellable ? ': the order will wait for stock' : ''}
                    </p>
                  </div>
                  <div className="w-24">
                    <TextField label="Units" inputMode="numeric" value={l.quantity} onChange={(e) => setLines(lines.map((x) => (x.key === l.key ? { ...x, quantity: e.target.value.replace(/\D/g, '').slice(0, 5) } : x)))} />
                  </div>
                  <Btn size="sm" tone="ghost" onClick={() => setLines(lines.filter((x) => x.key !== l.key))}>
                    Remove
                  </Btn>
                </div>
              ))}
            </>
          )}
        </fieldset>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Btn onClick={onClose} disabled={busy}>
            Cancel
          </Btn>
          <Btn type="submit" tone="primary" loading={busy} disabled={!ok}>
            Send to Trustlon
          </Btn>
        </div>
      </form>
    </Dialog>
  );
}

const CSV_SAMPLE =
  'channel_order_ref,channel,payment,speed,name,phone,address,city,state,pincode,product_id,quantity,unit_price\n408-1234567-0012,AMAZON,PREPAID,STANDARD,Neha Gupta,9876500001,12 MG Road,Bengaluru,Karnataka,560001,<product id>,2,499';

function ImportOrders({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const run = useAction();
  const [orgId, setOrgId] = useState('');
  const [csv, setCsv] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ created: number; failed: Array<{ ref: string; error: string }> } | null>(null);
  return (
    <Dialog open={open} title="Import channel orders" onClose={() => !busy && onClose()} className="sm:max-w-2xl">
      <div className="space-y-4">
        <BrandSelect value={orgId} onChange={setOrgId} />
        <TextArea
          label="CSV (one row per product; rows with the same order number make one order)"
          value={csv}
          onChange={setCsv}
          rows={6}
          maxLength={500_000}
          placeholder={CSV_SAMPLE}
          hint="Product id is on Inventory › Products. Payment: PREPAID or COD. Speed: STANDARD, EXPEDITED or PRIORITY."
        />
        <label className="inline-flex cursor-pointer items-center">
          <input type="file" accept=".csv,text/csv,text/plain" className="sr-only" onChange={async (e) => { const file = e.target.files?.[0]; if (file) setCsv(await file.text()); }} />
          <span className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-navy hover:bg-slate-50">Choose CSV file</span>
        </label>
        {result && (
          <div className="rounded-lg bg-slate-50 p-3 text-sm">
            <p className="font-medium text-navy">{result.created} orders created</p>
            {result.failed.map((f) => (
              <p key={f.ref} className="text-red-700">
                {f.ref}: {f.error}
              </p>
            ))}
          </div>
        )}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Btn onClick={onClose} disabled={busy}>
            Close
          </Btn>
          <Btn
            tone="primary"
            loading={busy}
            disabled={!orgId || csv.trim().length < 10}
            onClick={async () => {
              setBusy(true);
              const r = await run(() => fulfilmentApi.importCsv(orgId, csv));
              setBusy(false);
              if (r) {
                setResult(r);
                onDone();
              }
            }}
          >
            Import
          </Btn>
        </div>
      </div>
    </Dialog>
  );
}

export function FulfilmentDetailPage({ id }: { id: string }) {
  const { can } = useAuth();
  const run = useAction();
  const { data, error, loading, reload, setData } = useApi<FulfilmentDetail>(`/admin/logistics/fulfilment/${id}`);
  const [dialog, setDialog] = useState<'hold' | 'cancel' | null>(null);
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (loading && !data) return <Loading />;
  if (!data) return null;
  const editable = can('logistics:edit');
  const open = ['PROCESSING', 'ON_HOLD', 'UNFULFILLABLE'].includes(data.status);
  const steps: Array<[string, boolean]> = [
    ['Received', true],
    ['Stock set aside', ['PROCESSING', 'SHIPPED', 'DELIVERED', 'RETURNED'].includes(data.status)],
    ['Picked and packed', Boolean(data.pickList && ['PACKED', 'DISPATCHED'].includes(data.pickList.status))],
    ['Shipped', Boolean(data.shippedAt)],
    ['Delivered', data.status === 'DELIVERED'],
  ];
  return (
    <>
      <PageHeader
        back={{ href: '/fulfilment', label: 'Fulfilled by Trustlon' }}
        title={data.orderNumber}
        description={`${CHANNEL_LABELS[data.channel]} order ${data.channelOrderRef} · ${data.brand?.name ?? ''}`}
        meta={
          <>
            <StatusBadge value={data.status} label={STATUS_LABEL[data.status]} />
            <PaymentBadge mode={data.paymentMode} codPaise={data.codPaise} />
            {data.speed !== 'STANDARD' && <Badge tone="info">{SPEED_LABEL[data.speed]}</Badge>}
          </>
        }
        actions={
          <>
            {data.shipment && <LinkBtn href={`/shipments/${data.shipment.id}`}>Shipment</LinkBtn>}
            {data.pickList && <LinkBtn href={`/outbound/${data.pickList.id}`}>Pick list</LinkBtn>}
            {editable && (data.status === 'UNFULFILLABLE' || data.status === 'ON_HOLD') && (
              <Btn
                tone="primary"
                onClick={async () => {
                  const r = await run(() => fulfilmentApi.retry(id));
                  if (r) setData(r);
                }}
              >
                Check stock again
              </Btn>
            )}
            {editable && data.status === 'PROCESSING' && !data.pickList && <Btn onClick={() => setDialog('hold')}>Hold</Btn>}
            {editable && open && !data.pickList && (
              <Btn tone="danger" onClick={() => setDialog('cancel')}>
                Cancel
              </Btn>
            )}
          </>
        }
      />
      <div className="space-y-6">
        <Card>
          <ol className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            {steps.map(([label, done], i) => (
              <li key={label} className={done ? 'rounded-lg bg-teal-50 p-3' : 'rounded-lg bg-slate-50 p-3'}>
                <p className={done ? 'text-xs font-semibold text-teal-600' : 'text-xs font-semibold text-slate-400'}>
                  {done ? '✓' : i + 1} {label}
                </p>
              </li>
            ))}
          </ol>
          {(data.status === 'UNFULFILLABLE' || data.status === 'ON_HOLD') && data.holdReason && (
            <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">{data.holdReason}</p>
          )}
          {data.status === 'CANCELLED' && data.cancelReason && (
            <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">Cancelled: {data.cancelReason}</p>
          )}
        </Card>
        <div className="grid gap-6 lg:grid-cols-2">
          <Card title="Ship to">
            <KeyValues
              columns={1}
              items={[
                ['Customer', `${data.shipToName} · ${data.shipToPhone}`],
                ['Address', [data.shipToLine1, data.shipToLine2, data.shipToCity, data.shipToState, data.shipToPincode].filter(Boolean).join(', ')],
                ['From', data.warehouse ? `${data.warehouse.code} · ${data.warehouse.name}` : 'Not chosen yet'],
                ['Received', `${dateTime(data.createdAt)}${data.createdByName ? ` by ${data.createdByName}` : ''}`],
              ]}
            />
          </Card>
          <Card title="Fees" description="What Trustlon charges the brand for this order">
            <KeyValues
              columns={1}
              items={[
                ['Order handling', money(data.fees.orderPaise)],
                ['Pick and pack', money(data.fees.unitsPaise)],
                ['Speed', data.fees.speedPaise ? money(data.fees.speedPaise) : '—'],
                ['Shipping', data.fees.shippingPaise === null ? 'Added when booked' : money(data.fees.shippingPaise)],
                ['Total', <strong key="t">{money(data.fees.totalWithShippingPaise)}</strong>],
              ]}
            />
          </Card>
        </div>
        <Card title="Products" padded={false}>
          <DataTable
            caption="Order lines"
            rows={data.lines}
            rowKey={(l) => l.id}
            rowHref={(l) => `/inventory/products/${l.productId}`}
            columns={[
              { key: 'p', header: 'Product', primary: true, cell: (l) => l.productName },
              { key: 'q', header: 'Units', align: 'end', cell: (l) => count(l.quantity) },
              { key: 'v', header: 'Price', align: 'end', cell: (l) => money(l.unitPricePaise) },
              { key: 's', header: 'Ready to sell now', align: 'end', cell: (l) => <span className={l.sellable >= l.quantity ? 'text-teal-600' : 'text-amber-700'}>{count(l.sellable)}</span> },
            ]}
          />
        </Card>
        {data.shipment && (
          <Card title="Shipment">
            <KeyValues
              columns={3}
              items={[
                ['Shipment', data.shipment.shipmentNumber],
                ['Status', SHIPMENT_LABELS[data.shipment.status]],
                ['Carrier', data.shipment.mode === 'HYPERLOCAL' ? 'Trustlon riders' : `${data.shipment.courier?.name ?? '—'} · ${data.shipment.awb ?? ''}`],
                ['Cash', data.paymentMode === 'COD' ? humanize(data.shipment.codStatus) : 'Prepaid'],
                ['Delivered', data.shipment.deliveredAt ? dateTime(data.shipment.deliveredAt) : '—'],
                ['Tracking', data.shipment.trackingUrl ? <a key="t" href={data.shipment.trackingUrl} target="_blank" rel="noopener noreferrer" className="text-teal-600 hover:underline">Courier page</a> : '—'],
              ]}
            />
          </Card>
        )}
        {data.status === 'PROCESSING' && !data.pickList && (
          <p className="text-sm text-slate-600">
            Next: the warehouse makes a pick list for it in Outbound › To pick list.
          </p>
        )}
      </div>
      <ReasonDialog
        open={dialog === 'hold'}
        title="Hold this order?"
        description="The warehouse won't pick it until you check stock again."
        confirmLabel="Hold"
        onClose={() => setDialog(null)}
        onConfirm={async (reason) => setData(await fulfilmentApi.hold(id, reason))}
      />
      <ReasonDialog
        open={dialog === 'cancel'}
        title="Cancel this order?"
        description="Tell the channel too. The stock set aside becomes free again."
        confirmLabel="Cancel order"
        tone="danger"
        onClose={() => setDialog(null)}
        onConfirm={async (reason) => setData(await fulfilmentApi.cancel(id, reason))}
      />
    </>
  );
}
