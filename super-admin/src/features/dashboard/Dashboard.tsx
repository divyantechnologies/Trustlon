'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Card, ErrorState, Loading, PageHeader, Stat } from '@/components/ui';
import { focusRing } from '@/design-system';
import { cn } from '@/design-system/utils/cn';
import { useAuth } from '@/features/auth/auth-provider';
import { qs } from '@/lib/http';
import { count, money, moneyWhole, shiftDate, todayIst } from '@/lib/format';
import { useApi } from '@/lib/use-api';
import { SalesChart, type DayPoint } from './SalesChart';

interface TopItem {
  id: string;
  name: string;
  gmvPaise: number;
  units: number;
}

interface Summary {
  range: { from: string; to: string };
  kpis: {
    gmvTodayPaise: number;
    gmvWeekPaise: number;
    gmvMonthPaise: number;
    gmvPaise: number;
    orders: number;
    ordersToday: number;
    newCustomers: number;
    activeVendors: number;
    totalVendors: number;
    activeBrands: number;
    activePartners: number;
    commissionMonthPaise: number;
    feesMonthPaise: number;
    takeRatePercent: number;
    brandOrders: number;
    dealerOrders: number;
    averageOrderValuePaise: number;
  };
  alerts: {
    pendingKyc: number;
    productsAwaitingApproval: number;
    reportedReviews: number;
    openReports: number;
    failedPayouts: number | null;
    openEscalations: number;
    payoutHolds: number;
  };
  series: DayPoint[];
  top: { products: TopItem[]; vendors: TopItem[]; categories: TopItem[] };
  delays: {
    acceptMinutes: number;
    notAcceptedCount: number;
    lateCount: number;
    items: Array<{
      kind: 'NOT_ACCEPTED' | 'LATE_DELIVERY';
      orderId: string;
      subOrderNumber: string;
      dealer: string;
      status: string;
      since: string | null;
    }>;
  };
  demand: Array<{
    pincode: string;
    city: string | null;
    state: string | null;
    orders: number;
    gmvPaise: number;
  }>;
}

const RANGES = [
  { days: 7, label: '7 days' },
  { days: 30, label: '30 days' },
  { days: 90, label: '90 days' },
];

function TopList({ title, items, unit }: { title: string; items: TopItem[]; unit: string }) {
  const max = Math.max(1, ...items.map((i) => i.gmvPaise));
  return (
    <Card title={title}>
      {items.length === 0 ? (
        <p className="text-sm text-slate-500">No sales in this period.</p>
      ) : (
        <ol className="space-y-3">
          {items.map((item, index) => (
            <li key={item.id}>
              <div className="flex items-baseline justify-between gap-2 text-sm">
                <span className="min-w-0 truncate text-navy">
                  <span className="me-1.5 text-slate-400">{index + 1}</span>
                  {item.name}
                </span>
                <span className="shrink-0 tabular-nums text-navy">{moneyWhole(item.gmvPaise)}</span>
              </div>
              <div className="mt-1 flex items-center gap-2">
                <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full rounded-full bg-teal"
                    style={{ width: `${(item.gmvPaise / max) * 100}%` }}
                  />
                </div>
                <span className="w-16 shrink-0 text-end text-[11px] text-slate-500">
                  {count(item.units)} {unit}
                </span>
              </div>
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}

/** Minutes or hours since a time, e.g. "35 min" or "3 h 10 min". */
function since(value: string | null) {
  if (!value) return '';
  const minutes = Math.max(0, Math.round((Date.now() - Date.parse(value)) / 60_000));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  return hours < 48 ? `${hours} h ${minutes % 60} min` : `${Math.floor(hours / 24)} days`;
}

/** Live Delay Alert Feed (SRS 3.1.2): orders past the dealer SLA or the expected delivery. */
function DelayFeed({ delays, canOpen }: { delays: Summary['delays']; canOpen: boolean }) {
  return (
    <Card
      title="Live delay alerts"
      description={`Not accepted within ${delays.acceptMinutes} min: ${count(delays.notAcceptedCount)} · Past expected delivery: ${count(delays.lateCount)}`}
    >
      {delays.items.length === 0 ? (
        <p className="text-sm text-slate-500">No delayed orders right now.</p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {delays.items.map((item) => {
            const body = (
              <>
                <span className="min-w-0">
                  <span className="block truncate font-medium text-navy">
                    {item.subOrderNumber} · {item.dealer}
                  </span>
                  <span className="block text-xs text-slate-500">
                    {item.kind === 'NOT_ACCEPTED'
                      ? `Waiting for acceptance for ${since(item.since)}`
                      : `Delivery late by ${since(item.since)}`}
                  </span>
                </span>
                <span
                  className={cn(
                    'shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold',
                    item.kind === 'NOT_ACCEPTED'
                      ? 'bg-amber-50 text-amber-700'
                      : 'bg-red-50 text-red-700',
                  )}
                >
                  {item.kind === 'NOT_ACCEPTED' ? 'SLA breached' : 'Late'}
                </span>
              </>
            );
            return (
              <li key={`${item.kind}-${item.subOrderNumber}`}>
                {canOpen ? (
                  <Link
                    href={`/orders/${item.orderId}`}
                    className={cn(
                      'flex items-center justify-between gap-3 rounded py-2.5 text-sm hover:text-teal-600',
                      focusRing,
                    )}
                  >
                    {body}
                  </Link>
                ) : (
                  <div className="flex items-center justify-between gap-3 py-2.5 text-sm">
                    {body}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

/** Demand by PIN code (SRS 3.1.2 demand heatmap): where orders come from, busiest first. */
function DemandList({ rows, days }: { rows: Summary['demand']; days: number }) {
  const max = Math.max(1, ...rows.map((r) => r.orders));
  return (
    <Card title="Demand by PIN code" description={`Most orders in the last ${days} days`}>
      {rows.length === 0 ? (
        <p className="text-sm text-slate-500">No orders in this period.</p>
      ) : (
        <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {rows.map((r) => (
            <li
              key={r.pincode}
              className="rounded-lg border border-slate-100 p-3"
              style={{ backgroundColor: `rgba(31, 158, 140, ${0.06 + (r.orders / max) * 0.3})` }}
            >
              <div className="flex items-baseline justify-between gap-2">
                <span className="font-semibold tabular-nums text-navy">{r.pincode}</span>
                <span className="text-sm tabular-nums text-navy">{count(r.orders)} orders</span>
              </div>
              <p className="truncate text-xs text-slate-600">
                {[r.city, r.state].filter(Boolean).join(', ') || '—'} · {moneyWhole(r.gmvPaise)}
              </p>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-3 text-xs text-slate-500">
        Searches from PIN codes with no nearby partner will appear here once search tracking is
        added.
      </p>
    </Card>
  );
}

/** Admin home (5.1): platform health at a glance. */
export function Dashboard() {
  const { profile, can } = useAuth();
  const [days, setDays] = useState(30);
  const to = todayIst();
  const { data, error, loading, reload } = useApi<Summary>(
    `/admin/dashboard/summary${qs({ from: shiftDate(to, -(days - 1)), to })}`,
  );

  const alerts = data
    ? [
        {
          label: 'KYC waiting for review',
          value: data.alerts.pendingKyc,
          href: '/organizations/kyc',
          show: can('vendors:view'),
        },
        {
          label: 'Listings awaiting moderation',
          value: data.alerts.productsAwaitingApproval,
          href: '/catalog/products',
          show: can('products:view'),
        },
        {
          label: 'Partners with payouts on hold',
          value: data.alerts.payoutHolds,
          href: '/organizations/partners',
          show: can('vendors:view'),
        },
        {
          label: 'Open counterfeit reports',
          value: data.alerts.openReports,
          href: '/trust/reports',
          show: can('trust:view'),
        },
        {
          label: 'Reviews held or reported',
          value: data.alerts.reportedReviews,
          href: '/trust/reviews',
          show: can('trust:view'),
        },
        {
          label: 'Grievances open over 48 hours',
          value: data.alerts.openEscalations,
          href: '/orders',
          show: can('orders:view'),
        },
      ].filter((a) => a.show)
    : [];
  const pending =
    alerts.reduce((sum, a) => sum + (a.value ?? 0), 0) +
    (data ? data.delays.notAcceptedCount + data.delays.lateCount : 0);

  return (
    <div>
      <PageHeader
        title="Overview"
        description={`Good to see you, ${profile?.user.fullName.split(' ')[0] ?? ''}. Marketplace health at a glance; amounts include GST and leave out cancelled items.`}
        actions={
          <div
            role="group"
            aria-label="Period"
            className="inline-flex rounded-lg border border-slate-300 bg-white p-0.5"
          >
            {RANGES.map((r) => (
              <button
                key={r.days}
                type="button"
                aria-pressed={days === r.days}
                onClick={() => setDays(r.days)}
                className={cn(
                  'h-8 rounded-md px-3 text-xs font-semibold',
                  focusRing,
                  days === r.days ? 'bg-navy text-white' : 'text-slate-600 hover:text-navy',
                )}
              >
                {r.label}
              </button>
            ))}
          </div>
        }
      />
      {error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !data ? (
        <Loading />
      ) : (
        <div className={cn('space-y-5 transition-opacity', loading && 'opacity-60')}>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 2xl:grid-cols-7">
            <Stat
              label="GMV today"
              value={moneyWhole(data.kpis.gmvTodayPaise)}
              hint={`${count(data.kpis.ordersToday)} orders`}
            />
            <Stat
              label="GMV this week"
              value={moneyWhole(data.kpis.gmvWeekPaise)}
              hint="Last 7 days"
            />
            <Stat label="GMV this month" value={moneyWhole(data.kpis.gmvMonthPaise)} />
            <Stat
              label="Platform revenue · month"
              value={moneyWhole(data.kpis.commissionMonthPaise)}
              hint={`Take rate ${data.kpis.takeRatePercent}% on partner sales`}
              href={can('finance:view') ? '/finance/ledger' : undefined}
            />
            <Stat
              label={`Orders · ${days} days`}
              value={count(data.kpis.orders)}
              hint={`By channel: Brand ${count(data.kpis.brandOrders)} · Partner ${count(data.kpis.dealerOrders)}`}
            />
            <Stat
              label="Active brands and partners"
              value={`${count(data.kpis.activeBrands)} · ${count(data.kpis.activePartners)}`}
              hint={`of ${count(data.kpis.totalVendors)} organizations`}
              href={can('vendors:view') ? '/organizations/partners' : undefined}
            />
            <Stat
              label="Pending actions · SLA breaches"
              value={count(pending)}
              tone={pending ? 'alert' : 'default'}
            />
          </div>

          <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            <Card
              title="GMV trend by channel"
              description={`Gross merchandise value per day, ${days} days`}
            >
              <SalesChart points={data.series} />
            </Card>
            <Card title="Needs attention">
              <ul className="divide-y divide-slate-100">
                {alerts.map((a) => (
                  <li key={a.label}>
                    {a.href ? (
                      <Link
                        href={a.href}
                        className={cn(
                          'flex items-center justify-between gap-3 rounded py-2.5 text-sm hover:text-teal-600',
                          focusRing,
                        )}
                      >
                        <span className="text-navy">{a.label}</span>
                        <span
                          className={cn(
                            'min-w-8 rounded-full px-2 py-0.5 text-center text-xs font-semibold tabular-nums',
                            a.value ? 'bg-amber-50 text-amber-700' : 'bg-slate-100 text-slate-500',
                          )}
                        >
                          {count(a.value)}
                        </span>
                      </Link>
                    ) : (
                      <div className="flex items-center justify-between gap-3 py-2.5 text-sm">
                        <span className="text-navy">{a.label}</span>
                        <span className="text-xs text-slate-500">
                          {a.value === null ? 'With the Finance panel' : count(a.value)}
                        </span>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </Card>
          </div>

          <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
            <DelayFeed delays={data.delays} canOpen={can('orders:view')} />
            <DemandList rows={data.demand} days={days} />
          </div>

          <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
            <TopList title="Top products" items={data.top.products} unit="sold" />
            <TopList title="Top organizations" items={data.top.vendors} unit="orders" />
            <TopList title="Top categories" items={data.top.categories} unit="sold" />
          </div>
        </div>
      )}
    </div>
  );
}
