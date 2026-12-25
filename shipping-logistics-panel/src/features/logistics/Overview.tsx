'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { RequirePermission } from '@/components/AppShell';
import { Card, EmptyState, ErrorState, LinkBtn, Loading, PageHeader, Stat } from '@/components/ui';
import { useAuth } from '@/features/auth/auth-provider';
import { count, money } from '@/lib/format';
import { qs } from '@/lib/http';
import { useApi } from '@/lib/use-api';
import type { Overview as OverviewData } from './api';
import { useWarehouse, WarehousePicker } from './warehouse';
import { SelfShipOverview } from './SelfShipPages';

const percent = (value: number | null) => (value === null ? '—' : `${value}%`);

/** Overview (SRS Module 5): what needs doing today across inbound, inventory and outbound. */
export function Overview() {
  const { profile, can } = useAuth();
  const { warehouses, loading: loadingWarehouses, warehouseId, current } = useWarehouse();
  const { data, error, loading, reload } = useApi<OverviewData>(
    `/admin/logistics/overview${qs({ warehouseId })}`,
  );
  const first = profile?.user.fullName.split(' ')[0];

  if (!loadingWarehouses && warehouses.length === 0)
    return (
      <>
        <PageHeader title={first ? `Welcome, ${first}` : 'Overview'} />
        <EmptyState
          title="No warehouse yet"
          body="Add your first warehouse and its bins to start receiving, storing and dispatching stock."
          action={
            <LinkBtn href="/setup" tone="primary">
              Set up a warehouse
            </LinkBtn>
          }
        />
      </>
    );

  return (
    <>
      <PageHeader
        title={first ? `Welcome, ${first}` : 'Overview'}
        description={
          current
            ? `${current.name}${current.brand ? ` · ${current.brand.name}` : ''}`
            : 'All warehouses'
        }
        actions={<WarehousePicker />}
      />
      {error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : loading && !data ? (
        <Loading />
      ) : data ? (
        <div className="space-y-6">
          <Card title="Outbound" description="Orders and purchase orders leaving the warehouse">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Stat
                label="Orders to pick"
                value={count(data.ordersToPick)}
                hint={`${count(data.sourcesWaiting)} waiting for a pick list`}
                tone={data.sourcesWaiting ? 'alert' : 'default'}
                href="/outbound"
              />
              <Stat
                label="Pick lists open"
                value={count(data.pickListsOpen)}
                href="/outbound?status=OPEN"
              />
              <Stat
                label="Packed, not dispatched"
                value={count(data.packedWaitingDispatch)}
                tone={data.packedWaitingDispatch ? 'alert' : 'default'}
                href="/outbound?status=PACKED"
              />
              <Stat
                label="Dispatched today"
                value={count(data.dispatchedToday)}
                hint={`Dispatch on time: ${percent(data.dispatchSlaPercent)} (24 h, last 30 days)`}
              />
            </div>
          </Card>
          <Card title="Fulfilled by Trustlon" description="Orders from Amazon, Flipkart, brand websites and stores, shipped from our warehouses">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Stat label="Channel orders to pick" value={count(data.mcfProcessing)} href="/fulfilment?status=PROCESSING" />
              <Stat
                label="Need action"
                value={count(data.mcfNeedsAction)}
                hint="Short of stock or on hold"
                tone={data.mcfNeedsAction ? 'alert' : 'default'}
                href="/fulfilment?status=UNFULFILLABLE"
              />
              <Stat label="Shipped in 30 days" value={count(data.mcfShipped30)} href="/fulfilment?status=SHIPPED" />
              <Stat
                label="Badges live"
                value={count(data.badgesActive)}
                hint={data.badgesExpired ? `${count(data.badgesExpired)} expired` : 'None expired'}
                tone={data.badgesExpired ? 'alert' : 'default'}
                href="/badges"
              />
            </div>
          </Card>
          {can('shipments:view') && <SelfShipOverview />}
          {can('shipments:view') && (
            <Card title="Shipping" description="Courier and rider shipments, last 30 days for rates">
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <Stat
                  label="Waiting for pickup"
                  value={count(data.awaitingPickup)}
                  hint="Booked with a courier or waiting for a rider"
                  href="/shipments?queue=active"
                />
                <Stat
                  label="In transit"
                  value={count(data.shipmentsInTransit)}
                  href="/shipments?queue=in_transit"
                />
                <Stat
                  label="Failed deliveries"
                  value={count(data.failedDeliveries)}
                  hint="Try again or return to origin"
                  tone={data.failedDeliveries ? 'alert' : 'default'}
                  href="/shipments?queue=failed"
                />
                <Stat
                  label="Return to origin"
                  value={percent(data.rtoRatePercent)}
                  hint={`${count(data.rtoOpen)} on the way back`}
                  tone={data.rtoOpen ? 'alert' : 'default'}
                  href="/shipments?queue=rto"
                />
                <Stat
                  label="Riders online"
                  value={`${count(data.ridersOnline)} / ${count(data.ridersActive)}`}
                  href="/dispatch"
                />
                <Stat
                  label="COD with couriers and riders"
                  value={money(data.codWithCarrierPaise)}
                  hint={`${count(data.codWithCarrierCount)} delivered, cash not with us yet`}
                  tone={data.codWithCarrierCount ? 'alert' : 'default'}
                  href="/cod"
                />
                <Stat
                  label="E-way bills to close"
                  value={count(data.ewayToClose)}
                  tone={data.ewayToClose ? 'alert' : 'default'}
                  href="/shipments?queue=eway"
                />
                <Stat
                  label="Returns to pick up"
                  value={count(data.returnsToPickUp)}
                  href="/returns?stage=pickup"
                />
                <Stat
                  label="Returns to inspect"
                  value={count(data.returnsToInspect)}
                  tone={data.returnsToInspect ? 'alert' : 'default'}
                  href="/returns?stage=inspect"
                />
              </div>
            </Card>
          )}
          <Card title="Inbound" description="Goods arriving from factories and suppliers">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Stat
                label="Expected today"
                value={count(data.expectedToday)}
                href="/inbound?status=EXPECTED"
              />
              <Stat
                label="Receiving backlog"
                value={count(data.receivingBacklog)}
                hint="Late, being received or waiting for putaway"
                tone={data.receivingBacklog ? 'alert' : 'default'}
                href="/inbound"
              />
            </div>
          </Card>
          <Card title="Inventory" description="Stock, holds, expiry and count accuracy">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Stat label="Units in stock" value={count(data.unitsInStock)} href="/inventory" />
              <Stat
                label="Lots on hold"
                value={count(data.lotsOnHold)}
                hint="Quality, quarantine or recall"
                tone={data.lotsOnHold ? 'alert' : 'default'}
                href="/inventory?tab=lots&status=QUARANTINE"
              />
              <Stat
                label="Expiring in 30 days"
                value={count(data.lotsExpiringIn30Days)}
                tone={data.lotsExpiringIn30Days ? 'alert' : 'default'}
                href="/inventory?tab=lots&expiring=30"
              />
              <Stat
                label="Adjustments to approve"
                value={count(data.adjustmentsWaiting)}
                hint={`Count variance ${percent(data.cycleCountVariancePercent)} · ${count(data.cycleCounts30Days)} counts in 30 days`}
                tone={data.adjustmentsWaiting ? 'alert' : 'default'}
                href="/inventory?tab=adjustments"
              />
            </div>
          </Card>
        </div>
      ) : null}
    </>
  );
}

/** Home: riders go straight to their trips; everyone else sees the Overview. */
export function Home() {
  const { can } = useAuth();
  const router = useRouter();
  const rider = !can('logistics:view') && can('trips:view');
  useEffect(() => {
    if (rider) router.replace('/rider');
  }, [rider, router]);
  if (rider) return <Loading label="Opening your trips…" />;
  return (
    <RequirePermission permission="logistics:view">
      <Overview />
    </RequirePermission>
  );
}
