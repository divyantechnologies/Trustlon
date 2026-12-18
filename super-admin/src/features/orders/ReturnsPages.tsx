'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import {
  Badge,
  Btn,
  Card,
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
  useToast,
} from '@/components/ui';
import { useAuth } from '@/features/auth/auth-provider';
import { apiBlob, apiFetch, qs } from '@/lib/http';
import { count, dateTime, humanize, money } from '@/lib/format';
import { useApi, useQueryState } from '@/lib/use-api';

type ReturnStatus =
  | 'REQUESTED'
  | 'APPROVED'
  | 'PICKED_UP'
  | 'RECEIVED'
  | 'REFUNDED'
  | 'REJECTED'
  | 'CANCELLED';

interface ReturnRow {
  id: string;
  returnNumber: string;
  status: ReturnStatus;
  reason: string;
  customer: string;
  dealer: string;
  subOrderNumber: string;
  orderId: string;
  refundMethod: 'ORIGINAL_PAYMENT' | 'WALLET';
  refundAmountPaise: number;
  photos: number;
  items: number;
  requestedAt: string;
}

interface ReturnDetail {
  id: string;
  returnNumber: string;
  status: ReturnStatus;
  reason: string;
  comments: string | null;
  rejectionReason: string | null;
  customer: { id: string; fullName: string; mobile: string; email: string };
  dealer: { id: string; displayName: string };
  order: {
    id: string;
    orderNumber: string;
    subOrderNumber: string;
    paymentMethod: string;
    deliveredAt: string | null;
  };
  pickupAddress: Record<string, string | null>;
  pickupScheduledFor: string | null;
  refund: {
    method: 'ORIGINAL_PAYMENT' | 'WALLET';
    amountPaise: number;
    reference: string | null;
    at: string | null;
  };
  items: Array<{
    id: string;
    name: string;
    image: string;
    brand: string | null;
    quantity: number;
    unitPricePaise: number;
  }>;
  photos: string[];
  events: Array<{ status: ReturnStatus; title: string; note: string | null; at: string }>;
  requestedAt: string;
  actions: ReturnStatus[];
}

const TABS: Array<{ key: '' | ReturnStatus; label: string }> = [
  { key: '', label: 'All' },
  { key: 'REQUESTED', label: 'Requested' },
  { key: 'APPROVED', label: 'Approved' },
  { key: 'PICKED_UP', label: 'Picked up' },
  { key: 'RECEIVED', label: 'Received' },
  { key: 'REFUNDED', label: 'Refunded' },
  { key: 'REJECTED', label: 'Rejected' },
];

const PAYMENT_LABELS: Record<string, string> = {
  COD: 'Cash on delivery',
  UPI: 'UPI',
  CARD: 'Card',
  NETBANKING: 'Net banking',
  WALLET: 'Wallet',
};

const refundTo = (method: ReturnRow['refundMethod']) =>
  method === 'WALLET' ? 'Trustlon wallet' : 'Original payment';

/** Returns & Refunds queue (SRS 3.4.3). */
export function ReturnsList() {
  const [f, setF] = useQueryState({ status: 'REQUESTED', q: '', page: '1' });
  const { data, error, loading, reload } = useApi<{
    items: ReturnRow[];
    page: number;
    totalPages: number;
    total: number;
    counts: Partial<Record<ReturnStatus, number>>;
  }>(`/admin/returns${qs({ ...f, pageSize: 25 })}`);
  const total = data ? Object.values(data.counts).reduce((a, b) => a + (b ?? 0), 0) : undefined;
  return (
    <div>
      <PageHeader
        title="Returns & Refunds"
        description="Customer return requests with their photos. Approve, follow the pickup, and refund once the item is back."
      />
      <Tabs
        label="Return status"
        value={f.status as '' | ReturnStatus}
        onChange={(status) => setF({ status, page: '1' })}
        tabs={TABS.map((t) => ({
          key: t.key,
          label: t.label,
          count: t.key ? data?.counts[t.key] : total,
        }))}
      />
      <Toolbar>
        <SearchInput
          value={f.q}
          onChange={(q) => setF({ q, page: '1' })}
          placeholder="Return or sub-order no., customer or partner"
        />
      </Toolbar>
      {error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !data ? (
        <Loading />
      ) : (
        <div className={loading ? 'opacity-60' : ''}>
          <DataTable
            caption="Returns"
            rows={data.items}
            rowKey={(r) => r.id}
            rowHref={(r) => `/orders/returns/${r.id}`}
            empty={<EmptyState title="No returns here" />}
            columns={[
              {
                key: 'number',
                header: 'Return',
                primary: true,
                cell: (r) => (
                  <span>
                    <span className="font-mono text-xs">{r.returnNumber}</span>
                    <span className="block text-xs text-slate-500">{dateTime(r.requestedAt)}</span>
                  </span>
                ),
              },
              { key: 'customer', header: 'Customer', cell: (r) => r.customer },
              {
                key: 'dealer',
                header: 'Partner',
                cell: (r) => (
                  <span>
                    {r.dealer}
                    <span className="block font-mono text-xs text-slate-500">
                      {r.subOrderNumber}
                    </span>
                  </span>
                ),
                hideOnMobile: true,
              },
              {
                key: 'reason',
                header: 'Reason',
                cell: (r) => (
                  <span>
                    {r.reason}
                    {r.photos > 0 && (
                      <span className="block text-xs text-slate-500">
                        {count(r.photos)} photo{r.photos === 1 ? '' : 's'}
                      </span>
                    )}
                  </span>
                ),
              },
              {
                key: 'refund',
                header: 'Refund',
                align: 'end',
                cell: (r) => (
                  <span className="tabular-nums">
                    {money(r.refundAmountPaise)}
                    <span className="block text-xs text-slate-500">{refundTo(r.refundMethod)}</span>
                  </span>
                ),
              },
              { key: 'status', header: 'Status', cell: (r) => <StatusBadge value={r.status} /> },
            ]}
          />
          <Pagination
            page={data.page}
            totalPages={data.totalPages}
            total={data.total}
            onPage={(page) => setF({ page: String(page) })}
          />
        </div>
      )}
    </div>
  );
}

/** A return photo, fetched with the staff session. */
function Photo({ returnId, photoId, index }: { returnId: string; photoId: string; index: number }) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let objectUrl: string | null = null;
    apiBlob(`/admin/returns/${returnId}/photos/${photoId}`)
      .then((blob) => {
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      })
      .catch(() => setFailed(true));
    return () => {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [returnId, photoId]);
  if (failed)
    return (
      <div className="flex aspect-square items-center justify-center rounded-lg bg-slate-100 text-xs text-slate-500">
        Couldn’t load
      </div>
    );
  if (!url) return <div className="aspect-square animate-pulse rounded-lg bg-slate-100" />;
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" className="block">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={url}
        alt={`Customer photo ${index + 1}`}
        className="aspect-square w-full rounded-lg border border-slate-200 object-cover"
      />
    </a>
  );
}

const ACTION_LABELS: Partial<Record<ReturnStatus, string>> = {
  APPROVED: 'Approve return',
  PICKED_UP: 'Mark picked up',
  RECEIVED: 'Mark received',
  REFUNDED: 'Issue refund',
  REJECTED: 'Reject',
};

/** One return (SRS 3.4.3): items, photo evidence, timeline and the next step. */
export function ReturnDetailPage({ id }: { id: string }) {
  const { can } = useAuth();
  const run = useAction();
  const notify = useToast();
  const { data, error, reload, setData } = useApi<ReturnDetail>(`/admin/returns/${id}`);
  const [dialog, setDialog] = useState<ReturnStatus | null>(null);
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return <Loading />;

  const move = (to: ReturnStatus, text?: string) =>
    run(async () => {
      const result = await apiFetch<ReturnDetail | { pending: true }>(
        `/admin/returns/${id}/transition`,
        {
          method: 'POST',
          body:
            to === 'REJECTED'
              ? { to, reason: text }
              : to === 'REFUNDED'
                ? { to, refundReference: text || undefined }
                : { to, note: text || undefined },
        },
      );
      // A refund above the approval limit waits for a second person (Access › Approvals).
      if ('pending' in result) notify('Refund sent for approval: a support lead has to approve it');
      else {
        setData(result);
        notify(`Return ${humanize(to).toLowerCase()}`);
      }
    });

  const allowed = data.actions.filter((a) =>
    a === 'REFUNDED' ? can('orders:approve') : can('orders:edit'),
  );
  const address = data.pickupAddress;

  return (
    <div>
      <PageHeader
        back={{ href: '/orders/returns', label: 'Returns & Refunds' }}
        title={`Return ${data.returnNumber}`}
        meta={
          <>
            <StatusBadge value={data.status} />
            <span className="text-xs text-slate-500">Requested {dateTime(data.requestedAt)}</span>
          </>
        }
        actions={
          allowed.length > 0 && (
            <>
              {allowed.map((a) => (
                <Btn
                  key={a}
                  size="sm"
                  tone={a === 'REJECTED' ? 'danger' : a === allowed[0] ? 'primary' : undefined}
                  onClick={() => setDialog(a)}
                >
                  {ACTION_LABELS[a] ?? humanize(a)}
                </Btn>
              ))}
            </>
          )
        }
      />
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-5">
          <Card title="Items">
            <ul className="divide-y divide-slate-100">
              {data.items.map((item) => (
                <li key={item.id} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={item.image}
                    alt=""
                    className="h-14 w-14 shrink-0 rounded-lg border border-slate-200 object-cover"
                  />
                  <div className="min-w-0 flex-1 text-sm">
                    <p className="font-medium text-navy">{item.name}</p>
                    {item.brand && <p className="text-xs text-slate-500">{item.brand}</p>}
                  </div>
                  <div className="text-end text-sm tabular-nums">
                    <p>× {item.quantity}</p>
                    <p className="text-xs text-slate-500">{money(item.unitPricePaise)} each</p>
                  </div>
                </li>
              ))}
            </ul>
          </Card>
          <Card
            title="Customer’s reason and photos"
            description={
              data.photos.length
                ? `${data.photos.length} photo(s). Open one to see it full size.`
                : undefined
            }
          >
            <p className="text-sm font-medium text-navy">{data.reason}</p>
            {data.comments && <p className="mt-1 text-sm text-slate-600">“{data.comments}”</p>}
            {data.photos.length > 0 ? (
              <div className="mt-4 grid grid-cols-3 gap-2 sm:grid-cols-4">
                {data.photos.map((photoId, index) => (
                  <Photo key={photoId} returnId={data.id} photoId={photoId} index={index} />
                ))}
              </div>
            ) : (
              <p className="mt-3 text-sm text-slate-500">No photos were added.</p>
            )}
          </Card>
          <Card title="Timeline">
            <ol className="space-y-3">
              {data.events.map((e, i) => (
                <li key={i} className="flex gap-3 text-sm">
                  <span aria-hidden className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-teal" />
                  <div className="min-w-0">
                    <p className="font-medium text-navy">{e.title}</p>
                    {e.note && <p className="text-slate-600">{e.note}</p>}
                    <p className="text-xs text-slate-500">{dateTime(e.at)}</p>
                  </div>
                </li>
              ))}
            </ol>
          </Card>
        </div>
        <div className="space-y-5">
          <Card title="Refund">
            <KeyValues
              columns={1}
              items={[
                [
                  'Amount',
                  <span key="a" className="font-semibold">
                    {money(data.refund.amountPaise)}
                  </span>,
                ],
                ['To', refundTo(data.refund.method)],
                ['Reference', data.refund.reference],
                ['Refunded on', data.refund.at ? dateTime(data.refund.at) : null],
              ]}
            />
            {data.rejectionReason && (
              <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
                Rejected: {data.rejectionReason}
              </p>
            )}
          </Card>
          <Card title="Order">
            <KeyValues
              columns={1}
              items={[
                [
                  'Order',
                  <Link
                    key="o"
                    href={`/orders/${data.order.id}`}
                    className="text-teal-600 hover:underline"
                  >
                    {data.order.orderNumber}
                  </Link>,
                ],
                ['Sub-order', data.order.subOrderNumber],
                [
                  'Partner',
                  <Link
                    key="d"
                    href={`/vendors/${data.dealer.id}`}
                    className="text-teal-600 hover:underline"
                  >
                    {data.dealer.displayName}
                  </Link>,
                ],
                [
                  'Payment',
                  PAYMENT_LABELS[data.order.paymentMethod] ?? humanize(data.order.paymentMethod),
                ],
                ['Delivered', data.order.deliveredAt ? dateTime(data.order.deliveredAt) : null],
              ]}
            />
          </Card>
          <Card title="Customer and pickup">
            <KeyValues
              columns={1}
              items={[
                [
                  'Customer',
                  <Link
                    key="c"
                    href={`/customers/${data.customer.id}`}
                    className="text-teal-600 hover:underline"
                  >
                    {data.customer.fullName}
                  </Link>,
                ],
                ['Mobile', data.customer.mobile],
                [
                  'Pickup address',
                  [
                    address.line1,
                    address.line2,
                    address.landmark,
                    address.city,
                    address.state,
                    address.pincode,
                  ]
                    .filter(Boolean)
                    .join(', ') || null,
                ],
                ['Pickup on', data.pickupScheduledFor ? dateTime(data.pickupScheduledFor) : null],
              ]}
            />
            {data.status === 'REQUESTED' && (
              <p className="mt-3">
                <Badge tone="warning">Waiting for a decision</Badge>
              </p>
            )}
          </Card>
        </div>
      </div>

      <ReasonDialog
        open={dialog !== null}
        title={dialog ? (ACTION_LABELS[dialog] ?? humanize(dialog)) : ''}
        description={
          dialog === 'REFUNDED'
            ? data.refund.method === 'WALLET'
              ? `${money(data.refund.amountPaise)} is added to the customer’s Trustlon wallet at once.`
              : `Issue ${money(data.refund.amountPaise)} to the original payment method in the gateway, then add the refund ID here.`
            : dialog === 'REJECTED'
              ? 'The customer sees this reason.'
              : 'The customer is told about this step.'
        }
        confirmLabel={dialog ? (ACTION_LABELS[dialog] ?? 'Confirm') : 'Confirm'}
        tone={dialog === 'REJECTED' ? 'danger' : 'primary'}
        reasonLabel={
          dialog === 'REJECTED'
            ? 'Reason (sent to the customer)'
            : dialog === 'REFUNDED'
              ? 'Gateway refund ID (optional)'
              : 'Note (optional)'
        }
        reasonRequired={dialog === 'REJECTED'}
        onClose={() => setDialog(null)}
        onConfirm={async (text) => {
          if (!dialog) return;
          await move(dialog, text);
          setDialog(null);
        }}
      />
    </div>
  );
}
