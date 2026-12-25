'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ProductSearch, type SearchBy } from '@/components/ProductSearch';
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
  Stat,
  Tabs,
  Toggle,
  useAction,
} from '@/components/ui';
import { Dialog, TextField } from '@/design-system';
import { cn } from '@/design-system/utils/cn';
import { useAuth } from '@/features/auth/auth-provider';
import { ago, count, dateTime, money, moneyWhole } from '@/lib/format';
import { qs } from '@/lib/http';
import { useApi, useQueryState } from '@/lib/use-api';
import { PaymentBadge } from './FulfilmentPages';
import {
  COD_LABELS,
  grams,
  HEALTH,
  METHOD_LABELS,
  pct,
  type Scorecard,
  type Scorecards,
  type SelfShipDetail,
  type SelfShipList as SelfShipListData,
  type SelfShipMethod,
  type SelfShipRow,
  type SelfShipSummary,
  type SelfShipTab,
  selfShipApi,
  STAGE_TONE,
  TABS,
  TRACKING_LABELS,
  type TrackingStatus,
} from './selfShip';
import { SelectField } from './warehouse';

const BEFORE_HANDOVER = ['NEW', 'ACCEPTED', 'PACKED', 'PICKUP_SCHEDULED'];

/** The deadline that matters now: confirm by, or hand over by. */
function Deadline({ r }: { r: Pick<SelfShipRow, 'stage' | 'acceptBy' | 'dispatchBy' | 'shippedAt' | 'lateAccept' | 'lateDispatch'> }) {
  const now = Date.now();
  if (r.stage === 'NEW') {
    const late = new Date(r.acceptBy).getTime() < now;
    return (
      <span className={cn('block text-xs', late ? 'font-semibold text-red-700' : 'text-slate-600')}>
        Confirm by {dateTime(r.acceptBy)}
        {late && <span className="block">Late</span>}
      </span>
    );
  }
  if (BEFORE_HANDOVER.includes(r.stage)) {
    const late = new Date(r.dispatchBy).getTime() < now;
    return (
      <span className={cn('block text-xs', late ? 'font-semibold text-red-700' : 'text-slate-600')}>
        Ship by {dateTime(r.dispatchBy)}
        {late && <span className="block">Late for dispatch</span>}
      </span>
    );
  }
  if (r.shippedAt)
    return (
      <span className="block text-xs text-slate-600">
        Handed over {dateTime(r.shippedAt)}
        <span className={cn('block', r.lateDispatch ? 'font-semibold text-amber-700' : 'text-teal-600')}>
          {r.lateDispatch ? 'After the deadline' : 'On time'}
        </span>
      </span>
    );
  return <span className="text-xs text-slate-400">—</span>;
}

function StageBadge({ stage, label }: { stage: SelfShipRow['stage']; label: string }) {
  return <Badge tone={STAGE_TONE[stage]}>{label}</Badge>;
}

/* Self-ship orders: every seller's orders that the seller packs and ships */

export function SelfShipList() {
  const { can } = useAuth();
  const run = useAction();
  const [query, setQuery] = useQueryState({ tab: 'all', q: '', by: 'all', vendorId: '', payment: '', page: '1' });
  const tab = query.tab as SelfShipTab;
  const { data, error, loading, reload } = useApi<SelfShipListData>(
    `/admin/logistics/self-ship${qs({ ...query, by: query.q ? query.by : '', pageSize: 25 })}`,
  );
  const summary = useApi<SelfShipSummary>('/admin/logistics/self-ship/summary');
  const sellers = useApi<Scorecards>('/admin/logistics/self-ship/sellers');
  const [chosen, setChosen] = useState<string[]>([]);
  const [remitting, setRemitting] = useState(false);
  useEffect(() => setChosen([]), [query.tab, query.page, query.q, query.vendorId]);
  const s = summary.data;

  const columns: Array<Column<SelfShipRow>> = [
    ...(tab === 'delivered' && can('shipments:edit')
      ? [
          {
            key: 'pick',
            header: '',
            hideOnMobile: true,
            cell: (r: SelfShipRow) =>
              r.codStatus === 'COLLECTED' ? (
                <input
                  type="checkbox"
                  aria-label={`Choose ${r.subOrderNumber}`}
                  className="h-4 w-4 accent-navy"
                  checked={chosen.includes(r.id)}
                  onChange={() => setChosen((c) => (c.includes(r.id) ? c.filter((x) => x !== r.id) : [...c, r.id]))}
                />
              ) : null,
          },
        ]
      : []),
    {
      key: 'order',
      header: 'Order',
      primary: true,
      cell: (r) => (
        <span className="block min-w-36">
          <span className="block font-mono text-[13px]">{r.subOrderNumber}</span>
          <span className="block text-xs font-normal text-slate-500">
            {r.seller.name} · {ago(r.placedAt)}
          </span>
        </span>
      ),
    },
    {
      key: 'items',
      header: 'Products and destination',
      cell: (r) => (
        <span className="block min-w-44 max-w-60">
          {r.items.slice(0, 2).map((i) => (
            <span key={i.name} className="block truncate">
              {i.quantity} × {i.name}
            </span>
          ))}
          {r.items.length > 2 && <span className="block text-xs text-slate-500">+{r.items.length - 2} more</span>}
          <span className="block text-xs text-slate-500">
            To {r.customer.city} {r.customer.pincode}
          </span>
        </span>
      ),
    },
    {
      key: 'pay',
      header: 'Payment',
      cell: (r) => (
        <span className="block whitespace-nowrap">
          <PaymentBadge mode={r.paymentMode} codPaise={r.paymentMode === 'COD' && r.codPaise ? r.codPaise : undefined} />
          {r.paymentMode === 'COD' && (r.codStatus === 'COLLECTED' || r.codStatus === 'REMITTED') && (
            <span className="mt-1 block text-xs text-slate-500">{COD_LABELS[r.codStatus]}</span>
          )}
        </span>
      ),
    },
    {
      key: 'stage',
      header: 'Stage and next step',
      cell: (r) => (
        <span className="block min-w-40 max-w-56">
          <StageBadge stage={r.stage} label={r.stageLabel} />
          {r.problem && r.problem !== r.stageLabel && <span className="mt-1 block text-xs font-medium text-red-700">{r.problem}</span>}
          {r.nextAction !== 'Done' && <span className="mt-0.5 block text-xs text-slate-500">{r.nextAction}</span>}
        </span>
      ),
    },
    {
      key: 'deadline',
      header: 'Deadline and courier',
      cell: (r) => (
        <span className="block min-w-36">
          <Deadline r={r} />
          {r.awb ? (
            <span className="mt-1 block whitespace-nowrap text-xs text-slate-500">
              {r.courierName} · <span className="font-mono">{r.awb}</span>
            </span>
          ) : null}
        </span>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title="Self-ship orders"
        description="Orders the seller packs at their own address and hands to a courier. Trustlon watches every deadline, the tracking and the cash on delivery."
        actions={
          <>
            <LinkBtn href="/self-ship/sellers">Seller performance</LinkBtn>
            <LinkBtn href="/self-ship/guide" tone="ghost">
              How it works
            </LinkBtn>
          </>
        }
      />
      <div className="space-y-6">
        {s && (
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat label="To confirm" value={count(s.toAccept)} tone={s.toAccept ? 'alert' : 'default'} />
            <Stat label="To pack" value={count(s.toPack)} />
            <Stat label="To ship" value={count(s.toShip)} hint={`${count(s.dueToday)} due today`} />
            <Stat label="In transit" value={count(s.inTransit)} />
            <Stat label="Needs attention" value={count(s.problems)} tone={s.problems ? 'alert' : 'default'} hint="Late, failed, no tracking, RTO" />
            <Stat label="Delivered" value={count(s.delivered)} />
            <Stat label="COD to collect" value={moneyWhole(s.codToCollectPaise)} hint={`${count(s.codToCollectCount)} orders`} />
            <Stat label="COD with couriers" value={moneyWhole(s.codWithCourierPaise)} hint={`${count(s.codWithCourierCount)} delivered, not remitted`} tone={s.codWithCourierPaise ? 'alert' : 'default'} />
          </div>
        )}
        <div>
          <Tabs
            label="Stage"
            tabs={TABS.map((t) => ({ ...t, count: data?.counts[t.key] }))}
            value={tab}
            onChange={(key) => setQuery({ tab: key, page: '1' })}
          />
          <div className="mb-4 flex flex-col gap-2 lg:flex-row lg:items-center">
            <ProductSearch
              value={query.q}
              by={(query.by || 'all') as SearchBy}
              onChange={({ q, by }) => setQuery({ q, by, page: '1' })}
              placeholder="Order no., AWB, or a product: title, SKU, TUIN…"
            />
            <FilterSelect
              label="Seller"
              value={query.vendorId}
              onChange={(vendorId) => setQuery({ vendorId, page: '1' })}
              options={(sellers.data?.items ?? []).map((x) => ({ value: x.vendorId, label: x.name }))}
              className="lg:w-56"
            />
            <FilterSelect
              label="Payment"
              value={query.payment as 'COD' | 'PREPAID' | ''}
              onChange={(payment) => setQuery({ payment, page: '1' })}
              options={[
                { value: 'COD', label: 'Cash on delivery' },
                { value: 'PREPAID', label: 'Prepaid (online)' },
              ]}
              className="lg:w-52"
            />
          </div>
          {tab === 'delivered' && chosen.length > 0 && (
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-teal/30 bg-teal-50 px-4 py-3 text-sm">
              <span className="text-navy">
                {chosen.length} delivered COD order{chosen.length > 1 ? 's' : ''} chosen ·{' '}
                {money((data?.items ?? []).filter((r) => chosen.includes(r.id)).reduce((t, r) => t + r.codPaise, 0))}
              </span>
              <Btn tone="primary" size="sm" onClick={() => setRemitting(true)}>
                Mark cash received
              </Btn>
            </div>
          )}
          {error ? (
            <ErrorState error={error} onRetry={reload} />
          ) : loading && !data ? (
            <Loading />
          ) : data ? (
            <>
              <DataTable
                caption="Self-ship orders"
                columns={columns}
                rows={data.items}
                rowKey={(r) => r.id}
                rowHref={(r) => `/self-ship/${r.id}`}
                empty={
                  <EmptyState
                    title={tab === 'problems' ? 'Nothing needs attention' : 'No orders here'}
                    body="Self-ship orders appear here once a seller with self-ship switched on gets an order."
                  />
                }
              />
              <Pagination
                page={data.page}
                total={data.total}
                totalPages={Math.max(1, Math.ceil(data.total / data.pageSize))}
                onPage={(page) => setQuery({ page: String(page) })}
              />
            </>
          ) : null}
        </div>
      </div>
      <RemitDialog
        open={remitting}
        count={chosen.length}
        onClose={() => setRemitting(false)}
        onConfirm={async (reference) => {
          const r = await run(() => selfShipApi.remit(chosen, reference), 'Cash marked as received');
          if (r) {
            setRemitting(false);
            setChosen([]);
            void reload();
            void summary.reload();
          }
        }}
      />
    </>
  );
}

function RemitDialog({ open, count: n, onClose, onConfirm }: { open: boolean; count: number; onClose: () => void; onConfirm: (ref: string) => Promise<void> }) {
  const [ref, setRef] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open={open} title="Cash received from the courier" onClose={() => !busy && onClose()}>
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          await onConfirm(ref.trim());
          setBusy(false);
        }}
      >
        <p className="text-sm text-slate-600">
          {n} order{n > 1 ? 's' : ''}: the courier has paid this cash into Trustlon’s bank. It then goes to the seller with their next payout.
        </p>
        <TextField label="Bank reference (UTR)" value={ref} maxLength={60} onChange={(e) => setRef(e.target.value)} />
        <div className="flex justify-end gap-2">
          <Btn onClick={onClose} disabled={busy}>
            Cancel
          </Btn>
          <Btn type="submit" tone="primary" loading={busy} disabled={ref.trim().length < 4}>
            Mark received
          </Btn>
        </div>
      </form>
    </Dialog>
  );
}

/* One self-ship order */

export function SelfShipDetailPage({ id }: { id: string }) {
  const { can } = useAuth();
  const { data, error, loading, reload, setData } = useApi<SelfShipDetail>(`/admin/logistics/self-ship/${id}`);
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (loading && !data) return <Loading />;
  if (!data) return null;
  const d = data;
  const edit = can('shipments:edit');
  return (
    <>
      <PageHeader
        back={{ href: '/self-ship', label: 'Self-ship orders' }}
        title={<span className="font-mono">{d.subOrderNumber}</span>}
        description={`Order ${d.orderNumber} · ${d.seller.name} ships this order itself`}
        meta={
          <>
            <StageBadge stage={d.stage} label={d.stageLabel} />
            <PaymentBadge mode={d.payment.mode} codPaise={d.payment.mode === 'COD' ? d.payment.codPaise : undefined} />
            {d.invoice.number && <Badge>Invoice {d.invoice.number}</Badge>}
          </>
        }
      />
      <div className="space-y-6">
        {d.problem && (
          <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
            <strong className="font-semibold">Needs attention:</strong> {d.problem}. Next step for the seller: {d.nextAction.toLowerCase()}.
          </div>
        )}
        {d.cancel && (
          <div className="rounded-lg border border-slate-200 bg-white px-4 py-3 text-sm text-slate-700">
            Cancelled {d.cancel.at ? dateTime(d.cancel.at) : ''} by {d.cancel.by === 'SELLER' ? 'the seller' : d.cancel.by === 'CUSTOMER' ? 'the customer' : 'Trustlon'}: {d.cancel.reason}
          </div>
        )}

        <Card title="Progress">
          <ol className="grid gap-2 sm:grid-cols-5">
            {d.steps.map((step, i) => (
              <li
                key={step.key}
                className={cn(
                  'rounded-lg border px-3 py-2.5',
                  step.done ? 'border-teal/30 bg-teal-50' : 'border-slate-200 bg-slate-50',
                )}
              >
                <p className={cn('text-xs font-semibold', step.done ? 'text-teal-600' : 'text-slate-500')}>
                  {step.done ? '✓' : i + 1} {step.label}
                </p>
                <p className="mt-0.5 text-xs text-slate-500">{step.at ? dateTime(step.at) : 'Not yet'}</p>
              </li>
            ))}
          </ol>
        </Card>

        {edit && <Actions d={d} onDone={setData} />}

        <div className="grid gap-6 lg:grid-cols-2">
          <Card title="Deadlines" description="Clocks start when the order is placed; Sunday is not a working day">
            <KeyValues
              items={[
                ['Confirm by', <Late key="a" at={d.deadlines.acceptBy} done={d.deadlines.acceptedAt} late={d.deadlines.lateAccept} />],
                ['Confirmed', d.deadlines.acceptedAt ? dateTime(d.deadlines.acceptedAt) : 'Not yet'],
                ['Hand to courier by', <Late key="b" at={d.deadlines.dispatchBy} done={d.deadlines.shippedAt} late={d.deadlines.lateDispatch} />],
                ['Handed over', d.deadlines.shippedAt ? dateTime(d.deadlines.shippedAt) : 'Not yet'],
                ['Delivery promised by', d.deadlines.promisedBy ? dateTime(d.deadlines.promisedBy) : '—'],
                ['Delivered', d.deadlines.deliveredAt ? `${dateTime(d.deadlines.deliveredAt)}${d.shipping.receivedBy ? `, to ${d.shipping.receivedBy}` : ''}` : 'Not yet'],
              ]}
            />
          </Card>
          <Card title="Courier and tracking">
            <KeyValues
              items={[
                ['How it ships', d.shipping.method ? METHOD_LABELS[d.shipping.method] : 'Not booked yet'],
                ['Courier', d.shipping.courierName ?? '—'],
                [
                  'Tracking number (AWB)',
                  d.shipping.awb ? (
                    d.shipping.trackingUrl ? (
                      <a key="t" href={d.shipping.trackingUrl} target="_blank" rel="noopener noreferrer" className="font-mono text-teal-600 hover:underline">
                        {d.shipping.awb}
                      </a>
                    ) : (
                      <span key="t" className="font-mono">{d.shipping.awb}</span>
                    )
                  ) : (
                    '—'
                  ),
                ],
                ['Courier pickup', d.shipping.pickupOn ? d.shipping.pickupOn.slice(0, 10) : '—'],
                ['Freight (Trustlon courier)', d.shipping.freightPaise !== null ? money(d.shipping.freightPaise) : '—'],
                ['Tracking updates', `${d.shipping.trackingUpdates}${d.shipping.lastTrackingAt ? `, last ${ago(d.shipping.lastTrackingAt)}` : ''}`],
                ['Delivery attempts', d.shipping.attempts ? `${d.shipping.attempts}${d.shipping.failureReason ? ` · ${d.shipping.failureReason}` : ''}` : '—'],
              ]}
            />
          </Card>
          <Card title="Pickup from (seller)">
            <KeyValues
              items={[
                ['Seller', `${d.seller.name}${d.seller.legalName ? ` (${d.seller.legalName})` : ''}`],
                ['GSTIN', d.seller.gstin ?? 'Missing'],
                ['Address', [d.seller.pickupAddress, d.seller.pickupCity, d.seller.pickupState, d.seller.pickupPincode].filter(Boolean).join(', ') || 'Missing'],
                ['Contact', [d.seller.contactName, d.seller.phone].filter(Boolean).join(' · ') || 'Missing'],
              ]}
            />
          </Card>
          <Card title="Deliver to (customer)">
            <KeyValues
              items={[
                ['Customer', `${d.customer.name} · ${d.customer.mobile}`],
                ['Address', [d.customer.line1, d.customer.line2, d.customer.landmark, d.customer.city, d.customer.state, d.customer.pincode].filter(Boolean).join(', ')],
              ]}
            />
          </Card>
          <Card title="Parcel">
            <KeyValues
              columns={3}
              items={[
                ['Weight', grams(d.parcel.weightGrams)],
                ['Size (L × W × H)', d.parcel.lengthCm ? `${d.parcel.lengthCm} × ${d.parcel.widthCm} × ${d.parcel.heightCm} cm` : '—'],
                ['Charged as', grams(d.parcel.chargeableGrams)],
                ['Boxes', String(d.parcel.boxes)],
              ]}
            />
            <p className="mt-3 text-xs text-slate-500">Couriers charge the higher of actual weight and size weight (L × W × H ÷ 5000 kg).</p>
          </Card>
          <Card title="Payment and cash on delivery">
            <KeyValues
              items={[
                ['Payment', d.payment.mode === 'COD' ? 'Cash on delivery' : `Prepaid online (${d.payment.method})`],
                ['Order total', money(d.totals.totalPaise - d.totals.refundPaise)],
                ['Cash to collect', d.payment.mode === 'COD' ? money(d.payment.codPaise) : 'Nothing: paid online'],
                ['Cash status', COD_LABELS[d.payment.codStatus]],
                ['Collected', d.payment.codCollectedAt ? dateTime(d.payment.codCollectedAt) : '—'],
                ['Remitted', d.payment.codRemittedAt ? `${dateTime(d.payment.codRemittedAt)} · ${d.payment.codRemittanceRef}` : '—'],
              ]}
            />
          </Card>
        </div>

        <Card title="Products">
          <DataTable
            caption="Products in this order"
            rows={d.items}
            rowKey={(i) => `${i.productId}-${i.productName}`}
            columns={[
              { key: 'p', header: 'Product', primary: true, cell: (i) => <span className="block min-w-44">{i.productName}{i.brand && <span className="block text-xs text-slate-500">{i.brand}</span>}</span> },
              { key: 'sku', header: 'SKU', cell: (i) => i.sku ?? <span className="text-slate-400">—</span> },
              { key: 'tuin', header: 'TUIN', cell: (i) => <span className="font-mono text-xs">{i.tuin ?? '—'}</span> },
              { key: 'q', header: 'Units', align: 'end', cell: (i) => i.quantity },
              { key: 'price', header: 'Price', align: 'end', cell: (i) => money(i.unitPricePaise * i.quantity) },
            ]}
          />
        </Card>

        <Card title="Timeline" description="What the customer sees on their order page">
          <ol className="space-y-3">
            {[...d.timeline].reverse().map((e, i) => (
              <li key={`${e.occurredAt}-${i}`} className="flex gap-3">
                <span aria-hidden className={cn('mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full', i === 0 ? 'bg-teal' : 'bg-slate-300')} />
                <span className="min-w-0">
                  <span className="block text-sm text-navy">{e.title}</span>
                  <span className="block text-xs text-slate-500">
                    {dateTime(e.occurredAt)}
                    {e.location ? ` · ${e.location}` : ''}
                  </span>
                </span>
              </li>
            ))}
          </ol>
        </Card>
      </div>
    </>
  );
}

function Late({ at, done, late }: { at: string; done: string | null; late: boolean }) {
  const passed = !done && new Date(at).getTime() < Date.now();
  return (
    <span>
      {dateTime(at)}{' '}
      {(late || passed) && <Badge tone="danger">{done ? 'Missed' : 'Late'}</Badge>}
      {done && !late && <Badge tone="success">Met</Badge>}
    </span>
  );
}

/** What Trustlon staff can do for the seller at this stage. */
function Actions({ d, onDone }: { d: SelfShipDetail; onDone: (d: SelfShipDetail) => void }) {
  const run = useAction();
  const [busy, setBusy] = useState<string | null>(null);
  const [dialog, setDialog] = useState<'pack' | 'ship' | 'track' | 'cancel' | null>(null);
  const act = async (key: string, fn: () => Promise<SelfShipDetail>, msg: string) => {
    setBusy(key);
    const r = await run(fn, msg);
    setBusy(null);
    if (r) {
      onDone(r);
      setDialog(null);
    }
    return r;
  };
  const buttons: React.ReactNode[] = [];
  if (d.stage === 'NEW')
    buttons.push(
      <Btn key="a" tone="primary" loading={busy === 'accept'} onClick={() => act('accept', () => selfShipApi.accept(d.id), 'Order confirmed')}>
        Confirm order
      </Btn>,
    );
  if (d.stage === 'ACCEPTED' || d.stage === 'PACKED')
    buttons.push(
      <Btn key="p" tone={d.stage === 'ACCEPTED' ? 'primary' : 'secondary'} onClick={() => setDialog('pack')}>
        {d.stage === 'PACKED' ? 'Change parcel size' : 'Pack and weigh'}
      </Btn>,
    );
  if (d.stage === 'PACKED')
    buttons.push(
      <Btn key="s" tone="primary" onClick={() => setDialog('ship')}>
        Book courier or add AWB
      </Btn>,
    );
  if (d.stage === 'PICKUP_SCHEDULED')
    buttons.push(
      <Btn key="u" tone="primary" loading={busy === 'pickup'} onClick={() => act('pickup', () => selfShipApi.pickedUp(d.id), 'Marked as handed to the courier')}>
        Courier has picked it up
      </Btn>,
    );
  if (d.allowedTracking.length)
    buttons.push(
      <Btn key="t" tone="primary" onClick={() => setDialog('track')}>
        Add tracking update
      </Btn>,
    );
  if (d.cancelReasons)
    buttons.push(
      <Btn key="c" tone="ghost" onClick={() => setDialog('cancel')}>
        Cancel order
      </Btn>,
    );
  if (!buttons.length) return null;
  return (
    <Card title="Act for the seller" description="Normally the seller does this in their seller panel. Every step you take here is saved in the audit log.">
      <div className="flex flex-wrap gap-2">{buttons}</div>
      <PackDialog open={dialog === 'pack'} d={d} onClose={() => setDialog(null)} onSubmit={(body) => act('pack', () => selfShipApi.pack(d.id, body), 'Packed')} />
      <ShipDialog open={dialog === 'ship'} d={d} onClose={() => setDialog(null)} onSubmit={(body) => act('ship', () => selfShipApi.ship(d.id, body), 'Shipping saved')} />
      <TrackDialog open={dialog === 'track'} d={d} onClose={() => setDialog(null)} onSubmit={(body) => act('track', () => selfShipApi.track(d.id, body), 'Tracking updated')} />
      <CancelDialog open={dialog === 'cancel'} d={d} onClose={() => setDialog(null)} onSubmit={(reason, note) => act('cancel', () => selfShipApi.cancel(d.id, reason, note), 'Order cancelled')} />
    </Card>
  );
}

function FormFooter({ onClose, busy, label, disabled }: { onClose: () => void; busy: boolean; label: string; disabled?: boolean }) {
  return (
    <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
      <Btn onClick={onClose} disabled={busy}>
        Close
      </Btn>
      <Btn type="submit" tone="primary" loading={busy} disabled={disabled}>
        {label}
      </Btn>
    </div>
  );
}

function PackDialog({ open, d, onClose, onSubmit }: { open: boolean; d: SelfShipDetail; onClose: () => void; onSubmit: (b: { weightGrams: number; lengthCm: number; widthCm: number; heightCm: number; boxes: number }) => Promise<unknown> }) {
  const [f, setF] = useState({ w: '', l: '', b: '', h: '', boxes: '1' });
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) setF({ w: String(d.parcel.weightGrams ?? ''), l: String(d.parcel.lengthCm ?? ''), b: String(d.parcel.widthCm ?? ''), h: String(d.parcel.heightCm ?? ''), boxes: String(d.parcel.boxes || 1) });
  }, [open, d]);
  const n = (v: string) => Number(v) || 0;
  const vol = Math.ceil((n(f.l) * n(f.b) * n(f.h)) / 5);
  const ok = n(f.w) >= 10 && n(f.l) > 0 && n(f.b) > 0 && n(f.h) > 0;
  const field = (k: keyof typeof f, label: string) => (
    <TextField label={label} inputMode="numeric" value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value.replace(/\D/g, '').slice(0, 5) })} />
  );
  return (
    <Dialog open={open} title="Pack and weigh" onClose={() => !busy && onClose()}>
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          await onSubmit({ weightGrams: n(f.w), lengthCm: n(f.l), widthCm: n(f.b), heightCm: n(f.h), boxes: n(f.boxes) || 1 });
          setBusy(false);
        }}
      >
        <p className="text-sm text-slate-600">Weigh the packed parcel. The tax invoice is issued now and goes inside the box with the packing slip.</p>
        <div className="grid grid-cols-2 gap-3">
          {field('w', 'Weight (grams)')}
          {field('boxes', 'Boxes')}
          {field('l', 'Length (cm)')}
          {field('b', 'Width (cm)')}
          {field('h', 'Height (cm)')}
        </div>
        {ok && (
          <p className="text-sm text-slate-600">
            Charged as <strong>{grams(Math.max(n(f.w), vol))}</strong> (size weight {grams(vol)}).
          </p>
        )}
        <FormFooter onClose={onClose} busy={busy} label="Save parcel" disabled={!ok} />
      </form>
    </Dialog>
  );
}

function ShipDialog({ open, d, onClose, onSubmit }: { open: boolean; d: SelfShipDetail; onClose: () => void; onSubmit: (b: { method: SelfShipMethod; courierId?: string; courierName?: string; awb?: string; trackingUrl?: string }) => Promise<unknown> }) {
  const [method, setMethod] = useState<SelfShipMethod>('TRUSTLON_COURIER');
  const [courierId, setCourierId] = useState('');
  const [own, setOwn] = useState({ courierName: '', awb: '', trackingUrl: '' });
  const [busy, setBusy] = useState(false);
  const ok = method === 'TRUSTLON_COURIER' ? Boolean(courierId) : own.courierName.trim().length >= 2 && /^[A-Z0-9-]{6,30}$/.test(own.awb.replace(/\s+/g, '').toUpperCase());
  return (
    <Dialog open={open} title="Ship the parcel" onClose={() => !busy && onClose()} className="sm:max-w-2xl">
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          await onSubmit(method === 'TRUSTLON_COURIER' ? { method, courierId } : { method, courierName: own.courierName.trim(), awb: own.awb, trackingUrl: own.trackingUrl.trim() || undefined });
          setBusy(false);
        }}
      >
        <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="How it ships">
          {(['TRUSTLON_COURIER', 'OWN_COURIER'] as const).map((m) => (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={method === m}
              onClick={() => setMethod(m)}
              className={cn('rounded-lg border p-3 text-start text-sm', method === m ? 'border-navy bg-navy-50' : 'border-slate-200 hover:bg-slate-50')}
            >
              <span className="block font-semibold text-navy">{m === 'TRUSTLON_COURIER' ? 'Trustlon courier' : 'Own courier'}</span>
              <span className="block text-xs text-slate-500">
                {m === 'TRUSTLON_COURIER' ? 'Book at Trustlon rates; the courier picks up from the seller.' : 'The seller already booked; enter the tracking number.'}
              </span>
            </button>
          ))}
        </div>
        {method === 'TRUSTLON_COURIER' ? (
          d.couriers.length ? (
            <DataTable
              caption="Couriers"
              rows={d.couriers}
              rowKey={(c) => c.id}
              columns={[
                {
                  key: 'pick',
                  header: '',
                  cell: (c) => (
                    <input type="radio" name="courier" aria-label={c.name} disabled={!c.available} checked={courierId === c.id} onChange={() => setCourierId(c.id)} className="h-4 w-4 accent-navy" />
                  ),
                },
                { key: 'n', header: 'Courier', primary: true, cell: (c) => c.name },
                { key: 'z', header: 'Zone', cell: (c) => c.zone.toLowerCase() },
                { key: 'd', header: 'Days', cell: (c) => `${c.tatDays} days` },
                { key: 'f', header: 'Price', align: 'end', cell: (c) => (c.freightPaise !== null ? money(c.freightPaise) : '—') },
                { key: 'r', header: 'Can take it?', cell: (c) => (c.available ? <Badge tone="success">Yes</Badge> : <span className="text-xs text-red-700">{c.reasons.join(', ')}</span>) },
              ]}
            />
          ) : (
            <p className="text-sm text-slate-600">No active Trustlon courier. Add one in Courier partners, or use the seller’s own courier.</p>
          )
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            <TextField label="Courier name" value={own.courierName} maxLength={60} placeholder="e.g. Blue Dart" onChange={(e) => setOwn({ ...own, courierName: e.target.value })} />
            <TextField label="Tracking number (AWB)" value={own.awb} maxLength={34} onChange={(e) => setOwn({ ...own, awb: e.target.value })} />
            <div className="sm:col-span-2">
              <TextField label="Tracking link (optional)" value={own.trackingUrl} maxLength={290} placeholder="https://" onChange={(e) => setOwn({ ...own, trackingUrl: e.target.value })} />
            </div>
          </div>
        )}
        <FormFooter onClose={onClose} busy={busy} label={method === 'TRUSTLON_COURIER' ? 'Book courier' : 'Mark as shipped'} disabled={!ok} />
      </form>
    </Dialog>
  );
}

function TrackDialog({ open, d, onClose, onSubmit }: { open: boolean; d: SelfShipDetail; onClose: () => void; onSubmit: (b: { status: TrackingStatus; location?: string; note?: string; receivedBy?: string }) => Promise<unknown> }) {
  const [status, setStatus] = useState<TrackingStatus | ''>('');
  const [f, setF] = useState({ location: '', note: '', receivedBy: '' });
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) {
      setStatus(d.allowedTracking[0] ?? '');
      setF({ location: '', note: '', receivedBy: '' });
    }
  }, [open, d]);
  return (
    <Dialog open={open} title="Tracking update" onClose={() => !busy && onClose()}>
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!status) return;
          setBusy(true);
          await onSubmit({ status, location: f.location.trim() || undefined, note: f.note.trim() || undefined, receivedBy: f.receivedBy.trim() || undefined });
          setBusy(false);
        }}
      >
        <SelectField label="What happened" value={status} onChange={(v) => setStatus(v as TrackingStatus)} options={d.allowedTracking.map((s) => ({ value: s, label: TRACKING_LABELS[s] }))} />
        <TextField label="Where (optional)" value={f.location} maxLength={80} placeholder="e.g. Bhiwandi hub" onChange={(e) => setF({ ...f, location: e.target.value })} />
        {status === 'DELIVERED' && <TextField label="Received by" value={f.receivedBy} maxLength={80} onChange={(e) => setF({ ...f, receivedBy: e.target.value })} />}
        {status === 'FAILED_ATTEMPT' && <TextField label="Why it failed" value={f.note} maxLength={200} placeholder="e.g. Customer not reachable" onChange={(e) => setF({ ...f, note: e.target.value })} />}
        {status === 'DELIVERED' && d.payment.mode === 'COD' && (
          <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">The courier now holds {money(d.payment.codPaise)} in cash until it is remitted to Trustlon.</p>
        )}
        <FormFooter onClose={onClose} busy={busy} label="Save update" disabled={!status} />
      </form>
    </Dialog>
  );
}

function CancelDialog({ open, d, onClose, onSubmit }: { open: boolean; d: SelfShipDetail; onClose: () => void; onSubmit: (reason: string, note?: string) => Promise<unknown> }) {
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open={open} title="Cancel this order" onClose={() => !busy && onClose()}>
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          await onSubmit(reason, note.trim() || undefined);
          setBusy(false);
        }}
      >
        <p className="text-sm text-slate-600">The customer is refunded and the units go back to the seller’s stock. Seller cancellations count against their performance.</p>
        <SelectField label="Reason" value={reason} placeholder="Choose a reason" onChange={setReason} options={Object.entries(d.cancelReasons ?? {}).map(([value, label]) => ({ value, label }))} />
        <TextField label="Note (optional)" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />
        <FormFooter onClose={onClose} busy={busy} label="Cancel order" disabled={!reason} />
      </form>
    </Dialog>
  );
}

/* Seller performance */

function Rate({ value, target, kind }: { value: number | null; target?: { max?: number; min?: number }; kind: 'max' | 'min' }) {
  if (value === null) return <span className="text-slate-400">—</span>;
  const bad = target ? (kind === 'max' ? value > (target.max ?? 1) : value < (target.min ?? 0)) : false;
  return <span className={cn('tabular-nums', bad ? 'font-semibold text-red-700' : 'text-navy')}>{pct(value)}</span>;
}

export function SelfShipSellersPage() {
  const { can } = useAuth();
  const { data, error, loading, reload } = useApi<Scorecards>('/admin/logistics/self-ship/sellers');
  const [editing, setEditing] = useState<Scorecard | null>(null);
  const [adding, setAdding] = useState(false);
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (loading && !data) return <Loading />;
  if (!data) return null;
  const t = data.targets;
  return (
    <>
      <PageHeader
        back={{ href: '/self-ship', label: 'Self-ship orders' }}
        title="Seller performance"
        description="Last 30 days for every seller on self-ship. Sellers who keep missing these targets can lose self-ship and move to Fulfilled by Trustlon."
        actions={can('shipments:edit') ? <Btn tone="primary" onClick={() => setAdding(true)}>Switch on self-ship for a seller</Btn> : undefined}
      />
      <div className="space-y-6">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {(['cancelRate', 'lateDispatchRate', 'validTrackingRate', 'onTimeDeliveryRate'] as const).map((k) => (
            <div key={k} className="rounded-lg border border-slate-200 bg-white p-4">
              <p className="text-xs font-medium text-slate-500">Target</p>
              <p className="mt-1 text-sm font-semibold text-navy">{t[k].label}</p>
            </div>
          ))}
        </div>
        <DataTable
          caption="Seller scorecards"
          rows={data.items}
          rowKey={(r) => r.vendorId}
          empty={<EmptyState title="No sellers on self-ship" body="Switch self-ship on for a seller to see them here." />}
          columns={[
            {
              key: 'n',
              header: 'Seller',
              primary: true,
              cell: (r) => (
                <span className="block min-w-40">
                  <Link href={`/self-ship?vendorId=${r.vendorId}`} className="font-medium text-navy hover:underline">
                    {r.name}
                  </Link>
                  <span className="block text-xs text-slate-500">
                    {r.city ?? '—'} · {r.selfShip ? `${r.handlingDays}-day handling` : 'Self-ship off'}
                  </span>
                  <span className="block text-xs text-slate-500">
                    {r.method === 'TRUSTLON_COURIER' ? 'Trustlon courier' : 'Own courier'}
                    {r.cod ? ' · takes COD' : ''}
                  </span>
                </span>
              ),
            },
            { key: 'h', header: 'Health', cell: (r) => <Badge tone={HEALTH[r.health].tone}>{HEALTH[r.health].label}</Badge> },
            { key: 'o', header: 'Orders', align: 'end', cell: (r) => <span className="tabular-nums">{r.orders}<span className="block text-xs text-slate-500">{r.open} open</span></span> },
            { key: 'c', header: 'Seller cancels', align: 'end', cell: (r) => <Rate value={r.cancelRate} target={t.cancelRate} kind="max" /> },
            { key: 'l', header: 'Late dispatch', align: 'end', cell: (r) => <Rate value={r.lateDispatchRate} target={t.lateDispatchRate} kind="max" /> },
            { key: 'v', header: 'Valid tracking', align: 'end', cell: (r) => <Rate value={r.validTrackingRate} target={t.validTrackingRate} kind="min" /> },
            { key: 'd', header: 'On-time delivery', align: 'end', cell: (r) => <Rate value={r.onTimeDeliveryRate} target={t.onTimeDeliveryRate} kind="min" /> },
            { key: 'r', header: 'RTO', align: 'end', hideOnMobile: true, cell: (r) => <Rate value={r.rtoRate} kind="max" /> },
            { key: 'cash', header: 'COD with courier', align: 'end', hideOnMobile: true, cell: (r) => <span className="whitespace-nowrap">{moneyWhole(r.codPendingPaise)}</span> },
            ...(can('shipments:edit')
              ? [{ key: 'e', header: '', cell: (r: Scorecard) => <Btn size="sm" onClick={() => setEditing(r)}>Settings</Btn> }]
              : []),
          ]}
        />
      </div>
      <SellerSettingsDialog
        seller={editing}
        onClose={() => setEditing(null)}
        onSaved={() => {
          setEditing(null);
          void reload();
        }}
      />
      <AddSellerDialog
        open={adding}
        onClose={() => setAdding(false)}
        onPick={(s) => {
          setAdding(false);
          setEditing({ ...s, selfShip: true } as Scorecard);
        }}
      />
    </>
  );
}

function SellerSettingsDialog({ seller, onClose, onSaved }: { seller: Scorecard | null; onClose: () => void; onSaved: () => void }) {
  const run = useAction();
  const [f, setF] = useState({ selfShip: true, handlingDays: '1', acceptWithinHours: '24' });
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (seller) setF({ selfShip: seller.selfShip, handlingDays: String(seller.handlingDays ?? 1), acceptWithinHours: String(seller.acceptWithinHours ?? 24) });
  }, [seller]);
  return (
    <Dialog open={Boolean(seller)} title={seller ? `Self-ship for ${seller.name}` : ''} onClose={() => !busy && onClose()}>
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!seller) return;
          setBusy(true);
          const r = await run(
            () => selfShipApi.saveSeller(seller.vendorId, { selfShip: f.selfShip, handlingDays: Number(f.handlingDays) || 1, acceptWithinHours: Number(f.acceptWithinHours) || 24 }),
            'Saved',
          );
          setBusy(false);
          if (r) onSaved();
        }}
      >
        <Toggle
          label="Seller ships their own orders"
          description="New orders from this seller go to the seller to pack and ship, not to a Trustlon warehouse."
          checked={f.selfShip}
          onChange={(selfShip) => setF({ ...f, selfShip })}
        />
        <SelectField label="Handling time" value={f.handlingDays} onChange={(handlingDays) => setF({ ...f, handlingDays })} options={[1, 2, 3, 4, 5].map((n) => ({ value: String(n), label: `${n} working day${n > 1 ? 's' : ''} to hand over` }))} />
        <SelectField label="Confirm new orders within" value={f.acceptWithinHours} onChange={(acceptWithinHours) => setF({ ...f, acceptWithinHours })} options={[6, 12, 24, 48].map((n) => ({ value: String(n), label: `${n} hours` }))} />
        <FormFooter onClose={onClose} busy={busy} label="Save" />
      </form>
    </Dialog>
  );
}

function AddSellerDialog({ open, onClose, onPick }: { open: boolean; onClose: () => void; onPick: (s: { vendorId: string; name: string; handlingDays: number; acceptWithinHours: number }) => void }) {
  const [q, setQ] = useState('');
  const { data } = useApi<Array<{ id: string; displayName: string; selfShip: boolean }>>(open ? `/admin/logistics/self-ship/seller-search${qs({ q })}` : null);
  return (
    <Dialog open={open} title="Switch on self-ship" onClose={onClose}>
      <div className="space-y-3">
        <TextField label="Find a seller" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Store name" />
        <ul className="max-h-72 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200">
          {(data ?? []).map((v) => (
            <li key={v.id}>
              <button
                type="button"
                onClick={() => onPick({ vendorId: v.id, name: v.displayName, handlingDays: 1, acceptWithinHours: 24 })}
                className="flex w-full items-center justify-between px-3 py-2 text-start text-sm hover:bg-slate-50"
              >
                <span className="text-navy">{v.displayName}</span>
                {v.selfShip ? <Badge tone="success">Self-ship on</Badge> : <Badge>Ships via Trustlon</Badge>}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </Dialog>
  );
}

/* How self-ship works */

const FLOW: Array<[string, string, string, string, string]> = [
  ['1', 'Order placed', 'Customer', 'Paid online, or cash on delivery. The order goes straight to the seller (not to a Trustlon warehouse).', 'Clock starts'],
  ['2', 'Confirm', 'Seller', 'Seller checks stock and confirms, or cancels with a reason (refund is automatic).', 'Within 24 hours (set per seller)'],
  ['3', 'Pack and weigh', 'Seller', 'Pack safely, enter weight and box size. The tax invoice is issued; print it with the shipping label and packing slip.', 'Same day'],
  ['4', 'Book courier', 'Seller', 'Trustlon courier: choose a partner, pickup is booked and the AWB comes automatically. Own courier: enter courier name and AWB.', 'Before the hand-over deadline'],
  ['5', 'Hand over', 'Seller and courier', 'The courier collects the parcel. This is the dispatch time that counts for late dispatch.', 'By the end of the handling day(s)'],
  ['6', 'Tracking', 'Courier / seller', 'In transit, out for delivery, delivered (with who received it), failed attempt, or return to seller (RTO).', 'An update at least every 3 days'],
  ['7', 'Delivered', 'Courier', 'Customer sees Delivered; the return window starts. For COD, the courier now holds the cash.', 'By the promised date'],
  ['8', 'Cash and payout', 'Trustlon finance', 'Courier pays COD into Trustlon’s bank (UTR). Prepaid and remitted COD go to the seller in the next payout, less fees.', 'Courier remits in ~7 days'],
];

const NEEDS: Array<[string, string]> = [
  ['Self-ship switched on', 'Trustlon turns it on per seller in Seller performance, after checking the pickup address.'],
  ['Pickup address, PIN code, contact and phone', 'Printed as the “From” address; the courier calls this number at pickup.'],
  ['GSTIN', 'Needed on the tax invoice packed inside each parcel.'],
  ['A courier', 'A Trustlon partner courier that picks up from the seller’s PIN code, or the seller’s own courier account.'],
  ['Handling time and cut-off', '1 to 5 working days to hand over; orders after the cut-off time count from the next day.'],
  ['SKU on every product', 'The seller’s own code, printed on the packing slip. Every product also has a TUIN from Trustlon.'],
  ['Stock kept up to date', 'The seller keeps their own stock in the seller panel; it is what customers can buy.'],
  ['Packing material and a printer', 'For the label, invoice and packing slip.'],
];

export function SelfShipGuidePage() {
  return (
    <>
      <PageHeader
        back={{ href: '/self-ship', label: 'Self-ship orders' }}
        title="How self-ship works"
        description="The seller keeps the stock and ships each order from their own address. Trustlon gives them couriers, watches the deadlines and tracking, and handles the cash on delivery."
      />
      <div className="space-y-6">
        <Card title="Step by step" description="From the order to the payout">
          <DataTable
            caption="Self-ship steps"
            rows={FLOW}
            rowKey={(r) => r[0]}
            columns={[
              { key: 'n', header: '#', cell: (r) => <span className="font-semibold text-navy">{r[0]}</span> },
              { key: 's', header: 'Step', primary: true, cell: (r) => <span className="font-medium">{r[1]}</span> },
              { key: 'w', header: 'Who', cell: (r) => r[2] },
              { key: 'd', header: 'What happens', cell: (r) => <span className="block min-w-64 text-slate-700">{r[3]}</span> },
              { key: 't', header: 'Deadline', cell: (r) => <span className="text-xs text-slate-600">{r[4]}</span> },
            ]}
          />
        </Card>
        <div className="grid gap-6 lg:grid-cols-2">
          <Card title="What a seller needs" description="The seller panel shows this as a checklist">
            <ul className="space-y-3">
              {NEEDS.map(([title, body]) => (
                <li key={title} className="flex gap-3">
                  <span aria-hidden className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-teal-50 text-xs font-bold text-teal-600">✓</span>
                  <span>
                    <span className="block text-sm font-medium text-navy">{title}</span>
                    <span className="block text-xs text-slate-600">{body}</span>
                  </span>
                </li>
              ))}
            </ul>
          </Card>
          <Card title="How sellers are measured" description="Last 30 days; shown to the seller too">
            <DataTable
              caption="Targets"
              rows={[
                ['Seller cancellations', 'Orders the seller cancelled ÷ all orders', 'Below 2.5%'],
                ['Late dispatch', 'Handed over after the deadline ÷ handed over', 'Below 4%'],
                ['Valid tracking', 'Handed over with an AWB and at least one tracking update', '95% or more'],
                ['On-time delivery', 'Delivered by the promised date ÷ delivered', '90% or more'],
                ['Health', 'Good: all targets met · At risk: one missed · Poor: two or more', '—'],
              ]}
              rowKey={(r) => r[0]}
              columns={[
                { key: 'm', header: 'Measure', primary: true, cell: (r) => r[0] },
                { key: 'h', header: 'How', cell: (r) => <span className="text-xs text-slate-600">{r[1]}</span> },
                { key: 't', header: 'Target', cell: (r) => <span className="whitespace-nowrap font-medium">{r[2]}</span> },
              ]}
            />
          </Card>
          <Card title="Cash on delivery and online payment">
            <DataTable
              caption="Payment types"
              rows={[
                ['Prepaid (UPI, card, net banking, wallet)', 'Customer paid Trustlon at checkout. Nothing to collect at the door.', 'Paid to the seller after delivery, in the payout.'],
                ['Cash on delivery', 'Courier collects cash at the door → “With courier”. Courier pays Trustlon’s bank → “Remitted” (with UTR).', 'Paid to the seller once remitted, in the payout.'],
              ]}
              rowKey={(r) => r[0]}
              columns={[
                { key: 'p', header: 'Payment', primary: true, cell: (r) => r[0] },
                { key: 'f', header: 'Cash flow', cell: (r) => <span className="text-xs text-slate-600">{r[1]}</span> },
                { key: 's', header: 'Seller gets it', cell: (r) => <span className="text-xs text-slate-600">{r[2]}</span> },
              ]}
            />
          </Card>
          <Card title="Self-ship or Fulfilled by Trustlon?">
            <DataTable
              caption="Compare"
              rows={[
                ['Where the stock is', 'Seller’s own shop or warehouse', 'Trustlon warehouse'],
                ['Who packs', 'Seller', 'Trustlon team'],
                ['Courier', 'Trustlon courier or seller’s own', 'Trustlon books it'],
                ['Badges', 'No “Fulfilled by Trustlon” badge', '“Fulfilled by Trustlon”, faster delivery'],
                ['Store stock', 'Seller updates it', 'Follows the warehouse automatically'],
              ]}
              rowKey={(r) => r[0]}
              columns={[
                { key: 'a', header: '', primary: true, cell: (r) => <span className="font-medium">{r[0]}</span> },
                { key: 'b', header: 'Self-ship', cell: (r) => r[1] },
                { key: 'c', header: 'Fulfilled by Trustlon', cell: (r) => r[2] },
              ]}
            />
          </Card>
        </div>
      </div>
    </>
  );
}

/** Overview card. */
export function SelfShipOverview() {
  const { data } = useApi<SelfShipSummary>('/admin/logistics/self-ship/summary');
  if (!data) return null;
  return (
    <Card title="Self-ship (sellers ship themselves)" description="Orders packed and shipped by sellers from their own address">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="To confirm or pack" value={count(data.toAccept + data.toPack)} href="/self-ship?tab=to_accept" />
        <Stat label="To ship" value={count(data.toShip)} hint={`${count(data.dueToday)} due today`} href="/self-ship?tab=to_ship" />
        <Stat label="Needs attention" value={count(data.problems)} tone={data.problems ? 'alert' : 'default'} hint="Late, failed, no tracking" href="/self-ship?tab=problems" />
        <Stat label="Sellers on self-ship" value={count(data.sellers)} href="/self-ship/sellers" />
      </div>
    </Card>
  );
}
