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
  KeyValues,
  Loading,
  PageHeader,
  Pagination,
  SearchInput,
  TextArea,
  Toggle,
  useAction,
} from '@/components/ui';
import { Dialog, TextField } from '@/design-system';
import { useAuth } from '@/features/auth/auth-provider';
import { count, date, money } from '@/lib/format';
import { qs } from '@/lib/http';
import { useApi } from '@/lib/use-api';
import {
  type Courier,
  type CourierDetail,
  type Page,
  type Quote,
  type RateCard,
  type RateZone,
  type Score,
  shippingApi,
} from './api';
import { SelectField, useWarehouse } from './warehouse';

const ZONES: Array<{ zone: RateZone; label: string; hint: string }> = [
  { zone: 'LOCAL', label: 'Local', hint: 'Same city' },
  { zone: 'REGIONAL', label: 'Regional', hint: 'Same postal circle' },
  { zone: 'METRO', label: 'Metro to metro', hint: 'Delhi, Mumbai, Kolkata, Chennai, Bengaluru, Hyderabad, Pune, Ahmedabad' },
  { zone: 'NATIONAL', label: 'Rest of India', hint: '' },
  { zone: 'SPECIAL', label: 'Special', hint: 'North East, J&K, islands' },
];

const GRADE_TONE: Record<string, BadgeTone> = { A: 'success', B: 'info', C: 'warning', D: 'danger' };
const pct = (v: number | null | undefined) => (v === null || v === undefined ? '—' : `${v}%`);

function ScoreCells({ score }: { score: Score | null }) {
  if (!score || !score.shipments) return <span className="text-slate-400">No shipments yet</span>;
  return (
    <span className="flex flex-wrap items-center gap-2">
      {score.grade && <Badge tone={GRADE_TONE[score.grade]}>Grade {score.grade}</Badge>}
      <span className="text-xs text-slate-600">
        {pct(score.onTimePercent)} on time · RTO {pct(score.rtoPercent)}
        {score.avgDeliveryDays !== null ? ` · ${score.avgDeliveryDays} days` : ''}
      </span>
    </span>
  );
}

/** Courier partners: accounts, rate cards, serviceable PIN codes, webhooks and scorecards. */
export function CouriersList() {
  const { can } = useAuth();
  const { data, error, loading, reload } = useApi<Courier[]>('/admin/logistics/couriers');
  const [adding, setAdding] = useState(false);
  const columns: Array<Column<Courier>> = [
    {
      key: 'name',
      header: 'Courier',
      primary: true,
      cell: (c) => (
        <span>
          {c.name}
          <span className="block text-xs font-normal text-slate-500">
            {c.code} · {c.kind === 'HYPERLOCAL' ? 'Own riders' : `priority ${c.priority}`}
          </span>
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      cell: (c) => (
        <span className="flex flex-wrap gap-1">
          <Badge tone={c.active ? 'success' : 'neutral'}>{c.active ? 'Active' : 'Paused'}</Badge>
          {c.supportsCod && <Badge>COD</Badge>}
          {c.kind === 'COURIER' && !c.webhookReady && <Badge tone="warning">No webhook</Badge>}
        </span>
      ),
    },
    { key: 'pins', header: 'PIN codes', align: 'end', cell: (c) => (c.pincodes ? count(c.pincodes) : 'All') },
    { key: 'score', header: 'Last 90 days', cell: (c) => <ScoreCells score={c.score} /> },
    { key: 'shipments', header: 'Shipments', align: 'end', hideOnMobile: true, cell: (c) => count(c.score?.shipments ?? 0) },
  ];
  return (
    <>
      <PageHeader
        title="Courier partners"
        description="Courier accounts, rate cards, serviceable PIN codes and webhooks. Scorecards come from your own shipments."
        actions={
          can('couriers:create') && (
            <Btn tone="primary" onClick={() => setAdding(true)}>
              Add courier
            </Btn>
          )
        }
      />
      {error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : loading && !data ? (
        <Loading />
      ) : (
        <div className="space-y-6">
          <DataTable caption="Courier partners" columns={columns} rows={data ?? []} rowKey={(c) => c.id} rowHref={(c) => `/couriers/${c.id}`} />
          <PriceCheck />
        </div>
      )}
      <CourierForm
        open={adding}
        onClose={() => setAdding(false)}
        onSaved={(c) => {
          window.location.href = `/couriers/${c.id}`;
        }}
      />
    </>
  );
}

/** Who can take a parcel to a PIN code, at what price and speed. */
function PriceCheck() {
  const { warehouses, current } = useWarehouse();
  const [warehouseId, setWarehouseId] = useState('');
  const [pincode, setPincode] = useState('');
  const [weight, setWeight] = useState('500');
  const [cod, setCod] = useState('');
  const [quote, setQuote] = useState<Quote | null>(null);
  const run = useAction();
  useEffect(() => {
    if (!warehouseId && current) setWarehouseId(current.id);
  }, [current, warehouseId]);
  const ok = Boolean(warehouseId) && /^[1-9]\d{5}$/.test(pincode) && Number(weight) >= 1;
  return (
    <Card title="Price check" description="Compare couriers for one parcel before booking">
      <form
        className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5 lg:items-end"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!ok) return;
          const q = await run(() =>
            shippingApi.quote(warehouseId, pincode, Number(weight), Math.round(Number(cod || 0) * 100)),
          );
          if (q) setQuote(q);
        }}
      >
        <SelectField
          label="From"
          value={warehouseId}
          onChange={setWarehouseId}
          placeholder="Warehouse"
          options={warehouses.map((w) => ({ value: w.id, label: w.code }))}
        />
        <TextField label="To PIN code" inputMode="numeric" maxLength={6} value={pincode} onChange={(e) => setPincode(e.target.value.replace(/\D/g, ''))} />
        <TextField label="Weight (g)" inputMode="numeric" maxLength={7} value={weight} onChange={(e) => setWeight(e.target.value.replace(/\D/g, ''))} />
        <TextField label="Cash to collect (₹)" inputMode="decimal" maxLength={9} value={cod} hint="Empty for prepaid" onChange={(e) => setCod(e.target.value.replace(/[^\d.]/g, ''))} />
        <Btn type="submit" tone="primary" disabled={!ok}>
          Check
        </Btn>
      </form>
      {quote && (
        <div className="mt-4">
          <p className="mb-2 text-sm text-slate-600">
            {quote.from ?? '—'} → {quote.to}
            {quote.city ? ` (${quote.city})` : ''} · {quote.zone.toLowerCase()} zone
          </p>
          <DataTable
            caption="Courier prices"
            rows={quote.options}
            rowKey={(o) => o.courierId}
            columns={[
              { key: 'n', header: 'Courier', primary: true, cell: (o) => o.name },
              { key: 'a', header: 'Available', cell: (o) => (o.available ? <Badge tone="success">Yes</Badge> : <span className="text-xs text-slate-500">{o.reason}</span>) },
              { key: 't', header: 'Days', align: 'end', cell: (o) => (o.available ? (o.tatDays || 'Today') : '—') },
              { key: 'p', header: 'Price', align: 'end', cell: (o) => (o.totalPaise === null ? '—' : money(o.totalPaise)) },
              { key: 's', header: 'Score', cell: (o) => <ScoreCells score={o.score} /> },
            ]}
          />
        </div>
      )}
    </Card>
  );
}

type FormState = {
  code: string;
  name: string;
  kind: 'COURIER' | 'HYPERLOCAL';
  trackingUrl: string;
  supportsCod: boolean;
  priority: string;
  active: boolean;
};

function CourierForm({
  open,
  courier,
  onClose,
  onSaved,
}: {
  open: boolean;
  courier?: CourierDetail;
  onClose: () => void;
  onSaved: (c: CourierDetail) => void;
}) {
  const run = useAction();
  const [f, setF] = useState<FormState>({ code: '', name: '', kind: 'COURIER', trackingUrl: '', supportsCod: true, priority: '5', active: true });
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open && courier)
      setF({
        code: courier.code,
        name: courier.name,
        kind: courier.kind,
        trackingUrl: courier.trackingUrl ?? '',
        supportsCod: courier.supportsCod,
        priority: String(courier.priority),
        active: courier.active,
      });
  }, [open, courier]);
  const codeOk = /^[A-Z0-9_]{2,20}$/.test(f.code);
  const urlOk = !f.trackingUrl || /^https:\/\/\S+\{awb\}\S*$/.test(f.trackingUrl);
  const ok = codeOk && f.name.trim().length >= 2 && urlOk && Number(f.priority) >= 1 && Number(f.priority) <= 99;
  return (
    <Dialog open={open} title={courier ? 'Courier settings' : 'Add courier'} onClose={() => !busy && onClose()}>
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!ok) return;
          setBusy(true);
          const body = { ...f, priority: Number(f.priority), trackingUrl: f.trackingUrl || undefined };
          const r = await run(
            () => (courier ? shippingApi.updateCourier(courier.id, body) : shippingApi.createCourier(body)),
            'Saved',
          );
          setBusy(false);
          if (r) {
            onSaved(r);
            onClose();
          }
        }}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            label="Code"
            value={f.code}
            maxLength={20}
            disabled={courier?.code === 'TRUSTLON_RIDERS'}
            error={f.code && !codeOk ? 'Capitals, digits and _' : undefined}
            onChange={(e) => setF({ ...f, code: e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, '') })}
          />
          <TextField label="Name" value={f.name} maxLength={60} onChange={(e) => setF({ ...f, name: e.target.value })} />
        </div>
        {!courier && (
          <SelectField
            label="Type"
            value={f.kind}
            onChange={(v) => setF({ ...f, kind: v as FormState['kind'] })}
            options={[
              { value: 'COURIER', label: 'Courier company' },
              { value: 'HYPERLOCAL', label: 'Own riders' },
            ]}
          />
        )}
        <TextField
          label="Tracking link"
          value={f.trackingUrl}
          maxLength={300}
          placeholder="https://courier.example/track?awb={awb}"
          hint="{awb} is replaced with the tracking number."
          error={urlOk ? undefined : 'Use an https link with {awb} in it'}
          onChange={(e) => setF({ ...f, trackingUrl: e.target.value.trim() })}
        />
        <TextField label="Priority (1 = first choice)" inputMode="numeric" maxLength={2} value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value.replace(/\D/g, '') })} />
        <Toggle label="Collects cash on delivery" checked={f.supportsCod} onChange={(supportsCod) => setF({ ...f, supportsCod })} />
        <Toggle label="Active" checked={f.active} onChange={(active) => setF({ ...f, active })} />
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Btn onClick={onClose} disabled={busy}>
            Cancel
          </Btn>
          <Btn type="submit" tone="primary" loading={busy} disabled={!ok}>
            Save
          </Btn>
        </div>
      </form>
    </Dialog>
  );
}

export function CourierDetailPage({ id }: { id: string }) {
  const { can } = useAuth();
  const { data, error, loading, reload, setData } = useApi<CourierDetail>(`/admin/logistics/couriers/${id}`);
  const [editing, setEditing] = useState(false);
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (loading && !data) return <Loading />;
  if (!data) return null;
  const editable = can('couriers:edit');
  return (
    <>
      <PageHeader
        back={{ href: '/couriers', label: 'Courier partners' }}
        title={data.name}
        description={data.kind === 'HYPERLOCAL' ? 'Trustlon riders for same-day local delivery' : `Courier code ${data.code}`}
        meta={<Badge tone={data.active ? 'success' : 'neutral'}>{data.active ? 'Active' : 'Paused'}</Badge>}
        actions={editable && <Btn onClick={() => setEditing(true)}>Settings</Btn>}
      />
      <div className="space-y-6">
        <Card title="Scorecard" description="Forward shipments in the last 90 days">
          <KeyValues
            columns={3}
            items={[
              ['Grade', data.score?.grade ? <Badge key="g" tone={GRADE_TONE[data.score.grade]}>Grade {data.score.grade}</Badge> : '—'],
              ['Shipments', count(data.score?.shipments ?? 0)],
              ['Delivered', count(data.score?.delivered ?? 0)],
              ['On time', pct(data.score?.onTimePercent)],
              ['Delivered on first try', pct(data.score?.firstAttemptPercent)],
              ['Return to origin', pct(data.score?.rtoPercent)],
              ['Average days to deliver', data.score?.avgDeliveryDays ?? '—'],
              ['Tracking link', data.trackingUrl ?? '—'],
              ['Cash on delivery', data.supportsCod ? 'Yes' : 'No'],
            ]}
          />
        </Card>
        <RatesEditor courier={data} editable={editable} onSaved={setData} />
        <PincodesCard courier={data} editable={editable} onChanged={reload} />
        {data.kind === 'COURIER' && <WebhookCard courier={data} editable={editable} onChanged={reload} />}
      </div>
      <CourierForm open={editing} courier={data} onClose={() => setEditing(false)} onSaved={setData} />
    </>
  );
}

function RatesEditor({ courier, editable, onSaved }: { courier: CourierDetail; editable: boolean; onSaved: (c: CourierDetail) => void }) {
  const run = useAction();
  const toRow = (zone: RateZone) => {
    const r = courier.rateCards.find((x) => x.zone === zone);
    return {
      zone,
      on: Boolean(r),
      baseWeightGrams: String(r?.baseWeightGrams ?? 500),
      base: r ? String(r.basePaise / 100) : '',
      extra: r ? String(r.extraPerSlabPaise / 100) : '',
      codFlat: r ? String(r.codFlatPaise / 100) : '0',
      codPct: r ? String(r.codPercentBps / 100) : '0',
      rto: String(r?.rtoPercent ?? 100),
    };
  };
  const [rows, setRows] = useState(() => ZONES.map((z) => toRow(z.zone)));
  const [busy, setBusy] = useState(false);
  useEffect(() => setRows(ZONES.map((z) => toRow(z.zone))), [courier]); // eslint-disable-line react-hooks/exhaustive-deps
  const num = (v: string) => (v === '' || Number.isNaN(Number(v)) ? null : Number(v));
  const valid = rows.every((r) => !r.on || (num(r.base) !== null && num(r.extra) !== null && num(r.baseWeightGrams)! >= 100));
  const set = (zone: RateZone, patch: Partial<(typeof rows)[number]>) =>
    setRows((all) => all.map((r) => (r.zone === zone ? { ...r, ...patch } : r)));
  const cell = (r: (typeof rows)[number], key: 'baseWeightGrams' | 'base' | 'extra' | 'codFlat' | 'codPct' | 'rto', label: string) => (
    <input
      aria-label={`${label}, ${r.zone.toLowerCase()}`}
      inputMode="decimal"
      disabled={!editable || !r.on}
      value={r[key]}
      onChange={(e) => set(r.zone, { [key]: e.target.value.replace(/[^\d.]/g, '').slice(0, 9) })}
      className="h-9 w-24 rounded-lg border border-slate-300 bg-white px-2 text-end text-sm text-navy outline-none focus:border-teal focus:ring-4 focus:ring-teal/15 disabled:bg-slate-50 disabled:text-slate-400"
    />
  );
  return (
    <Card
      title="Rate card"
      description="Price for the first slab, then each extra 500 g. COD charge is a flat fee plus a share of the cash collected."
      padded={false}
    >
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-3">Zone</th>
              <th className="px-4 py-3 text-end">First slab (g)</th>
              <th className="px-4 py-3 text-end">Price ₹</th>
              <th className="px-4 py-3 text-end">Extra 500 g ₹</th>
              <th className="px-4 py-3 text-end">COD fee ₹</th>
              <th className="px-4 py-3 text-end">COD %</th>
              <th className="px-4 py-3 text-end">RTO % of price</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((r) => {
              const z = ZONES.find((x) => x.zone === r.zone)!;
              return (
                <tr key={r.zone}>
                  <td className="px-4 py-2">
                    <label className="flex items-start gap-2">
                      <input type="checkbox" className="mt-1 h-4 w-4 accent-navy" disabled={!editable} checked={r.on} onChange={() => set(r.zone, { on: !r.on })} />
                      <span>
                        <span className="font-medium text-navy">{z.label}</span>
                        {z.hint && <span className="block text-xs text-slate-500">{z.hint}</span>}
                      </span>
                    </label>
                  </td>
                  <td className="px-4 py-2 text-end">{cell(r, 'baseWeightGrams', 'First slab')}</td>
                  <td className="px-4 py-2 text-end">{cell(r, 'base', 'Price')}</td>
                  <td className="px-4 py-2 text-end">{cell(r, 'extra', 'Extra 500 g')}</td>
                  <td className="px-4 py-2 text-end">{cell(r, 'codFlat', 'COD fee')}</td>
                  <td className="px-4 py-2 text-end">{cell(r, 'codPct', 'COD percent')}</td>
                  <td className="px-4 py-2 text-end">{cell(r, 'rto', 'RTO percent')}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {editable && (
        <div className="flex justify-end border-t border-slate-100 p-4">
          <Btn
            tone="primary"
            loading={busy}
            disabled={!valid}
            onClick={async () => {
              setBusy(true);
              const rates: RateCard[] = rows
                .filter((r) => r.on)
                .map((r) => ({
                  zone: r.zone,
                  baseWeightGrams: Math.round(num(r.baseWeightGrams) ?? 500),
                  basePaise: Math.round((num(r.base) ?? 0) * 100),
                  extraPerSlabPaise: Math.round((num(r.extra) ?? 0) * 100),
                  codFlatPaise: Math.round((num(r.codFlat) ?? 0) * 100),
                  codPercentBps: Math.round((num(r.codPct) ?? 0) * 100),
                  rtoPercent: Math.round(num(r.rto) ?? 100),
                }));
              const c = await run(() => shippingApi.saveRates(courier.id, rates), 'Rate card saved');
              setBusy(false);
              if (c) onSaved(c);
            }}
          >
            Save rate card
          </Btn>
        </div>
      )}
    </Card>
  );
}

function PincodesCard({ courier, editable, onChanged }: { courier: CourierDetail; editable: boolean; onChanged: () => void }) {
  const run = useAction();
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const { data, reload } = useApi<
    Page<{ pincode: string; prepaid: boolean; cod: boolean; pickup: boolean; tatDays: number }> & {
      codPincodes: number;
      pickupPincodes: number;
    }
  >(`/admin/logistics/couriers/${courier.id}/pincodes${qs({ q, page })}`);
  const [csv, setCsv] = useState('');
  const [replace, setReplace] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  return (
    <Card
      title="Serviceable PIN codes"
      description={
        courier.pincodes
          ? `${count(courier.pincodes)} PIN codes · ${count(data?.codPincodes ?? 0)} with COD · ${count(data?.pickupPincodes ?? 0)} with pickup`
          : 'No list loaded: the courier is offered everywhere the PIN code master is serviceable.'
      }
    >
      {editable && (
        <div className="mb-5 space-y-3 rounded-lg bg-slate-50 p-4">
          <TextArea
            label="Paste or load the courier's file"
            value={csv}
            onChange={setCsv}
            rows={4}
            maxLength={800_000}
            placeholder={'pincode,prepaid,cod,pickup,tat_days\n560001,Y,Y,Y,1'}
            hint="Columns: PIN code, prepaid (Y/N), COD (Y/N), pickup (Y/N), days to deliver."
          />
          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-navy">
              <input
                type="file"
                accept=".csv,text/csv,text/plain"
                className="sr-only"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (file) setCsv(await file.text());
                }}
              />
              <span className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold hover:bg-slate-50">Choose CSV file</span>
            </label>
            <label className="inline-flex items-center gap-2 text-sm text-slate-700">
              <input type="checkbox" className="h-4 w-4 accent-navy" checked={replace} onChange={() => setReplace(!replace)} />
              Replace the whole list
            </label>
            <Btn
              tone="primary"
              size="sm"
              loading={busy}
              disabled={csv.trim().length < 6}
              onClick={async () => {
                setBusy(true);
                const r = await run(() => shippingApi.uploadPincodes(courier.id, csv, replace), 'PIN codes saved');
                setBusy(false);
                if (r) {
                  setResult(`${count(r.saved)} saved${r.skipped ? `, ${r.skipped} lines skipped: ${r.errors.join('; ')}` : ''}`);
                  setCsv('');
                  void reload();
                  onChanged();
                }
              }}
            >
              Save PIN codes
            </Btn>
          </div>
          {result && <p className="text-sm text-slate-600">{result}</p>}
        </div>
      )}
      {courier.pincodes > 0 && (
        <>
          <div className="mb-3 max-w-xs">
            <SearchInput value={q} onChange={(v) => { setQ(v.replace(/\D/g, '')); setPage(1); }} placeholder="PIN code starts with" />
          </div>
          <DataTable
            caption="PIN codes"
            rows={data?.items ?? []}
            rowKey={(p) => p.pincode}
            columns={[
              { key: 'p', header: 'PIN code', primary: true, cell: (p) => p.pincode },
              { key: 'pp', header: 'Prepaid', cell: (p) => (p.prepaid ? 'Yes' : 'No') },
              { key: 'c', header: 'COD', cell: (p) => (p.cod ? 'Yes' : 'No') },
              { key: 'pu', header: 'Pickup', cell: (p) => (p.pickup ? 'Yes' : 'No') },
              { key: 't', header: 'Days', align: 'end', cell: (p) => p.tatDays },
            ]}
          />
          {data && <Pagination page={data.page} totalPages={data.totalPages} total={data.total} onPage={setPage} />}
        </>
      )}
    </Card>
  );
}

function WebhookCard({ courier, editable, onChanged }: { courier: CourierDetail; editable: boolean; onChanged: () => void }) {
  const run = useAction();
  const [secret, setSecret] = useState<{ secret: string; url: string } | null>(null);
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const example = JSON.stringify({ awb: 'AWB123456', status: 'OUT_FOR_DELIVERY', eventId: 'evt-001', occurredAt: '2026-12-18T10:30:00+05:30', location: 'Bengaluru hub' });
  return (
    <Card title="Tracking webhook" description="The courier posts status updates; each one moves the shipment and the customer's order.">
      <KeyValues
        items={[
          ['Address', <code key="u" className="break-all text-xs">{`${origin}/api/v1/webhooks/couriers/${courier.code}`}</code>],
          ['Secret', courier.webhookReady ? `Set ${courier.webhookSecretSetAt ? date(courier.webhookSecretSetAt) : ''}` : 'Not set: updates are refused'],
        ]}
      />
      <p className="mt-4 text-sm text-slate-600">
        The courier signs the raw body with HMAC-SHA256 using the secret and sends the hex digest in the{' '}
        <code className="text-xs">X-Trustlon-Signature</code> header. Status words like OFD, NDR, RTO and DL are understood.
      </p>
      <pre className="mt-2 overflow-x-auto rounded-lg bg-slate-50 p-3 text-xs text-navy">{example}</pre>
      {secret && (
        <div role="status" className="mt-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-navy">
          <p className="font-semibold">Copy this secret now. It is shown only once.</p>
          <code className="mt-1 block break-all text-xs">{secret.secret}</code>
        </div>
      )}
      {editable && (
        <div className="mt-4">
          <Btn
            onClick={async () => {
              const r = await run(() => shippingApi.rotateSecret(courier.id), 'New secret made');
              if (r) {
                setSecret(r);
                onChanged();
              }
            }}
          >
            {courier.webhookReady ? 'Make a new secret' : 'Make secret'}
          </Btn>
        </div>
      )}
    </Card>
  );
}
