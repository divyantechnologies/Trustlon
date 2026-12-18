'use client';

import Link from 'next/link';
import { useState } from 'react';
import {
  Badge,
  Btn,
  DataTable,
  EmptyState,
  ErrorState,
  Loading,
  PageHeader,
  Pagination,
  ReasonDialog,
  SearchInput,
  StatusBadge,
  Tabs,
  TextArea,
  Toolbar,
  useAction,
} from '@/components/ui';
import { Dialog } from '@/design-system';
import { useAuth } from '@/features/auth/auth-provider';
import { apiFetch, qs } from '@/lib/http';
import { count, dateTime, humanize, money } from '@/lib/format';
import { useApi, useQueryState } from '@/lib/use-api';

interface PageOf<T> {
  items: T[];
  page: number;
  totalPages: number;
  total: number;
}

interface QueueRow {
  id: string;
  subOrderNumber: string;
  orderId: string;
  orderNumber: string;
  status: string;
  totalPaise: number;
  items: number;
  placedAt: string;
  missedSla: boolean;
  minutesWaiting: number;
  reassignedTimes: number;
  seller: { id: string; name: string; official: boolean };
  customer: { name: string; mobile: string | null; city: string | null; pincode: string | null };
}

interface Candidates {
  subOrder: {
    id: string;
    subOrderNumber: string;
    status: string;
    orderNumber: string;
    totalPaise: number;
    seller: { id: string; name: string; official: boolean };
    items: Array<{ name: string; quantity: number; unitPricePaise: number }>;
  };
  candidates: Array<{
    vendorId: string;
    name: string;
    official: boolean;
    pincode: string | null;
    distanceKm: number | null;
    theirPricePaise: number;
  }>;
}

interface HistoryRow {
  id: string;
  subOrderNumber: string;
  kind: 'MANUAL' | 'TO_OFFICIAL_STORE' | 'AUTO';
  fromVendorName: string;
  toVendorName: string;
  reason: string;
  byName: string | null;
  createdAt: string;
}

const KIND_LABEL: Record<HistoryRow['kind'], string> = {
  MANUAL: 'To another dealer',
  TO_OFFICIAL_STORE: 'To the official store',
  AUTO: 'Automatic (missed SLA)',
};

/** Order reassignment (SRS 3.4.2–3.4.3; panel design page 7; SRS support-panel/order-reassignment). */
export function OrderReassignment() {
  const [filters, setFilters] = useQueryState({ tab: 'missed', q: '', page: '1' });
  const [open, setOpen] = useState<QueueRow | null>(null);
  const isHistory = filters.tab === 'history';
  const queue = useApi<PageOf<QueueRow> & { missed: number; acceptMinutes: number }>(
    isHistory
      ? null
      : `/admin/support/reassignment${qs({ view: filters.tab, q: filters.q, page: filters.page, pageSize: 25 })}`,
  );
  const history = useApi<PageOf<HistoryRow>>(
    isHistory
      ? `/admin/support/reassignment/history${qs({ q: filters.q, page: filters.page, pageSize: 25 })}`
      : null,
  );
  return (
    <div>
      <PageHeader
        title="Order reassignment"
        description={`Move an order a dealer can’t fulfil to another nearby dealer or to the official brand store, or cancel and refund it. Orders can move until they are packed. Dealers have ${queue.data?.acceptMinutes ?? 15} minutes to accept.`}
      />
      <Tabs
        label="Reassignment"
        value={filters.tab}
        onChange={(tab) => setFilters({ tab, page: '1' })}
        tabs={[
          { key: 'missed', label: 'Missed acceptance', count: queue.data?.missed },
          { key: 'all', label: 'All that can move' },
          { key: 'history', label: 'Reassignment log' },
        ]}
      />
      <Toolbar>
        <SearchInput
          label="Search"
          placeholder={isHistory ? 'Order or seller' : 'Order or seller'}
          value={filters.q}
          onChange={(q) => setFilters({ q, page: '1' })}
        />
      </Toolbar>
      {isHistory ? (
        history.error ? (
          <ErrorState error={history.error} onRetry={history.reload} />
        ) : !history.data ? (
          <Loading />
        ) : (
          <>
            <DataTable
              caption="Reassignment log"
              rows={history.data.items}
              rowKey={(h) => h.id}
              empty={<EmptyState title="No orders have been reassigned" />}
              columns={[
                { key: 'o', header: 'Order', primary: true, cell: (h) => h.subOrderNumber },
                { key: 'k', header: 'Type', cell: (h) => KIND_LABEL[h.kind] },
                { key: 'f', header: 'From', cell: (h) => h.fromVendorName },
                { key: 't', header: 'To', cell: (h) => h.toVendorName },
                { key: 'r', header: 'Reason', cell: (h) => h.reason, hideOnMobile: true },
                {
                  key: 'b',
                  header: 'By',
                  cell: (h) => `${h.byName ?? 'System'} · ${dateTime(h.createdAt)}`,
                },
              ]}
            />
            <Pagination
              page={history.data.page}
              totalPages={history.data.totalPages}
              total={history.data.total}
              onPage={(page) => setFilters({ page: String(page) })}
            />
          </>
        )
      ) : queue.error ? (
        <ErrorState error={queue.error} onRetry={queue.reload} />
      ) : !queue.data ? (
        <Loading />
      ) : (
        <>
          <DataTable
            caption="Orders that can be reassigned"
            rows={queue.data.items}
            rowKey={(r) => r.id}
            empty={
              <EmptyState
                title={
                  filters.tab === 'missed'
                    ? 'No orders have missed acceptance'
                    : 'No orders to move'
                }
              />
            }
            columns={[
              {
                key: 'o',
                header: 'Order',
                primary: true,
                cell: (r) => (
                  <span>
                    <Link
                      href={`/orders/${r.orderId}`}
                      className="font-medium text-navy hover:underline"
                    >
                      {r.subOrderNumber}
                    </Link>
                    <span className="block text-xs text-slate-500">
                      {count(r.items)} {r.items === 1 ? 'item' : 'items'} · {money(r.totalPaise)}
                    </span>
                  </span>
                ),
              },
              {
                key: 's',
                header: 'Seller now',
                cell: (r) => (
                  <span>
                    {r.seller.name}
                    {r.seller.official && (
                      <Badge tone="navy" className="ms-1.5">
                        Official
                      </Badge>
                    )}
                    {r.reassignedTimes > 0 && (
                      <span className="block text-xs text-amber-700">
                        Moved {r.reassignedTimes}× already
                      </span>
                    )}
                  </span>
                ),
              },
              {
                key: 'c',
                header: 'Customer',
                hideOnMobile: true,
                cell: (r) => (
                  <span>
                    {r.customer.name}
                    <span className="block text-xs text-slate-500">
                      {[r.customer.mobile, r.customer.city, r.customer.pincode]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </span>
                ),
              },
              {
                key: 'w',
                header: 'Waiting',
                cell: (r) =>
                  r.missedSla ? (
                    <Badge tone="danger">{r.minutesWaiting} min, not accepted</Badge>
                  ) : (
                    <StatusBadge value={r.status} />
                  ),
              },
              {
                key: 'x',
                header: '',
                cell: (r) => (
                  <Btn size="sm" tone="primary" onClick={() => setOpen(r)}>
                    Reassign
                  </Btn>
                ),
              },
            ]}
          />
          <Pagination
            page={queue.data.page}
            totalPages={queue.data.totalPages}
            total={queue.data.total}
            onPage={(page) => setFilters({ page: String(page) })}
          />
        </>
      )}
      {open && (
        <ReassignDialog
          row={open}
          onClose={() => setOpen(null)}
          onDone={() => {
            setOpen(null);
            void queue.reload();
          }}
        />
      )}
    </div>
  );
}

function ReassignDialog({
  row,
  onClose,
  onDone,
}: {
  row: QueueRow;
  onClose: () => void;
  onDone: () => void;
}) {
  const { can } = useAuth();
  const run = useAction();
  const { data, error } = useApi<Candidates>(`/admin/support/reassignment/${row.id}/candidates`);
  const [choice, setChoice] = useState<string | null>(null);
  const [reason, setReason] = useState(row.missedSla ? 'Dealer did not accept in time' : '');
  const [cancelling, setCancelling] = useState(false);
  const editable = can('orders:edit');
  return (
    <Dialog open title={`Reassign ${row.subOrderNumber}`} onClose={onClose}>
      {error ? (
        <ErrorState error={error} />
      ) : !data ? (
        <Loading />
      ) : (
        <div className="space-y-4">
          <div className="rounded-lg bg-slate-50 p-3 text-sm">
            <p className="font-medium text-navy">Now with {data.subOrder.seller.name}</p>
            <ul className="mt-1 text-slate-600">
              {data.subOrder.items.map((i) => (
                <li key={i.name}>
                  {i.quantity} × {i.name} · {money(i.unitPricePaise)}
                </li>
              ))}
            </ul>
          </div>
          {data.candidates.length === 0 ? (
            <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
              No other seller has every item live and in stock. You can cancel and refund the order
              instead.
            </p>
          ) : (
            <fieldset>
              <legend className="mb-2 text-sm font-medium text-navy">Move to</legend>
              <div className="max-h-64 space-y-2 overflow-y-auto">
                {data.candidates.map((c) => (
                  <label
                    key={c.vendorId}
                    className={`flex cursor-pointer items-center gap-3 rounded-lg border p-3 text-sm ${
                      choice === c.vendorId
                        ? 'border-teal bg-teal-50'
                        : 'border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <input
                      type="radio"
                      name="seller"
                      className="accent-teal"
                      checked={choice === c.vendorId}
                      onChange={() => setChoice(c.vendorId)}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="font-medium text-navy">{c.name}</span>
                      {c.official && (
                        <Badge tone="navy" className="ms-1.5">
                          Official store
                        </Badge>
                      )}
                      <span className="block text-xs text-slate-500">
                        {c.distanceKm !== null ? `${c.distanceKm} km away` : 'Distance not known'}
                        {c.pincode ? ` · PIN ${c.pincode}` : ''} · their price{' '}
                        {money(c.theirPricePaise)}
                      </span>
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          <TextArea
            label="Reason (saved in the log)"
            value={reason}
            onChange={setReason}
            maxLength={300}
            rows={2}
          />
          <p className="text-xs text-slate-500">
            The customer keeps the price they paid, and the new seller gets a fresh acceptance
            window.
          </p>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Btn onClick={onClose}>Close</Btn>
            {editable && (
              <Btn tone="danger" onClick={() => setCancelling(true)}>
                Cancel and refund
              </Btn>
            )}
            {editable && data.candidates.length > 0 && (
              <Btn
                tone="primary"
                disabled={!choice || reason.trim().length < 3}
                onClick={async () => {
                  const result = await run(
                    () =>
                      apiFetch<{ to: string }>(`/admin/support/reassignment/${row.id}`, {
                        method: 'POST',
                        body: { vendorId: choice, reason: reason.trim() },
                      }),
                    'Order moved',
                  );
                  if (result) onDone();
                }}
              >
                Move order
              </Btn>
            )}
          </div>
          <ReasonDialog
            open={cancelling}
            title={`Cancel ${row.subOrderNumber}`}
            description="The customer is refunded to their original payment method."
            confirmLabel="Cancel and refund"
            tone="danger"
            onClose={() => setCancelling(false)}
            onConfirm={async (text) => {
              const ok = await run(
                () =>
                  apiFetch(`/admin/orders/${row.orderId}/cancel`, {
                    method: 'POST',
                    body: { reason: text, subOrderIds: [row.id] },
                  }),
                `${humanize('CANCELLED')} and refund started`,
              );
              if (ok !== undefined) {
                setCancelling(false);
                onDone();
              }
            }}
          />
        </div>
      )}
    </Dialog>
  );
}
