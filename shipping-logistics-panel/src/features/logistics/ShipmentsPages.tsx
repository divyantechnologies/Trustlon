'use client';

import { useEffect, useState } from 'react';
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
  ReasonDialog,
  SearchInput,
  StatusBadge,
  Tabs,
  Toolbar,
  useAction,
} from '@/components/ui';
import { TextField } from '@/design-system';
import { cn } from '@/design-system/utils/cn';
import { useAuth } from '@/features/auth/auth-provider';
import { count, date, dateTime, money, todayIst } from '@/lib/format';
import { apiBlob, qs } from '@/lib/http';
import { useApi, useQueryState } from '@/lib/use-api';
import {
  type Courier,
  type Page,
  SHIPMENT_LABELS,
  type ShipmentDetail,
  type ShipmentRow,
  type ShipmentStatus,
  shippingApi,
} from './api';
import { SelectField, useWarehouse, WarehousePicker } from './warehouse';

type Queue = 'active' | 'in_transit' | 'failed' | 'rto' | 'eway' | 'delivered' | 'all';

const QUEUES: Array<{ key: Queue; label: string }> = [
  { key: 'active', label: 'Open' },
  { key: 'in_transit', label: 'In transit' },
  { key: 'failed', label: 'Failed delivery' },
  { key: 'rto', label: 'Return to origin' },
  { key: 'eway', label: 'E-way bill closure' },
  { key: 'delivered', label: 'Delivered' },
  { key: 'all', label: 'All' },
];

export const ShipmentBadge = ({ status }: { status: ShipmentStatus }) => (
  <StatusBadge value={status} label={SHIPMENT_LABELS[status]} />
);

/** Shipments: every courier and rider consignment, with the failed, RTO and e-way bill queues. */
export function ShipmentsList() {
  const { warehouseId } = useWarehouse();
  const [query, setQuery] = useQueryState({
    queue: 'active',
    mode: '',
    direction: '',
    courierId: '',
    paymentMode: '',
    q: '',
    page: '1',
  });
  const { data: couriers } = useApi<Courier[]>('/admin/logistics/couriers');
  const { data, error, loading, reload } = useApi<Page<ShipmentRow> & { totals: Record<string, number> }>(
    `/admin/logistics/shipments${qs({ warehouseId, ...query })}`,
  );

  const columns: Array<Column<ShipmentRow>> = [
    {
      key: 'no',
      header: 'Shipment',
      primary: true,
      cell: (s) => (
        <span>
          {s.awb && s.awb !== s.shipmentNumber ? s.awb : s.shipmentNumber}
          <span className="block text-xs font-normal text-slate-500">
            {s.direction === 'REVERSE' ? 'Return pickup' : s.sourceType === 'PO' ? 'Purchase order' : s.sourceType === 'MCF' ? 'Channel order' : 'Order'}{' '}
            {s.sourceNumber}
          </span>
        </span>
      ),
    },
    {
      key: 'to',
      header: 'To',
      cell: (s) => (
        <span>
          {s.toCity ?? s.shipTo ?? '—'}
          {s.toPincode && <span className="block text-xs text-slate-500">{s.toPincode}</span>}
        </span>
      ),
    },
    {
      key: 'pay',
      header: 'Payment',
      cell: (s) =>
        s.paymentMode === 'COD' ? (
          <span>
            <Badge tone="warning">COD {money(s.codPaise)}</Badge>
            <span className="mt-1 block text-xs text-slate-500">{COD_LABEL[s.codStatus]}</span>
          </span>
        ) : (
          <Badge tone="success">Prepaid</Badge>
        ),
    },
    {
      key: 'by',
      header: 'Carrier',
      hideOnMobile: true,
      cell: (s) => (s.mode === 'HYPERLOCAL' ? `Riders${s.riderName ? ` · ${s.riderName}` : ''}` : (s.courier?.name ?? '—')),
    },
    {
      key: 'when',
      header: 'Last update',
      cell: (s) => (
        <span className={cn(s.stale && 'font-medium text-amber-700')}>
          {s.lastEventAt ? dateTime(s.lastEventAt) : '—'}
          {s.stale && <span className="block text-xs">No scan for 2 days</span>}
          {s.late && !s.stale && <span className="block text-xs text-amber-700">Past expected date</span>}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      cell: (s) => (
        <span>
          <ShipmentBadge status={s.status} />
          {s.status === 'FAILED_ATTEMPT' && s.failureReason && (
            <span className="mt-1 block text-xs text-slate-500">{s.failureReason}</span>
          )}
        </span>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title="Shipments"
        description="Courier and rider shipments with live tracking, failed deliveries, returns to origin and e-way bill closure."
        actions={<WarehousePicker />}
      />
      <Tabs
        label="Shipment queue"
        value={query.queue as Queue}
        onChange={(queue) => setQuery({ queue, page: '1' })}
        tabs={QUEUES.map((q) => ({ ...q, count: data?.totals[q.key] }))}
      />
      <Toolbar>
        <SearchInput
          value={query.q}
          onChange={(q) => setQuery({ q, page: '1' })}
          placeholder="AWB, shipment, order number or PIN code"
        />
        <FilterSelect
          label="Carrier"
          value={query.courierId}
          onChange={(courierId) => setQuery({ courierId, page: '1' })}
          options={(couriers ?? []).map((c) => ({ value: c.id, label: c.name }))}
        />
        <FilterSelect
          label="Payment"
          value={query.paymentMode as 'PREPAID' | 'COD' | ''}
          onChange={(paymentMode) => setQuery({ paymentMode, page: '1' })}
          options={[
            { value: 'PREPAID', label: 'Prepaid (online)' },
            { value: 'COD', label: 'Cash on delivery' },
          ]}
        />
        <FilterSelect
          label="Direction"
          value={query.direction as 'FORWARD' | 'REVERSE' | ''}
          onChange={(direction) => setQuery({ direction, page: '1' })}
          options={[
            { value: 'FORWARD', label: 'To customers' },
            { value: 'REVERSE', label: 'Return pickups' },
          ]}
        />
      </Toolbar>
      {error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : loading && !data ? (
        <Loading />
      ) : data ? (
        <>
          <DataTable
            caption="Shipments"
            columns={columns}
            rows={data.items}
            rowKey={(s) => s.id}
            rowHref={(s) => `/shipments/${s.id}`}
            empty={<EmptyState title="Nothing here" body="Shipments appear once a packed pick list is booked." />}
          />
          <Pagination
            page={data.page}
            totalPages={data.totalPages}
            total={data.total}
            onPage={(page) => setQuery({ page: String(page) })}
          />
        </>
      ) : null}
    </>
  );
}

const COD_LABEL = { NONE: '', PENDING: 'To collect', COLLECTED: 'With carrier', REMITTED: 'Remitted' } as const;

const SOURCE_LABEL = { WEBHOOK: 'Courier', STAFF: 'Staff', RIDER: 'Rider', SYSTEM: 'System' } as const;

type Dialog = 'event' | 'reattempt' | 'rto' | 'cancel' | null;

export function ShipmentDetailPage({ id }: { id: string }) {
  const { can } = useAuth();
  const run = useAction();
  const { data, error, loading, reload, setData } = useApi<ShipmentDetail>(`/admin/logistics/shipments/${id}`);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [status, setStatus] = useState<ShipmentStatus | ''>('');
  const [location, setLocation] = useState('');
  const [retryOn, setRetryOn] = useState(todayIst());
  const [pod, setPod] = useState<string | null>(null);

  useEffect(() => {
    if (!data?.hasPod) return;
    let url: string | null = null;
    apiBlob(`/admin/logistics/shipments/${id}/pod`)
      .then((blob) => {
        url = URL.createObjectURL(blob);
        setPod(url);
      })
      .catch(() => setPod(null));
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [data?.hasPod, id]);

  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (loading && !data) return <Loading />;
  if (!data) return null;

  const editable = can('shipments:edit');
  const manual = data.allowed.filter((s) =>
    (['PICKED_UP', 'IN_TRANSIT', 'OUT_FOR_DELIVERY', 'DELIVERED', 'FAILED_ATTEMPT', 'RTO_DELIVERED', 'LOST'] as ShipmentStatus[]).includes(s),
  );
  const cancellable = (['BOOKED', 'MANIFESTED', 'READY_FOR_RIDER', 'ASSIGNED'] as ShipmentStatus[]).includes(data.status);
  const sourceHref =
    data.direction === 'REVERSE' && data.returnId
      ? `/returns/${data.returnId}`
      : data.pickList
        ? `/outbound/${data.pickList.id}`
        : null;

  return (
    <>
      <PageHeader
        back={{ href: '/shipments', label: 'Shipments' }}
        title={data.awb && data.awb !== data.shipmentNumber ? `AWB ${data.awb}` : data.shipmentNumber}
        description={`${data.direction === 'REVERSE' ? 'Return pickup' : data.sourceType === 'PO' ? 'Purchase order' : data.sourceType === 'MCF' ? 'Channel order' : 'Order'} ${data.sourceNumber}${data.shipTo ? ` → ${data.shipTo}` : ''}`}
        meta={
          <>
            <ShipmentBadge status={data.status} />
            {data.codPaise > 0 && <Badge tone="warning">Collect {money(data.codPaise)}</Badge>}
            {data.ewayBill && <Badge>E-way bill {data.ewayBill}</Badge>}
          </>
        }
        actions={
          <>
            {data.trackingUrl && (
              <LinkBtn href={data.trackingUrl} external>
                Courier tracking
              </LinkBtn>
            )}
            {sourceHref && <LinkBtn href={sourceHref}>{data.direction === 'REVERSE' ? 'Return' : 'Pick list'}</LinkBtn>}
            {editable && manual.length > 0 && (
              <Btn tone="primary" onClick={() => setDialog('event')}>
                Add update
              </Btn>
            )}
          </>
        }
      />
      <div className="space-y-6">
        {editable && (data.status === 'FAILED_ATTEMPT' || cancellable || (data.status === 'DELIVERED' && data.ewayBill && !data.ewayClosedAt) || data.allowed.includes('RTO_INITIATED')) && (
          <Card title="Actions">
            <div className="flex flex-wrap gap-2">
              {data.status === 'FAILED_ATTEMPT' && (
                <Btn tone="primary" onClick={() => setDialog('reattempt')}>
                  Try delivery again
                </Btn>
              )}
              {data.allowed.includes('RTO_INITIATED') && (
                <Btn onClick={() => setDialog('rto')}>Return to origin</Btn>
              )}
              {data.status === 'DELIVERED' && data.ewayBill && !data.ewayClosedAt && (
                <Btn
                  onClick={async () => {
                    const r = await run(() => shippingApi.closeEway(id), 'E-way bill marked closed');
                    if (r) setData(r);
                  }}
                >
                  Mark e-way bill closed
                </Btn>
              )}
              {cancellable && (
                <Btn tone="danger" onClick={() => setDialog('cancel')}>
                  Cancel shipment
                </Btn>
              )}
            </div>
            {data.status === 'FAILED_ATTEMPT' && data.failureReason && (
              <p className="mt-3 text-sm text-slate-600">
                Attempt {data.attempts} failed: {data.failureReason}
              </p>
            )}
          </Card>
        )}

        <Card title="Shipment">
          <KeyValues
            columns={3}
            items={[
              ['Shipment number', data.shipmentNumber],
              [
                'Carrier',
                data.mode === 'HYPERLOCAL'
                  ? `Trustlon riders${data.rider ? ` · ${data.rider.name} (${data.rider.mobile})` : ''}`
                  : (data.courier?.name ?? '—'),
              ],
              ['Warehouse', `${data.warehouse.code} · ${data.warehouse.name}`],
              ['Packages', `${count(data.packages)}${data.weightGrams ? ` · ${(data.weightGrams / 1000).toFixed(1)} kg` : ''}`],
              ['Value', money(data.valuePaise)],
              [
                'Payment',
                data.paymentMode === 'COD'
                  ? `Cash on delivery ${money(data.codPaise)} · ${COD_LABEL[data.codStatus] || 'Not collected'}${data.codRemittanceRef ? ` (ref ${data.codRemittanceRef})` : ''}`
                  : 'Prepaid online',
              ],
              ['Freight', data.freightPaise === null ? '—' : money(data.freightPaise)],
              ['Expected by', data.expectedBy ? date(data.expectedBy) : '—'],
              ['Picked up', data.pickedUpAt ? dateTime(data.pickedUpAt) : '—'],
              ['Delivered', data.deliveredAt ? `${dateTime(data.deliveredAt)}${data.podName ? ` · received by ${data.podName}` : ''}` : '—'],
              ['Attempts', count(data.attempts)],
              ['Manifest', data.manifest ? <a key="m" className="text-teal-600 hover:underline" href={`/outbound/manifests/${data.manifest.id}`}>{data.manifest.manifestNumber}</a> : '—'],
              ['E-way bill', data.ewayBill ? `${data.ewayBill}${data.ewayClosedAt ? ` · closed ${date(data.ewayClosedAt)}` : ''}` : '—'],
            ]}
          />
          {data.pickList && data.pickList.packages.length > 0 && (
            <p className="mt-4 text-xs text-slate-500">
              SSCC: {data.pickList.packages.map((p) => `(00)${p.sscc}`).join(', ')}
            </p>
          )}
        </Card>

        {pod && (
          <Card title="Proof of delivery">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={pod} alt="Delivered parcel" className="max-h-80 rounded-lg border border-slate-200" />
          </Card>
        )}

        <Card title="Tracking" description="Courier webhooks, rider scans and staff updates">
          <ol className="relative ms-2 border-s border-slate-200">
            {[...data.events].reverse().map((e) => (
              <li key={e.id} className="mb-4 ms-4">
                <span className="absolute -start-1.5 mt-1.5 h-3 w-3 rounded-full border border-white bg-teal" aria-hidden />
                <p className="text-sm font-medium text-navy">
                  {SHIPMENT_LABELS[e.status]}
                  {e.location && <span className="font-normal text-slate-500"> · {e.location}</span>}
                </p>
                {e.note && <p className="text-sm text-slate-600">{e.note}</p>}
                <p className="text-xs text-slate-500">
                  {dateTime(e.occurredAt)} · {SOURCE_LABEL[e.source]}
                  {e.actorName ? ` · ${e.actorName}` : ''}
                </p>
              </li>
            ))}
          </ol>
        </Card>
      </div>

      <ReasonDialog
        open={dialog === 'event'}
        title="Add a tracking update"
        description="For couriers without a webhook: copy the status from their portal."
        confirmLabel="Save update"
        reasonRequired={false}
        reasonLabel="Note (optional)"
        canConfirm={Boolean(status)}
        onClose={() => setDialog(null)}
        onConfirm={async (note) =>
          setData(await shippingApi.event(id, { status: status as ShipmentStatus, note: note || undefined, location: location || undefined }))
        }
      >
        <SelectField
          label="New status"
          value={status}
          onChange={(v) => setStatus(v as ShipmentStatus)}
          placeholder="Choose"
          options={manual.map((s) => ({ value: s, label: SHIPMENT_LABELS[s] }))}
        />
        <TextField label="Location (optional)" value={location} maxLength={120} onChange={(e) => setLocation(e.target.value)} />
      </ReasonDialog>
      <ReasonDialog
        open={dialog === 'reattempt'}
        title="Try delivery again"
        description={data.mode === 'HYPERLOCAL' ? 'The trip goes back to the dispatch board for a rider.' : 'Tell the courier the new date on their portal too.'}
        confirmLabel="Schedule"
        reasonLabel="What the customer said"
        canConfirm={retryOn >= todayIst()}
        onClose={() => setDialog(null)}
        onConfirm={async (note) => setData(await shippingApi.reattempt(id, retryOn, note))}
      >
        <TextField label="Deliver on" type="date" min={todayIst()} value={retryOn} onChange={(e) => setRetryOn(e.target.value)} />
      </ReasonDialog>
      <ReasonDialog
        open={dialog === 'rto'}
        title="Return to origin?"
        description="The courier brings the parcel back. When it arrives, an inbound receipt is made for the warehouse to check and put away."
        confirmLabel="Start return"
        tone="danger"
        onClose={() => setDialog(null)}
        onConfirm={async (reason) => setData(await shippingApi.rto(id, reason))}
      />
      <ReasonDialog
        open={dialog === 'cancel'}
        title="Cancel this shipment?"
        description="Nobody has collected it yet. The pick list goes back to packed so it can be booked again."
        confirmLabel="Cancel shipment"
        tone="danger"
        onClose={() => setDialog(null)}
        onConfirm={async (reason) => setData(await shippingApi.cancel(id, reason))}
      />
    </>
  );
}
