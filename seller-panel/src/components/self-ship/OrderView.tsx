'use client';

import Link from 'next/link';
import { ArrowLeft, Check, FileText, Printer, Truck } from 'lucide-react';
import { useEffect, useState } from 'react';
import { openPdf, rupees, since, weight, when } from '@/lib/seller-api';
import {
  COD_LABELS,
  type SelfShipDetail,
  type SelfShipMethod,
  sellerShip,
  STAGE_TONE,
  TRACKING_LABELS,
  type TrackingStatus,
} from '@/lib/self-ship';
import { PayPill } from './OrdersView';
import { SelfShipShell, useLoad, useSeller } from './SelfShipShell';
import { btn, btnGhost, btnSecondary, Card, Field, input, KeyValues, Modal, Pill, Table, useRun } from './ui';

function Late({ at, done, late }: { at: string; done: string | null; late: boolean }) {
  const passed = !done && new Date(at).getTime() < Date.now();
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      {when(at)}
      {(late || passed) && <Pill tone="danger">{done ? 'Missed' : 'Late'}</Pill>}
      {done && !late && <Pill tone="success">Met</Pill>}
    </span>
  );
}

function Order({ id }: { id: string }) {
  const { refreshSummary } = useSeller();
  const run = useRun();
  const { data, error, loading, setData } = useLoad<SelfShipDetail>(`/seller/self-ship/orders/${id}`);
  const [busy, setBusy] = useState<string | null>(null);
  const [dialog, setDialog] = useState<'track' | 'cancel' | null>(null);
  if (error) return <p className="rounded-xl bg-error-soft px-4 py-3 text-sm text-error">{error}</p>;
  if (loading && !data) return <p className="py-10 text-center text-sm text-muted">Loading order…</p>;
  if (!data) return null;
  const d = data;
  const done = (r: SelfShipDetail | undefined) => {
    if (r) {
      setData(r);
      setDialog(null);
      refreshSummary();
    }
  };
  const act = async (key: string, fn: () => Promise<SelfShipDetail>, msg: string) => {
    setBusy(key);
    done(await run(fn, msg));
    setBusy(null);
  };

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link href="/dashboard/self-ship/orders" className="inline-flex items-center gap-1 text-sm text-muted hover:text-text">
            <ArrowLeft size={16} aria-hidden /> All orders
          </Link>
          <h2 className="mt-1 font-mono text-xl font-semibold text-panel-deep">{d.subOrderNumber}</h2>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted">
            <Pill tone={STAGE_TONE[d.stage]}>{d.stageLabel}</Pill>
            <PayPill r={d} />
            <span>Placed {since(d.placedAt)}</span>
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {d.invoice.number && (
            <>
              <Link href={`/dashboard/self-ship/orders/${d.id}/label`} className={btnSecondary}>
                <Printer size={16} aria-hidden /> Label and packing slip
              </Link>
              <button type="button" className={btnSecondary} onClick={() => void run(() => openPdf(`/seller/self-ship/orders/${d.id}/invoice`))}>
                <FileText size={16} aria-hidden /> Tax invoice
              </button>
            </>
          )}
        </div>
      </div>

      {d.problem && (
        <p role="alert" className="rounded-xl border border-error bg-error-soft px-4 py-3 text-sm text-error">
          <strong>Needs attention:</strong> {d.problem}.
        </p>
      )}
      {d.cancel && (
        <p className="rounded-xl border border-border bg-surface px-4 py-3 text-sm text-muted">
          Cancelled {when(d.cancel.at)} by {d.cancel.by === 'SELLER' ? 'you' : d.cancel.by === 'CUSTOMER' ? 'the customer' : 'Trustlon'}: {d.cancel.reason}
        </p>
      )}

      <ol className="grid gap-2 sm:grid-cols-5">
        {d.steps.map((s, i) => (
          <li key={s.key} className={`rounded-xl border px-3 py-2.5 ${s.done ? 'border-success bg-success-soft' : 'border-border bg-surface'}`}>
            <p className={`flex items-center gap-1 text-xs font-semibold ${s.done ? 'text-success' : 'text-muted'}`}>
              {s.done ? <Check size={14} aria-hidden /> : `${i + 1}.`} {s.label}
            </p>
            <p className="mt-0.5 text-xs text-muted">{s.at ? when(s.at) : 'Not yet'}</p>
          </li>
        ))}
      </ol>

      <NextStep d={d} busy={busy} act={act} onTrack={() => setDialog('track')} onCancel={() => setDialog('cancel')} />

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Deadlines" description="Sunday is not counted">
          <KeyValues
            items={[
              ['Confirm by', <Late key="a" at={d.deadlines.acceptBy} done={d.deadlines.acceptedAt} late={d.deadlines.lateAccept} />],
              ['Hand to courier by', <Late key="b" at={d.deadlines.dispatchBy} done={d.deadlines.shippedAt} late={d.deadlines.lateDispatch} />],
              ['Delivery promised to customer', when(d.deadlines.promisedBy)],
              ['Delivered', d.deadlines.deliveredAt ? `${when(d.deadlines.deliveredAt)}${d.shipping.receivedBy ? `, to ${d.shipping.receivedBy}` : ''}` : 'Not yet'],
            ]}
          />
        </Card>
        <Card title="Ship to">
          <KeyValues
            items={[
              ['Customer', `${d.customer.name} · ${d.customer.mobile}`],
              ['Address', [d.customer.line1, d.customer.line2, d.customer.landmark, d.customer.city, d.customer.state, d.customer.pincode].filter(Boolean).join(', ')],
            ]}
          />
        </Card>
        <Card title="Courier and tracking">
          <KeyValues
            items={[
              ['Courier', d.shipping.courierName ?? 'Not booked'],
              [
                'Tracking number (AWB)',
                d.shipping.awb ? (
                  d.shipping.trackingUrl ? (
                    <a key="a" href={d.shipping.trackingUrl} target="_blank" rel="noopener noreferrer" className="font-mono text-primary underline">
                      {d.shipping.awb}
                    </a>
                  ) : (
                    <span key="a" className="font-mono">{d.shipping.awb}</span>
                  )
                ) : (
                  '—'
                ),
              ],
              ['Courier pickup', d.shipping.pickupOn ? d.shipping.pickupOn.slice(0, 10) : '—'],
              ['Shipping charge (Trustlon courier)', d.shipping.freightPaise !== null ? rupees(d.shipping.freightPaise) : '—'],
              ['Last tracking update', d.shipping.lastTrackingAt ? since(d.shipping.lastTrackingAt) : '—'],
              ['Delivery attempts', d.shipping.attempts ? `${d.shipping.attempts}${d.shipping.failureReason ? ` · ${d.shipping.failureReason}` : ''}` : '—'],
            ]}
          />
        </Card>
        <Card title="Payment">
          <KeyValues
            items={[
              ['How the customer pays', d.payment.mode === 'COD' ? 'Cash on delivery' : 'Paid online'],
              ['Order total', rupees(d.totals.totalPaise - d.totals.refundPaise)],
              ['Cash to collect at the door', d.payment.mode === 'COD' ? rupees(d.payment.codPaise) : 'Nothing'],
              ['Cash status', COD_LABELS[d.payment.codStatus]],
              ['Parcel', d.parcel.weightGrams ? `${weight(d.parcel.weightGrams)} · ${d.parcel.lengthCm}×${d.parcel.widthCm}×${d.parcel.heightCm} cm · charged as ${weight(d.parcel.chargeableGrams)}` : 'Not packed yet'],
            ]}
          />
        </Card>
      </div>

      <Card title="Products">
        <Table
          rows={d.items}
          rowKey={(i) => `${i.productId}-${i.productName}`}
          cols={[
            { key: 'n', header: 'Product', cell: (i) => <span className="block min-w-44 font-semibold text-panel-deep">{i.productName}</span> },
            { key: 's', header: 'SKU', cell: (i) => i.sku ?? '—' },
            { key: 't', header: 'TUIN', cell: (i) => <span className="font-mono text-xs">{i.tuin ?? '—'}</span> },
            { key: 'q', header: 'Units', align: 'end', cell: (i) => i.quantity },
            { key: 'p', header: 'Amount', align: 'end', cell: (i) => rupees(i.unitPricePaise * i.quantity) },
          ]}
        />
      </Card>

      <Card title="Timeline" description="The customer sees these updates on their order">
        <ol className="grid gap-3">
          {[...d.timeline].reverse().map((e, i) => (
            <li key={`${e.occurredAt}-${i}`} className="flex gap-3">
              <span aria-hidden className={`mt-1.5 size-2.5 shrink-0 rounded-full ${i === 0 ? 'bg-primary' : 'bg-border-strong'}`} />
              <span>
                <span className="block text-sm text-text">{e.title}</span>
                <span className="block text-xs text-muted">
                  {when(e.occurredAt)}
                  {e.location ? ` · ${e.location}` : ''}
                </span>
              </span>
            </li>
          ))}
        </ol>
      </Card>

      <TrackModal open={dialog === 'track'} d={d} onClose={() => setDialog(null)} onSubmit={(b) => act('track', () => sellerShip.track(d.id, b), 'Tracking updated')} />
      <CancelModal open={dialog === 'cancel'} d={d} onClose={() => setDialog(null)} onSubmit={(reason, note) => act('cancel', () => sellerShip.cancel(d.id, reason, note), 'Order cancelled; the customer is refunded')} />
    </div>
  );
}

/** One clear next step, with its form right there. */
function NextStep({
  d,
  busy,
  act,
  onTrack,
  onCancel,
}: {
  d: SelfShipDetail;
  busy: string | null;
  act: (key: string, fn: () => Promise<SelfShipDetail>, msg: string) => Promise<void>;
  onTrack: () => void;
  onCancel: () => void;
}) {
  const cancel = d.cancelReasons ? (
    <button type="button" className={btnGhost} onClick={onCancel}>
      Cancel order
    </button>
  ) : null;
  if (d.stage === 'NEW')
    return (
      <Card title="1. Confirm the order" description={`Check you have the stock, then confirm by ${when(d.acceptBy)}.`}>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={btn} disabled={busy === 'accept'} onClick={() => act('accept', () => sellerShip.accept(d.id), 'Order confirmed')}>
            <Check size={16} aria-hidden /> Confirm order
          </button>
          {cancel}
        </div>
      </Card>
    );
  if (d.stage === 'ACCEPTED')
    return (
      <Card title="2. Pack and weigh" description="Pack the items safely, then weigh the parcel and measure the box. Your tax invoice is issued when you save; print it with the label.">
        <PackForm d={d} busy={busy === 'pack'} onSubmit={(b) => act('pack', () => sellerShip.pack(d.id, b), 'Packed. Print the label and invoice.')} />
        <div className="mt-3">{cancel}</div>
      </Card>
    );
  if (d.stage === 'PACKED')
    return (
      <Card title="3. Ship it" description={`Hand the parcel to a courier by ${when(d.dispatchBy)}. Print the label and invoice first.`}>
        <ShipForm d={d} busy={busy === 'ship'} onSubmit={(b) => act('ship', () => sellerShip.ship(d.id, b), b.method === 'TRUSTLON_COURIER' ? 'Courier booked' : 'Marked as shipped')} />
        <details className="mt-4">
          <summary className="cursor-pointer text-sm text-muted">Change parcel weight or size</summary>
          <div className="mt-3">
            <PackForm d={d} busy={busy === 'pack'} onSubmit={(b) => act('pack', () => sellerShip.pack(d.id, b), 'Parcel updated')} />
          </div>
        </details>
        <div className="mt-3">{cancel}</div>
      </Card>
    );
  if (d.stage === 'PICKUP_SCHEDULED')
    return (
      <Card title="4. Hand over to the courier" description={`${d.shipping.courierName} picks up on ${d.shipping.pickupOn?.slice(0, 10) ?? 'the next working day'}. Stick the label on the parcel; press the button when the courier takes it.`}>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={btn} disabled={busy === 'pickup'} onClick={() => act('pickup', () => sellerShip.pickedUp(d.id), 'Handed over to the courier')}>
            <Truck size={16} aria-hidden /> Courier has picked it up
          </button>
          {cancel}
        </div>
      </Card>
    );
  if (d.allowedTracking.length)
    return (
      <Card title="Keep tracking current" description="Add an update whenever the courier scans the parcel, at least every 3 days. Trustlon couriers will update this on their own once connected.">
        <button type="button" className={btn} onClick={onTrack}>
          Add tracking update
        </button>
      </Card>
    );
  return null;
}

function PackForm({ d, busy, onSubmit }: { d: SelfShipDetail; busy: boolean; onSubmit: (b: { weightGrams: number; lengthCm: number; widthCm: number; heightCm: number; boxes: number }) => void }) {
  const [f, setF] = useState({ w: '', l: '', b: '', h: '', boxes: '1' });
  useEffect(() => {
    setF({ w: d.parcel.weightGrams ? String(d.parcel.weightGrams) : '', l: d.parcel.lengthCm ? String(d.parcel.lengthCm) : '', b: d.parcel.widthCm ? String(d.parcel.widthCm) : '', h: d.parcel.heightCm ? String(d.parcel.heightCm) : '', boxes: String(d.parcel.boxes || 1) });
  }, [d]);
  const n = (v: string) => Number(v) || 0;
  const size = Math.ceil((n(f.l) * n(f.b) * n(f.h)) / 5);
  const ok = n(f.w) >= 10 && n(f.l) > 0 && n(f.b) > 0 && n(f.h) > 0;
  const num = (k: keyof typeof f, label: string) => (
    <Field label={label}>
      <input className={input} inputMode="numeric" value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value.replace(/\D/g, '').slice(0, 5) })} />
    </Field>
  );
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit({ weightGrams: n(f.w), lengthCm: n(f.l), widthCm: n(f.b), heightCm: n(f.h), boxes: n(f.boxes) || 1 });
      }}
      className="grid gap-4"
    >
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        {num('w', 'Weight (g)')}
        {num('l', 'Length (cm)')}
        {num('b', 'Width (cm)')}
        {num('h', 'Height (cm)')}
        {num('boxes', 'Boxes')}
      </div>
      {ok && (
        <p className="text-sm text-muted">
          Couriers charge for <strong className="text-text">{weight(Math.max(n(f.w), size))}</strong>: the higher of the actual weight and the size weight ({weight(size)}). A smaller box costs less.
        </p>
      )}
      <div>
        <button type="submit" className={btn} disabled={!ok || busy}>
          {busy ? 'Saving…' : 'Save parcel'}
        </button>
      </div>
    </form>
  );
}

function ShipForm({ d, busy, onSubmit }: { d: SelfShipDetail; busy: boolean; onSubmit: (b: { method: SelfShipMethod; courierId?: string; courierName?: string; awb?: string; trackingUrl?: string }) => void }) {
  const [method, setMethod] = useState<SelfShipMethod>(d.couriers.some((c) => c.available) ? 'TRUSTLON_COURIER' : 'OWN_COURIER');
  const [courierId, setCourierId] = useState('');
  const [own, setOwn] = useState({ courierName: '', awb: '', trackingUrl: '' });
  const ok = method === 'TRUSTLON_COURIER' ? Boolean(courierId) : own.courierName.trim().length >= 2 && /^[A-Z0-9-]{6,30}$/.test(own.awb.replace(/\s+/g, '').toUpperCase());
  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(method === 'TRUSTLON_COURIER' ? { method, courierId } : { method, courierName: own.courierName.trim(), awb: own.awb, trackingUrl: own.trackingUrl.trim() || undefined });
      }}
    >
      <div role="radiogroup" aria-label="Courier" className="grid gap-2 sm:grid-cols-2">
        {(['TRUSTLON_COURIER', 'OWN_COURIER'] as const).map((m) => (
          <button key={m} type="button" role="radio" aria-checked={method === m} onClick={() => setMethod(m)} className={`rounded-xl border p-3 text-left ${method === m ? 'border-primary bg-primary-soft' : 'border-border hover:bg-primary-soft/50'}`}>
            <span className="block text-sm font-semibold text-text">{m === 'TRUSTLON_COURIER' ? 'Trustlon courier' : 'My own courier'}</span>
            <span className="block text-xs text-muted">{m === 'TRUSTLON_COURIER' ? 'We book it at Trustlon rates; the courier picks up from you.' : 'You booked it yourself; enter the tracking number.'}</span>
          </button>
        ))}
      </div>
      {method === 'TRUSTLON_COURIER' ? (
        <Table
          rows={d.couriers}
          rowKey={(c) => c.id}
          empty="No Trustlon courier is available. Use your own courier."
          cols={[
            { key: 'r', header: '', cell: (c) => <input type="radio" name="courier" aria-label={c.name} disabled={!c.available} checked={courierId === c.id} onChange={() => setCourierId(c.id)} className="size-4 accent-[var(--color-primary)]" style={{ minHeight: 0 }} /> },
            { key: 'n', header: 'Courier', cell: (c) => <span className="font-semibold text-panel-deep">{c.name}</span> },
            { key: 'd', header: 'Delivery', cell: (c) => `${c.tatDays} days` },
            { key: 'p', header: 'Charge', align: 'end', cell: (c) => (c.freightPaise !== null ? rupees(c.freightPaise) : '—') },
            { key: 'a', header: 'Can take it?', cell: (c) => (c.available ? <Pill tone="success">Yes</Pill> : <span className="text-xs text-error">{c.reasons.join(', ')}</span>) },
          ]}
        />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Courier name">
            <input className={input} value={own.courierName} maxLength={60} placeholder="e.g. Blue Dart" onChange={(e) => setOwn({ ...own, courierName: e.target.value })} />
          </Field>
          <Field label="Tracking number (AWB)">
            <input className={input} value={own.awb} maxLength={34} onChange={(e) => setOwn({ ...own, awb: e.target.value })} />
          </Field>
          <div className="sm:col-span-2">
            <Field label="Tracking link (optional)">
              <input className={input} value={own.trackingUrl} maxLength={290} placeholder="https://" onChange={(e) => setOwn({ ...own, trackingUrl: e.target.value })} />
            </Field>
          </div>
        </div>
      )}
      <div>
        <button type="submit" className={btn} disabled={!ok || busy}>
          {busy ? 'Saving…' : method === 'TRUSTLON_COURIER' ? 'Book courier pickup' : 'Mark as handed over'}
        </button>
      </div>
    </form>
  );
}

function TrackModal({ open, d, onClose, onSubmit }: { open: boolean; d: SelfShipDetail; onClose: () => void; onSubmit: (b: { status: TrackingStatus; location?: string; note?: string; receivedBy?: string }) => void }) {
  const [status, setStatus] = useState<TrackingStatus | ''>('');
  const [f, setF] = useState({ location: '', note: '', receivedBy: '' });
  useEffect(() => {
    if (open) {
      setStatus(d.allowedTracking[0] ?? '');
      setF({ location: '', note: '', receivedBy: '' });
    }
  }, [open, d]);
  return (
    <Modal open={open} title="Tracking update" onClose={onClose}>
      <form
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (status) onSubmit({ status, location: f.location.trim() || undefined, note: f.note.trim() || undefined, receivedBy: f.receivedBy.trim() || undefined });
        }}
      >
        <Field label="What happened">
          <select className={input} value={status} onChange={(e) => setStatus(e.target.value as TrackingStatus)}>
            {d.allowedTracking.map((s) => (
              <option key={s} value={s}>
                {TRACKING_LABELS[s]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Where (optional)">
          <input className={input} value={f.location} maxLength={80} placeholder="e.g. Bhiwandi hub" onChange={(e) => setF({ ...f, location: e.target.value })} />
        </Field>
        {status === 'DELIVERED' && (
          <Field label="Received by">
            <input className={input} value={f.receivedBy} maxLength={80} onChange={(e) => setF({ ...f, receivedBy: e.target.value })} />
          </Field>
        )}
        {status === 'FAILED_ATTEMPT' && (
          <Field label="Why it failed">
            <input className={input} value={f.note} maxLength={200} placeholder="e.g. Customer not reachable" onChange={(e) => setF({ ...f, note: e.target.value })} />
          </Field>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" className={btnSecondary} onClick={onClose}>
            Close
          </button>
          <button type="submit" className={btn} disabled={!status}>
            Save update
          </button>
        </div>
      </form>
    </Modal>
  );
}

function CancelModal({ open, d, onClose, onSubmit }: { open: boolean; d: SelfShipDetail; onClose: () => void; onSubmit: (reason: string, note?: string) => void }) {
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  return (
    <Modal open={open} title="Cancel this order?" onClose={onClose}>
      <form
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (reason) onSubmit(reason, note.trim() || undefined);
        }}
      >
        <p className="text-sm text-muted">The customer gets a full refund and the units go back to your stock. Cancellations by you count against your performance (target: below 2.5%).</p>
        <Field label="Reason">
          <select className={input} value={reason} onChange={(e) => setReason(e.target.value)}>
            <option value="">Choose a reason</option>
            {Object.entries(d.cancelReasons ?? {}).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Note (optional)">
          <input className={input} value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <div className="flex justify-end gap-2">
          <button type="button" className={btnSecondary} onClick={onClose}>
            Keep the order
          </button>
          <button type="submit" className={btn} disabled={!reason}>
            Cancel order
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function OrderView({ id }: { id: string }) {
  return (
    <SelfShipShell title="Self-ship order" hideTabs>
      <Order id={id} />
    </SelfShipShell>
  );
}
