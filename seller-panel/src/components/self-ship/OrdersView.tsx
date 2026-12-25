'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { qs, rupeesWhole, since, when } from '@/lib/seller-api';
import { COD_LABELS, type SelfShipList, type SelfShipRow, type SelfShipTab, STAGE_TONE, TABS } from '@/lib/self-ship';
import { ProductSearch, type SearchBy } from './ProductSearch';
import { SelfShipShell, useLoad, useSeller } from './SelfShipShell';
import { btnSecondary, type Col, input, Pill, Stat, Table, Tabs } from './ui';

const BEFORE_HANDOVER = ['NEW', 'ACCEPTED', 'PACKED', 'PICKUP_SCHEDULED'];

export function Deadline({ r }: { r: Pick<SelfShipRow, 'stage' | 'acceptBy' | 'dispatchBy' | 'shippedAt' | 'lateDispatch'> }) {
  const now = Date.now();
  if (r.stage === 'NEW') {
    const late = new Date(r.acceptBy).getTime() < now;
    return <span className={`block text-xs ${late ? 'font-semibold text-error' : 'text-muted'}`}>Confirm by {when(r.acceptBy)}{late ? ' · late' : ''}</span>;
  }
  if (BEFORE_HANDOVER.includes(r.stage)) {
    const late = new Date(r.dispatchBy).getTime() < now;
    return <span className={`block text-xs ${late ? 'font-semibold text-error' : 'text-muted'}`}>Hand over by {when(r.dispatchBy)}{late ? ' · late' : ''}</span>;
  }
  if (r.shippedAt)
    return (
      <span className={`block text-xs ${r.lateDispatch ? 'text-warning' : 'text-success'}`}>
        Handed over {when(r.shippedAt)} · {r.lateDispatch ? 'late' : 'on time'}
      </span>
    );
  return <span className="text-xs text-muted">—</span>;
}

export const PayPill = ({ r }: { r: Pick<SelfShipRow, 'paymentMode' | 'codPaise'> }) =>
  r.paymentMode === 'COD' ? <Pill tone="warning">COD {r.codPaise ? rupeesWhole(r.codPaise) : ''}</Pill> : <Pill tone="success">Prepaid online</Pill>;

function Orders() {
  const router = useRouter();
  const { vendorId, summary } = useSeller();
  const [tab, setTab] = useState<SelfShipTab>('all');
  const [search, setSearch] = useState<{ q: string; by: SearchBy }>({ q: '', by: 'all' });
  const [payment, setPayment] = useState('');
  const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [tab, search, payment, vendorId]);
  const { data, error, loading } = useLoad<SelfShipList>(
    `/seller/self-ship/orders${qs({ tab, q: search.q, by: search.q ? search.by : '', payment, vendorId, page, pageSize: 20 })}`,
  );
  const s = summary;
  const cols: Array<Col<SelfShipRow>> = [
    {
      key: 'o',
      header: 'Order',
      cell: (r) => (
        <span className="block min-w-36">
          <span className="block font-mono text-[13px] font-semibold text-panel-deep">{r.subOrderNumber}</span>
          <span className="block text-xs text-muted">
            {since(r.placedAt)}
            {vendorId ? '' : ` · ${r.seller.name}`}
          </span>
        </span>
      ),
    },
    {
      key: 'p',
      header: 'Products',
      cell: (r) => (
        <span className="block min-w-44 max-w-64">
          {r.items.slice(0, 2).map((i) => (
            <span key={i.name} className="block truncate">
              {i.quantity} × {i.name}
            </span>
          ))}
          <span className="block text-xs text-muted">
            To {r.customer.city} {r.customer.pincode}
          </span>
        </span>
      ),
    },
    {
      key: 'pay',
      header: 'Payment',
      cell: (r) => (
        <span className="grid justify-items-start gap-1">
          <PayPill r={r} />
          {r.paymentMode === 'COD' && (r.codStatus === 'COLLECTED' || r.codStatus === 'REMITTED') && <span className="text-xs text-muted">{COD_LABELS[r.codStatus]}</span>}
        </span>
      ),
    },
    {
      key: 's',
      header: 'Status and next step',
      cell: (r) => (
        <span className="grid min-w-40 max-w-60 justify-items-start gap-1">
          <Pill tone={STAGE_TONE[r.stage]}>{r.stageLabel}</Pill>
          {r.problem && r.problem !== r.stageLabel && <span className="text-xs font-semibold text-error">{r.problem}</span>}
          {r.nextAction !== 'Done' && <span className="text-xs text-muted">{r.nextAction}</span>}
        </span>
      ),
    },
    {
      key: 'd',
      header: 'Deadline and courier',
      cell: (r) => (
        <span className="block min-w-36">
          <Deadline r={r} />
          {r.awb && (
            <span className="mt-1 block text-xs text-muted">
              {r.courierName} · <span className="font-mono">{r.awb}</span>
            </span>
          )}
        </span>
      ),
    },
  ];
  return (
    <div className="grid gap-6">
      {s && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat label="To confirm" value={s.toAccept} alert={s.toAccept > 0} onClick={() => setTab('to_accept')} />
          <Stat label="To pack" value={s.toPack} onClick={() => setTab('to_pack')} />
          <Stat label="To ship" value={s.toShip} hint={`${s.dueToday} due today`} onClick={() => setTab('to_ship')} />
          <Stat label="Needs attention" value={s.problems} alert={s.problems > 0} hint="Late, failed delivery, no tracking" onClick={() => setTab('problems')} />
          <Stat label="In transit" value={s.inTransit} onClick={() => setTab('in_transit')} />
          <Stat label="Delivered" value={s.delivered} onClick={() => setTab('delivered')} />
          <Stat label="COD to collect" value={rupeesWhole(s.codToCollectPaise)} hint={`${s.codToCollectCount} orders not delivered yet`} />
          <Stat label="COD with couriers" value={rupeesWhole(s.codWithCourierPaise)} hint="Delivered; reaches you after the courier pays Trustlon" />
        </div>
      )}
      <div>
        <Tabs tabs={TABS.map((t) => ({ ...t, count: data?.counts[t.key] }))} value={tab} onChange={setTab} />
        <div className="mb-4 flex flex-col gap-2 lg:flex-row">
          <ProductSearch value={search.q} by={search.by} onChange={setSearch} vendorId={vendorId || undefined} placeholder="Order no., AWB, or a product: title, SKU, TUIN…" />
          <select aria-label="Payment" value={payment} onChange={(e) => setPayment(e.target.value)} className={`${input} lg:w-56`}>
            <option value="">Payment: all</option>
            <option value="COD">Cash on delivery</option>
            <option value="PREPAID">Prepaid online</option>
          </select>
        </div>
        {error ? (
          <p className="rounded-xl bg-error-soft px-4 py-3 text-sm text-error">{error}</p>
        ) : loading && !data ? (
          <p className="py-10 text-center text-sm text-muted">Loading orders…</p>
        ) : data ? (
          <>
            <Table
              rows={data.items}
              cols={cols}
              rowKey={(r) => r.id}
              onRow={(r) => router.push(`/dashboard/self-ship/orders/${r.id}`)}
              empty={tab === 'problems' ? 'Nothing needs attention. Well done.' : 'No orders here.'}
            />
            {data.total > data.pageSize && (
              <div className="mt-4 flex items-center justify-between text-sm text-muted">
                <span>
                  Page {data.page} of {Math.ceil(data.total / data.pageSize)} · {data.total} orders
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
    </div>
  );
}

export function OrdersView() {
  return (
    <SelfShipShell title="Self-ship orders" description="Orders you pack at your own address and hand to a courier. Confirm, pack, ship and keep tracking current before each deadline.">
      <Orders />
    </SelfShipShell>
  );
}
