'use client';

import { CheckCircle2, CircleAlert } from 'lucide-react';
import { useEffect, useState } from 'react';
import { percent, qs, rupees, rupeesWhole } from '@/lib/seller-api';
import { HEALTH, type Scorecards, type SellerProduct, type SellerProducts, type SellerSettings, sellerShip } from '@/lib/self-ship';
import { ProductSearch, type SearchBy } from './ProductSearch';
import { SelfShipShell, useLoad, useSeller } from './SelfShipShell';
import { btn, btnSecondary, Card, Field, input, Pill, Stat, Table, useRun } from './ui';

/* Products and stock */

function Products() {
  const { vendorId } = useSeller();
  const run = useRun();
  const [search, setSearch] = useState<{ q: string; by: SearchBy }>({ q: '', by: 'all' });
  const [filter, setFilter] = useState<'' | 'out' | 'low' | 'no_sku'>('');
  const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [search, filter, vendorId]);
  const { data, error, loading, setData } = useLoad<SellerProducts>(
    `/seller/self-ship/products${qs({ q: search.q, by: search.q ? search.by : '', filter, vendorId, page, pageSize: 25 })}`,
  );
  const [edit, setEdit] = useState<Record<string, { sku: string; stock: string }>>({});
  const replace = (p: SellerProduct) =>
    data && setData({ ...data, items: data.items.map((x) => (x.id === p.id ? { ...x, ...p } : x)) });
  const save = async (p: SellerProduct) => {
    const e = edit[p.id];
    if (!e) return;
    const body: { sku?: string; stock?: number } = {};
    if (e.sku.trim() !== (p.sku ?? '')) body.sku = e.sku.trim();
    if (!p.warehouseManaged && e.stock !== String(p.stock)) body.stock = Number(e.stock) || 0;
    if (!Object.keys(body).length) return setEdit(({ [p.id]: _, ...rest }) => rest);
    const r = await run(() => sellerShip.saveProduct(p.id, body), 'Saved');
    if (r) {
      replace(r as SellerProduct);
      setEdit(({ [p.id]: _, ...rest }) => rest);
    }
  };
  const c = data?.counts;
  const FILTERS = [
    { key: '' as const, label: 'All products', n: c?.all },
    { key: 'out' as const, label: 'Out of stock', n: c?.out },
    { key: 'low' as const, label: 'Running low (5 or less)', n: c?.low },
    { key: 'no_sku' as const, label: 'No SKU yet', n: c?.noSku },
  ];
  return (
    <div className="grid gap-5">
      <p className="rounded-xl border border-border bg-surface px-4 py-3 text-sm text-muted">
        With self-ship the stock is yours: what you enter here is what customers can buy. Every product has a <strong className="text-text">TUIN</strong> (Trustlon Unique ID, the same everywhere on Trustlon) and can have your own <strong className="text-text">SKU</strong>, printed on the packing slip.
      </p>
      <div className="flex flex-wrap gap-2">
        {FILTERS.map((f) => (
          <button
            key={f.key || 'all'}
            type="button"
            onClick={() => setFilter(f.key)}
            aria-pressed={filter === f.key}
            className={`rounded-pill border px-3 text-sm ${filter === f.key ? 'border-primary bg-primary text-on-primary' : 'border-border bg-surface text-text hover:bg-primary-soft'}`}
          >
            {f.label}
            {f.n !== undefined && ` · ${f.n}`}
          </button>
        ))}
      </div>
      <ProductSearch value={search.q} by={search.by} onChange={setSearch} vendorId={vendorId || undefined} />
      {error ? (
        <p className="rounded-xl bg-error-soft px-4 py-3 text-sm text-error">{error}</p>
      ) : loading && !data ? (
        <p className="py-10 text-center text-sm text-muted">Loading products…</p>
      ) : data ? (
        <>
          <Table
            rows={data.items}
            rowKey={(p) => p.id}
            empty="No products match."
            cols={[
              {
                key: 'n',
                header: 'Product',
                cell: (p) => (
                  <span className="block min-w-48">
                    <span className="block font-semibold text-panel-deep">{p.name}</span>
                    <span className="block text-xs text-muted">
                      {[p.brand, rupees(p.pricePaise), p.status === 'LIVE' ? null : p.status.toLowerCase().replace(/_/g, ' ')].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                ),
              },
              { key: 't', header: 'TUIN', cell: (p) => <span className="font-mono text-xs font-semibold text-panel-deep">{p.tuin}</span> },
              {
                key: 's',
                header: 'SKU',
                cell: (p) =>
                  edit[p.id] ? (
                    <input aria-label={`SKU for ${p.name}`} className={`${input} w-36`} value={edit[p.id].sku} maxLength={64} onChange={(e) => setEdit({ ...edit, [p.id]: { ...edit[p.id], sku: e.target.value } })} />
                  ) : p.sku ? (
                    <span className="font-mono text-xs">{p.sku}</span>
                  ) : (
                    <Pill tone="warning">Add SKU</Pill>
                  ),
              },
              {
                key: 'q',
                header: 'Stock',
                cell: (p) =>
                  edit[p.id] && !p.warehouseManaged ? (
                    <input aria-label={`Stock for ${p.name}`} inputMode="numeric" className={`${input} w-24`} value={edit[p.id].stock} onChange={(e) => setEdit({ ...edit, [p.id]: { ...edit[p.id], stock: e.target.value.replace(/\D/g, '').slice(0, 7) } })} />
                  ) : (
                    <span className="block">
                      <span className={`font-semibold tabular-nums ${p.stock === 0 ? 'text-error' : p.stock <= 5 ? 'text-warning' : 'text-text'}`}>{p.stock}</span>
                      {p.warehouseManaged && <span className="block text-xs text-muted">Set by Trustlon warehouse</span>}
                    </span>
                  ),
              },
              { key: 'o', header: 'In open orders', align: 'end', cell: (p) => (p.toShip ? <span className="font-semibold">{p.toShip}</span> : <span className="text-muted">0</span>) },
              {
                key: 'e',
                header: '',
                cell: (p) =>
                  edit[p.id] ? (
                    <span className="flex gap-2">
                      <button type="button" className={btn} onClick={() => void save(p)}>
                        Save
                      </button>
                      <button type="button" className={btnSecondary} onClick={() => setEdit(({ [p.id]: _, ...rest }) => rest)}>
                        Cancel
                      </button>
                    </span>
                  ) : (
                    <button type="button" className={btnSecondary} onClick={() => setEdit({ ...edit, [p.id]: { sku: p.sku ?? '', stock: String(p.stock) } })}>
                      Edit
                    </button>
                  ),
              },
            ]}
          />
          {data.total > data.pageSize && (
            <div className="flex items-center justify-between text-sm text-muted">
              <span>
                Page {data.page} of {Math.ceil(data.total / data.pageSize)}
              </span>
              <span className="flex gap-2">
                <button type="button" className={btnSecondary} disabled={page <= 1} onClick={() => setPage(page - 1)}>
                  Previous
                </button>
                <button type="button" className={btnSecondary} disabled={page * data.pageSize >= data.total} onClick={() => setPage(page + 1)}>
                  Next
                </button>
              </span>
            </div>
          )}
        </>
      ) : null}
    </div>
  );
}

export function ProductsView() {
  return (
    <SelfShipShell title="Products and stock" description="Your stock, SKU and TUIN for every product. Search by title, product ID, brand, SKU or TUIN.">
      <Products />
    </SelfShipShell>
  );
}

/* Performance */

function Performance() {
  const { vendorId } = useSeller();
  const { data, error } = useLoad<Scorecards>(`/seller/self-ship/performance${qs({ vendorId })}`);
  if (error) return <p className="rounded-xl bg-error-soft px-4 py-3 text-sm text-error">{error}</p>;
  if (!data) return <p className="py-10 text-center text-sm text-muted">Loading…</p>;
  const t = data.targets;
  const metric = (label: string, value: number | null, target: { max?: number; min?: number }, help: string) => {
    const bad = value !== null && (target.max !== undefined ? value > target.max : value < (target.min ?? 0));
    return (
      <div className={`rounded-xl border p-4 ${bad ? 'border-error bg-error-soft' : 'border-border bg-bg'}`}>
        <p className="text-sm text-muted">{label}</p>
        <p className={`mt-1 font-heading text-2xl font-semibold tabular-nums ${bad ? 'text-error' : 'text-panel-deep'}`}>{percent(value)}</p>
        <p className="mt-1 text-xs text-muted">
          Target {target.max !== undefined ? `below ${percent(target.max)}` : `${percent(target.min)} or more`} · {help}
        </p>
      </div>
    );
  };
  return (
    <div className="grid gap-6">
      {data.items.map((s) => (
        <Card key={s.vendorId} title={s.name} description={`Last 30 days · ${s.orders} orders · ${s.shipped} handed over · ${s.delivered} delivered`} action={<Pill tone={HEALTH[s.health].tone}>{HEALTH[s.health].label}</Pill>}>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {metric('Cancelled by you', s.cancelRate, t.cancelRate, 'keep stock up to date')}
            {metric('Late dispatch', s.lateDispatchRate, t.lateDispatchRate, `hand over within ${s.handlingDays} working day${s.handlingDays > 1 ? 's' : ''}`)}
            {metric('Valid tracking', s.validTrackingRate, t.validTrackingRate, 'AWB and tracking updates')}
            {metric('Delivered on time', s.onTimeDeliveryRate, t.onTimeDeliveryRate, 'by the promised date')}
          </div>
          <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat label="Open orders" value={s.open} />
            <Stat label="Confirmed late" value={percent(s.lateAcceptRate)} />
            <Stat label="Returned to you (RTO)" value={percent(s.rtoRate)} />
            <Stat label="COD with couriers" value={rupeesWhole(s.codPendingPaise)} />
          </div>
          {s.breaches.length > 0 && (
            <p className="mt-4 rounded-xl border border-warning bg-warning-soft px-4 py-3 text-sm text-warning">
              Below target on {s.breaches.length} measure{s.breaches.length > 1 ? 's' : ''}. Sellers who stay below target can lose self-ship and move to Fulfilled by Trustlon.
            </p>
          )}
        </Card>
      ))}
    </div>
  );
}

export function PerformanceView() {
  return (
    <SelfShipShell title="Performance" description="How your self-ship orders are doing against Trustlon’s targets.">
      <Performance />
    </SelfShipShell>
  );
}

/* Settings and readiness */

function Settings() {
  const { stores, vendorId } = useSeller();
  const store = vendorId || stores[0].id;
  const run = useRun();
  const { data, error, setData } = useLoad<SellerSettings>(`/seller/self-ship/settings${qs({ vendorId: store })}`);
  const [f, setF] = useState({ pickupAddress: '', pickupPincode: '', pickupContactName: '', pickupPhone: '', handlingDays: '1', selfShipMethod: 'TRUSTLON_COURIER', selfShipCod: true, deliveryCutoffTime: '' });
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (data)
      setF({
        pickupAddress: data.pickupAddress ?? '',
        pickupPincode: data.pickupPincode ?? '',
        pickupContactName: data.pickupContactName ?? '',
        pickupPhone: data.pickupPhone ?? '',
        handlingDays: String(data.handlingDays),
        selfShipMethod: data.selfShipMethod,
        selfShipCod: data.selfShipCod,
        deliveryCutoffTime: data.deliveryCutoffTime ?? '',
      });
  }, [data]);
  if (error) return <p className="rounded-xl bg-error-soft px-4 py-3 text-sm text-error">{error}</p>;
  if (!data) return <p className="py-10 text-center text-sm text-muted">Loading…</p>;
  const set = (k: keyof typeof f, v: string | boolean) => setF({ ...f, [k]: v });
  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
      <Card title="Ready to self-ship?" description={data.ready ? 'Everything is in place.' : 'Finish these to ship orders smoothly.'}>
        <ul className="grid gap-3">
          {data.checklist.map((c) => (
            <li key={c.key} className="flex gap-3">
              {c.done ? <CheckCircle2 size={20} className="mt-0.5 shrink-0 text-success" aria-label="Done" /> : <CircleAlert size={20} className="mt-0.5 shrink-0 text-warning" aria-label="To do" />}
              <span>
                <span className="block text-sm font-semibold text-text">{c.label}</span>
                <span className="block text-xs text-muted">{c.help}</span>
              </span>
            </li>
          ))}
        </ul>
      </Card>
      <Card
        title={`Pickup and shipping: ${data.displayName}`}
        description={!vendorId && stores.length > 1 ? 'Showing your first store. Choose another store at the top to change its settings.' : undefined}
      >
        <form
          className="grid gap-4"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            const r = await run(
              () =>
                sellerShip.saveSettings(store, {
                  ...f,
                  handlingDays: Number(f.handlingDays),
                  deliveryCutoffTime: f.deliveryCutoffTime || undefined,
                }),
              'Settings saved',
            );
            setBusy(false);
            if (r) setData(r);
          }}
        >
          <Field label="Pickup address" hint="Where the courier collects parcels; printed as the “From” address.">
            <input className={input} value={f.pickupAddress} maxLength={240} onChange={(e) => set('pickupAddress', e.target.value)} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="PIN code" hint={data.pickupCity ? `${data.pickupCity}, ${data.pickupState}` : undefined}>
              <input className={input} inputMode="numeric" value={f.pickupPincode} maxLength={6} onChange={(e) => set('pickupPincode', e.target.value.replace(/\D/g, ''))} />
            </Field>
            <Field label="Daily cut-off (optional)" hint="Orders after this time count from the next day.">
              <input className={input} type="time" value={f.deliveryCutoffTime} onChange={(e) => set('deliveryCutoffTime', e.target.value)} />
            </Field>
            <Field label="Pickup contact name">
              <input className={input} value={f.pickupContactName} maxLength={80} onChange={(e) => set('pickupContactName', e.target.value)} />
            </Field>
            <Field label="Pickup phone">
              <input className={input} inputMode="tel" value={f.pickupPhone} maxLength={14} onChange={(e) => set('pickupPhone', e.target.value)} />
            </Field>
            <Field label="Handling time" hint="Working days you need to hand each parcel to the courier.">
              <select className={input} value={f.handlingDays} onChange={(e) => set('handlingDays', e.target.value)}>
                {[1, 2, 3, 4, 5].map((n) => (
                  <option key={n} value={n}>
                    {n} working day{n > 1 ? 's' : ''}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Usual courier" hint={f.selfShipMethod === 'TRUSTLON_COURIER' ? 'Trustlon books it; the courier picks up from you.' : 'You book it and enter the tracking number (AWB).'}>
              <select className={input} value={f.selfShipMethod} onChange={(e) => set('selfShipMethod', e.target.value)}>
                <option value="TRUSTLON_COURIER">Trustlon courier</option>
                <option value="OWN_COURIER">My own courier</option>
              </select>
            </Field>
          </div>
          <label className="flex items-start gap-3 rounded-xl border border-border p-3">
            <input type="checkbox" className="mt-1 size-4" style={{ minHeight: 0 }} checked={f.selfShipCod} onChange={(e) => set('selfShipCod', e.target.checked)} />
            <span>
              <span className="block text-sm font-semibold text-text">Accept cash on delivery</span>
              <span className="block text-xs text-muted">The courier collects the cash and pays it to Trustlon; it reaches you in the next payout.</span>
            </span>
          </label>
          <div>
            <button type="submit" className={btn} disabled={busy}>
              {busy ? 'Saving…' : 'Save settings'}
            </button>
          </div>
          <p className="text-xs text-muted">Confirm new orders within {data.acceptWithinHours} hours. Self-ship is {data.selfShip ? 'on' : 'off'} for this store (Trustlon sets these two).</p>
        </form>
      </Card>
    </div>
  );
}

export function SettingsView() {
  return (
    <SelfShipShell title="Self-ship settings" description="Your pickup address, handling time, courier and cash on delivery.">
      <Settings />
    </SelfShipShell>
  );
}

/* How it works */

const STEPS: Array<[string, string, string]> = [
  ['Order comes in', 'Paid online or cash on delivery. It shows under “To confirm”.', 'Clock starts'],
  ['Confirm', 'Check the stock and confirm. If you cannot ship it, cancel with a reason; the customer is refunded at once.', 'Within 24 hours'],
  ['Pack and weigh', 'Pack safely, enter the weight and box size. Your tax invoice is issued; print it with the label and packing slip.', 'Same day'],
  ['Ship', 'Trustlon courier: pick a courier, the pickup is booked and you get the AWB. Own courier: enter the courier name and AWB.', 'By your handling time'],
  ['Hand over', 'Give the labelled parcel to the courier and press “Courier has picked it up”. This is your dispatch time.', 'By the deadline shown'],
  ['Track', 'Add updates: in transit, out for delivery, delivered, failed attempt, or returning to you (RTO).', 'At least every 3 days'],
  ['Get paid', 'Prepaid orders and remitted cash on delivery are paid to you in the next payout, less fees.', 'After delivery'],
];

export function GuideView() {
  return (
    <SelfShipShell title="How self-ship works" description="You keep the stock and ship from your own address; Trustlon gives you couriers, deadlines and payment collection.">
      <div className="grid gap-6">
        <Card title="Step by step">
          <Table
            rows={STEPS}
            rowKey={(r) => r[0]}
            cols={[
              { key: 'n', header: 'Step', cell: (r) => <span className="font-semibold text-panel-deep">{STEPS.indexOf(r) + 1}. {r[0]}</span> },
              { key: 'w', header: 'What you do', cell: (r) => <span className="block min-w-64 text-text">{r[1]}</span> },
              { key: 'd', header: 'Deadline', cell: (r) => <span className="text-xs text-muted">{r[2]}</span> },
            ]}
          />
        </Card>
        <div className="grid gap-6 lg:grid-cols-2">
          <Card title="Cash on delivery">
            <p className="text-sm text-muted">
              The courier collects cash at the door (“With courier”), then pays it into Trustlon’s bank (“Remitted”). Remitted cash reaches you in the next payout. The label tells the courier exactly how much to collect; prepaid labels say “do not collect cash”.
            </p>
          </Card>
          <Card title="Targets (last 30 days)">
            <ul className="grid gap-1 text-sm text-text">
              <li>Cancelled by you: below 2.5%</li>
              <li>Late dispatch: below 4%</li>
              <li>Valid tracking: 95% or more</li>
              <li>Delivered on time: 90% or more</li>
            </ul>
          </Card>
        </div>
        <p className="text-xs text-muted">Shipping charge for a Trustlon courier: the higher of actual weight and size weight (L × W × H ÷ 5000 kg), plus a COD fee for cash orders.</p>
      </div>
    </SelfShipShell>
  );
}
