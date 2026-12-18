'use client';

import Link from 'next/link';
import { Card, ErrorState, Loading, PageHeader, Stat, StatusBadge } from '@/components/ui';
import { useAuth } from '@/features/auth/auth-provider';
import { count, dateTime, humanize, moneyWhole } from '@/lib/format';
import { useApi } from '@/lib/use-api';

interface OverviewData {
  tickets: {
    open: number;
    buckets: Array<{ label: string; count: number }>;
    pastResolveDate: number;
    firstResponseHours: number | null;
    disputedValuePaise: number;
    oldest: Array<{
      id: string;
      ticketNumber: string;
      subject: string;
      status: string;
      category: string;
      createdAt: string;
      customer: string;
    }>;
  };
  returns: {
    requested: number;
    inProgress: number;
    refundsWaiting: number;
    refundsWaitingPaise: number;
    refundApprovals: number;
  };
  finance: {
    payoutRunsWaiting: number;
    payoutRunsWaitingPaise: number;
    transfersToMake: number;
    transfersToMakePaise: number;
    openChargebacks: number;
    openChargebacksPaise: number;
    codOutstandingPaise: number;
    codOverdue: number;
    codOverduePaise: number;
    unmatchedBankLines: number;
    unreconciledPaise: number;
    writeOffsWaiting: number;
  };
  csat: { answered: number; average: number | null };
  orders: {
    waitingAcceptance: number;
    lateAcceptance: number;
    inProgress: number;
    outForDelivery: number;
    lateDelivery: number;
    acceptMinutes: number;
  };
}

/** Support and Finance Ops overview (panel design page 7). */
export function Overview() {
  const { profile, can } = useAuth();
  const { data, error, reload } = useApi<OverviewData>('/admin/support/overview');
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return <Loading />;
  const maxBucket = Math.max(1, ...data.tickets.buckets.map((b) => b.count));
  return (
    <div>
      <PageHeader
        title="Overview"
        description={`Good to see you, ${profile?.user.fullName.split(' ')[0] ?? ''}. What needs attention across tickets, returns and live orders.`}
      />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat
          label="Open tickets"
          value={count(data.tickets.open)}
          hint={`${count(data.tickets.buckets[2]?.count)} not answered in 48 h`}
          tone={data.tickets.buckets[2]?.count ? 'alert' : 'default'}
          href="/disputes-tickets"
        />
        <Stat
          label="First response · 30 days"
          value={
            data.tickets.firstResponseHours === null ? '—' : `${data.tickets.firstResponseHours} h`
          }
          hint="Average time to the first reply"
        />
        <Stat
          label="Refunds waiting"
          value={count(data.returns.refundsWaiting + data.returns.refundApprovals)}
          hint={`${moneyWhole(data.returns.refundsWaitingPaise)} received back`}
          tone={data.returns.refundsWaiting ? 'alert' : 'default'}
          href="/returns-refunds"
        />
        <Stat
          label="Orders past their SLA"
          value={count(data.orders.lateAcceptance + data.orders.lateDelivery)}
          hint={`${count(data.orders.lateAcceptance)} not accepted in ${data.orders.acceptMinutes} min`}
          tone={data.orders.lateAcceptance + data.orders.lateDelivery ? 'alert' : 'default'}
          href="/live-orders?sla=breached"
        />
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card title="Unanswered tickets by wait">
          <ul className="space-y-3">
            {data.tickets.buckets.map((b, i) => (
              <li key={b.label}>
                <div className="mb-1 flex justify-between text-sm">
                  <span className="text-navy">{b.label}</span>
                  <span className="font-medium">{count(b.count)}</span>
                </div>
                <div className="h-2 rounded bg-slate-100">
                  <div
                    className={
                      i === 2
                        ? 'h-2 rounded bg-red-500'
                        : i === 1
                          ? 'h-2 rounded bg-amber-500'
                          : 'h-2 rounded bg-teal'
                    }
                    style={{ width: `${(b.count / maxBucket) * 100}%` }}
                  />
                </div>
              </li>
            ))}
          </ul>
          <p className="mt-4 text-sm text-slate-600">
            {count(data.tickets.pastResolveDate)} open past the one-month resolution date · disputed
            order value {moneyWhole(data.tickets.disputedValuePaise)}
          </p>
        </Card>
        <Card title="Live orders">
          <dl className="grid grid-cols-2 gap-3 text-sm">
            {(
              [
                [
                  'Waiting for the seller',
                  data.orders.waitingAcceptance,
                  '/live-orders?status=PLACED',
                ],
                ['Being prepared or shipped', data.orders.inProgress, '/live-orders'],
                [
                  'Out for delivery',
                  data.orders.outForDelivery,
                  '/live-orders?status=OUT_FOR_DELIVERY',
                ],
                ['Late delivery', data.orders.lateDelivery, '/live-orders?sla=breached'],
              ] as const
            ).map(([label, value, href]) => (
              <div key={label}>
                <dt className="text-slate-500">{label}</dt>
                <dd>
                  <Link href={href} className="text-lg font-semibold text-navy hover:text-teal-600">
                    {count(value)}
                  </Link>
                </dd>
              </div>
            ))}
          </dl>
        </Card>
        <Card title="Returns">
          <dl className="grid grid-cols-2 gap-3 text-sm">
            <div>
              <dt className="text-slate-500">New requests</dt>
              <dd className="text-lg font-semibold text-navy">{count(data.returns.requested)}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Pickup on the way</dt>
              <dd className="text-lg font-semibold text-navy">{count(data.returns.inProgress)}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Received, refund due</dt>
              <dd className="text-lg font-semibold text-navy">
                {count(data.returns.refundsWaiting)}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Refunds waiting for a lead</dt>
              <dd className="text-lg font-semibold text-navy">
                {count(data.returns.refundApprovals)}
              </dd>
            </div>
          </dl>
        </Card>
        {can('finance:view') && (
          <Card title="Finance" className="lg:col-span-3">
            <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-3">
              <div>
                <dt className="text-slate-500">Payout runs waiting for approval</dt>
                <dd>
                  <Link
                    href="/settlements-payouts?tab=runs"
                    className="text-lg font-semibold text-navy hover:text-teal-600"
                  >
                    {count(data.finance.payoutRunsWaiting)}
                  </Link>{' '}
                  <span className="text-slate-500">
                    {moneyWhole(data.finance.payoutRunsWaitingPaise)}
                  </span>
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Approved transfers to make</dt>
                <dd>
                  <Link
                    href="/settlements-payouts?tab=runs"
                    className="text-lg font-semibold text-navy hover:text-teal-600"
                  >
                    {count(data.finance.transfersToMake)}
                  </Link>{' '}
                  <span className="text-slate-500">
                    {moneyWhole(data.finance.transfersToMakePaise)}
                  </span>
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Open chargebacks</dt>
                <dd>
                  <Link
                    href="/journals-chargebacks?tab=chargebacks"
                    className="text-lg font-semibold text-navy hover:text-teal-600"
                  >
                    {count(data.finance.openChargebacks)}
                  </Link>{' '}
                  <span className="text-slate-500">
                    {moneyWhole(data.finance.openChargebacksPaise)}
                  </span>
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Partners overdue on COD</dt>
                <dd>
                  <Link
                    href="/cod-remittance?view=overdue"
                    className="text-lg font-semibold text-navy hover:text-teal-600"
                  >
                    {count(data.finance.codOverdue)}
                  </Link>{' '}
                  <span className="text-slate-500">
                    {moneyWhole(data.finance.codOverduePaise)} of{' '}
                    {moneyWhole(data.finance.codOutstandingPaise)} owed
                  </span>
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Unreconciled with the gateway, last 30 days</dt>
                <dd>
                  <Link
                    href="/payment-reconciliation"
                    className="text-lg font-semibold text-navy hover:text-teal-600"
                  >
                    {moneyWhole(data.finance.unreconciledPaise)}
                  </Link>
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Write-offs waiting for approval</dt>
                <dd>
                  <Link
                    href="/journals-chargebacks?tab=write-offs"
                    className="text-lg font-semibold text-navy hover:text-teal-600"
                  >
                    {count(data.finance.writeOffsWaiting)}
                  </Link>
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Bank lines not matched</dt>
                <dd>
                  <Link
                    href="/payment-reconciliation"
                    className="text-lg font-semibold text-navy hover:text-teal-600"
                  >
                    {count(data.finance.unmatchedBankLines)}
                  </Link>
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Customer rating, last 30 days</dt>
                <dd>
                  <Link
                    href="/support-tools?tab=csat"
                    className="text-lg font-semibold text-navy hover:text-teal-600"
                  >
                    {data.csat.average === null ? '—' : `${data.csat.average} / 5`}
                  </Link>{' '}
                  <span className="text-slate-500">{count(data.csat.answered)} answers</span>
                </dd>
              </div>
            </dl>
          </Card>
        )}
        <Card title="Oldest open tickets" className="lg:col-span-3">
          {data.tickets.oldest.length === 0 ? (
            <p className="text-sm text-slate-600">No open tickets. Nice.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {data.tickets.oldest.map((t) => (
                <li key={t.id}>
                  <Link
                    href={`/disputes-tickets/${t.id}`}
                    className="flex flex-wrap items-center gap-3 py-2.5 hover:bg-slate-50"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium text-navy">{t.subject}</span>
                      <span className="block text-xs text-slate-500">
                        {t.ticketNumber} · {humanize(t.category)} · {t.customer} · opened{' '}
                        {dateTime(t.createdAt)}
                      </span>
                    </span>
                    <StatusBadge value={t.status} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
