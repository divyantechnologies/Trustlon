'use client';

import { useEffect, useState } from 'react';
import {
  Badge,
  DataTable,
  EmptyState,
  ErrorState,
  FilterSelect,
  Loading,
  PageHeader,
  Pagination,
  SearchInput,
  StatusBadge,
  Tabs,
  Toolbar,
} from '@/components/ui';
import { qs } from '@/lib/http';
import { count, dateTime, humanize, money } from '@/lib/format';
import { useApi, useQueryState } from '@/lib/use-api';

interface LiveOrder {
  id: string;
  subOrderNumber: string;
  orderId: string;
  orderNumber: string;
  status: string;
  totalPaise: number;
  items: number;
  paymentMethod: string;
  placedAt: string;
  courier: { name: string; awb: string | null } | null;
  deadlineFor: 'ACCEPTANCE' | 'DELIVERY';
  deadline: string | null;
  breached: boolean;
  customer: { name: string; mobile: string | null; city: string | null; pincode: string | null };
  seller: {
    id: string;
    name: string;
    trustlonId: string | null;
    official: boolean;
    mobile: string | null;
  };
}

interface LivePage {
  items: LiveOrder[];
  page: number;
  totalPages: number;
  total: number;
  counts: Record<string, number>;
  acceptMinutes: number;
}

const TABS = [
  { key: 'ALL', label: 'All live' },
  { key: 'PLACED', label: 'Waiting acceptance' },
  { key: 'CONFIRMED', label: 'Accepted' },
  { key: 'PACKED', label: 'Packed' },
  { key: 'SHIPPED', label: 'Shipped' },
  { key: 'OUT_FOR_DELIVERY', label: 'Out for delivery' },
] as const;

/** Time left (or overdue) to a deadline, ticking every 30 seconds. */
function Countdown({ order, now }: { order: LiveOrder; now: number }) {
  if (!order.deadline) return <span className="text-slate-400">No date</span>;
  const ms = new Date(order.deadline).getTime() - now;
  const minutes = Math.round(Math.abs(ms) / 60_000);
  const text = minutes >= 120 ? `${Math.round(minutes / 60)} h` : `${minutes} min`;
  const what = order.deadlineFor === 'ACCEPTANCE' ? 'accept' : 'deliver';
  if (ms < 0) return <Badge tone="danger">{`${text} late to ${what}`}</Badge>;
  return (
    <Badge tone={ms < 10 * 60_000 ? 'warning' : 'neutral'}>
      {`${what === 'accept' ? 'Accept' : 'Deliver'} in ${text}`}
    </Badge>
  );
}

/** Live orders (panel design page 7; SRS support-panel/live-orders). */
export function LiveOrders() {
  const [filters, setFilters] = useQueryState({ q: '', status: '', sla: '', page: '1' });
  const { data, error, reload } = useApi<LivePage>(
    `/admin/support/live-orders${qs({ ...filters, pageSize: 25 })}`,
  );
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const tick = window.setInterval(() => setNow(Date.now()), 30_000);
    const refresh = window.setInterval(() => void reload(), 60_000);
    return () => {
      window.clearInterval(tick);
      window.clearInterval(refresh);
    };
  }, [reload]);

  const tab = filters.status || 'ALL';
  return (
    <div>
      <PageHeader
        title="Live orders"
        description={`Every order still moving, oldest first, with the deadline it has to meet. Sellers have ${data?.acceptMinutes ?? 15} minutes to accept. Phone numbers are masked; call through the masked line.`}
      />
      <Tabs
        label="Order status"
        value={tab}
        onChange={(key) => setFilters({ status: key === 'ALL' ? '' : key, page: '1' })}
        tabs={TABS.map((t) => ({
          key: t.key,
          label: t.label,
          count:
            t.key === 'ALL'
              ? data
                ? Object.values(data.counts).reduce((a, b) => a + b, 0)
                : undefined
              : data?.counts[t.key],
        }))}
      />
      <Toolbar>
        <SearchInput
          label="Search live orders"
          placeholder="Order, AWB, seller, Trustlon ID or customer"
          value={filters.q}
          onChange={(q) => setFilters({ q, page: '1' })}
        />
        <FilterSelect
          label="SLA"
          value={filters.sla}
          onChange={(sla) => setFilters({ sla, page: '1' })}
          options={[
            { value: 'breached', label: 'Past the deadline' },
            { value: 'due_soon', label: 'Due soon' },
          ]}
        />
      </Toolbar>
      {error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !data ? (
        <Loading />
      ) : (
        <>
          <DataTable
            caption="Live orders"
            rows={data.items}
            rowKey={(o) => o.id}
            rowHref={(o) => `/orders/${o.orderId}`}
            empty={<EmptyState title="No live orders here" />}
            columns={[
              {
                key: 'order',
                header: 'Order',
                primary: true,
                cell: (o) => (
                  <span>
                    <span className="font-medium text-navy">{o.subOrderNumber}</span>
                    <span className="block text-xs text-slate-500">
                      {dateTime(o.placedAt)} · {count(o.items)} {o.items === 1 ? 'item' : 'items'} ·{' '}
                      {humanize(o.paymentMethod)}
                    </span>
                  </span>
                ),
              },
              {
                key: 'seller',
                header: 'Seller',
                cell: (o) => (
                  <span>
                    {o.seller.name}
                    {o.seller.official && (
                      <Badge tone="navy" className="ms-1.5">
                        Official
                      </Badge>
                    )}
                    <span className="block text-xs text-slate-500">
                      {o.seller.trustlonId && (
                        <span className="font-mono">{o.seller.trustlonId}</span>
                      )}
                      {o.seller.mobile ? ` · ${o.seller.mobile}` : ''}
                    </span>
                  </span>
                ),
              },
              {
                key: 'customer',
                header: 'Customer',
                hideOnMobile: true,
                cell: (o) => (
                  <span>
                    {o.customer.name}
                    <span className="block text-xs text-slate-500">
                      {[o.customer.mobile, o.customer.city, o.customer.pincode]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </span>
                ),
              },
              {
                key: 'courier',
                header: 'Courier',
                hideOnMobile: true,
                cell: (o) =>
                  o.courier ? (
                    <span>
                      {o.courier.name}
                      {o.courier.awb && (
                        <span className="block font-mono text-xs text-slate-500">
                          {o.courier.awb}
                        </span>
                      )}
                    </span>
                  ) : (
                    '—'
                  ),
              },
              { key: 'total', header: 'Value', cell: (o) => money(o.totalPaise), align: 'end' },
              { key: 'status', header: 'Status', cell: (o) => <StatusBadge value={o.status} /> },
              { key: 'sla', header: 'SLA', cell: (o) => <Countdown order={o} now={now} /> },
            ]}
          />
          <Pagination
            page={data.page}
            totalPages={data.totalPages}
            total={data.total}
            onPage={(page) => setFilters({ page: String(page) })}
          />
        </>
      )}
    </div>
  );
}
