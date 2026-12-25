'use client';

import { useEffect, useState } from 'react';
import {
  Badge,
  Btn,
  Card,
  DataTable,
  EmptyState,
  ErrorState,
  Loading,
  PageHeader,
  Stat,
  Tabs,
  Toggle,
  useAction,
} from '@/components/ui';
import { Dialog, TextField } from '@/design-system';
import { cn } from '@/design-system/utils/cn';
import { useAuth } from '@/features/auth/auth-provider';
import { ago, count, money } from '@/lib/format';
import { qs } from '@/lib/http';
import { useApi, useQueryState } from '@/lib/use-api';
import { type Board, type LatLng, type Rider, type RiderMap, type TripCard, shippingApi } from './api';
import { ShipmentBadge } from './ShipmentsPages';
import { SelectField, useWarehouse, WarehousePicker } from './warehouse';

type Tab = 'board' | 'riders' | 'map';

/** Hyperlocal dispatch: trips waiting for riders, rider assignment, riders and the live map. */
export function DispatchPage() {
  const { warehouseId } = useWarehouse();
  const [query, setQuery] = useQueryState({ tab: 'board' });
  const tab = query.tab as Tab;
  return (
    <>
      <PageHeader
        title="Hyperlocal dispatch"
        description="Same-day deliveries and pickups by Trustlon riders: assign trips, see riders on the map, check OTP and proof of delivery."
        actions={<WarehousePicker />}
      />
      <Tabs
        label="Dispatch views"
        value={tab}
        onChange={(t) => setQuery({ tab: t })}
        tabs={[
          { key: 'board', label: 'Dispatch board' },
          { key: 'riders', label: 'Riders' },
          { key: 'map', label: 'Rider map' },
        ]}
      />
      {tab === 'riders' ? (
        <RidersView warehouseId={warehouseId} />
      ) : tab === 'map' ? (
        <MapView warehouseId={warehouseId} />
      ) : (
        <BoardView warehouseId={warehouseId} />
      )}
    </>
  );
}

/* Board */

function useAutoReload(reload: () => Promise<void>, ms = 30_000) {
  useEffect(() => {
    const timer = window.setInterval(() => void reload(), ms);
    return () => window.clearInterval(timer);
  }, [reload, ms]);
}

function BoardView({ warehouseId }: { warehouseId: string }) {
  const { can } = useAuth();
  const run = useAction();
  const { data, error, loading, reload } = useApi<Board>(`/admin/logistics/dispatch/board${qs({ warehouseId })}`);
  useAutoReload(reload);
  const [chosen, setChosen] = useState<string[]>([]);
  const [riderId, setRiderId] = useState('');
  const [busy, setBusy] = useState(false);
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (loading && !data) return <Loading />;
  if (!data) return null;
  const editable = can('shipments:edit');

  const column = (
    title: string,
    rows: TripCard[],
    opts: { select?: boolean; unassign?: boolean; tone?: 'alert' } = {},
  ) => (
    <section className="min-w-0 rounded-lg border border-slate-200 bg-white">
      <h2 className={cn('border-b border-slate-100 px-4 py-3 font-semibold', opts.tone ? 'text-amber-700' : 'text-navy')}>
        {title} <span className="font-normal text-slate-500">· {rows.length}</span>
      </h2>
      {rows.length === 0 ? (
        <p className="px-4 py-6 text-sm text-slate-500">None</p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {rows.map((t) => (
            <li key={t.id} className="flex items-start gap-3 px-4 py-3">
              {opts.select && editable && (
                <input
                  type="checkbox"
                  aria-label={`Choose ${t.shipmentNumber}`}
                  className="mt-1 h-4 w-4 accent-navy"
                  checked={chosen.includes(t.id)}
                  onChange={() =>
                    setChosen((c) => (c.includes(t.id) ? c.filter((x) => x !== t.id) : [...c, t.id]))
                  }
                />
              )}
              <div className="min-w-0 flex-1">
                <a href={`/shipments/${t.id}`} className="font-medium text-navy hover:text-teal-600 hover:underline">
                  {t.direction === 'REVERSE' ? 'Pickup ' : ''}
                  {t.sourceNumber}
                </a>
                <p className="truncate text-xs text-slate-500">{t.shipTo ?? t.toPincode ?? '—'}</p>
                <div className="mt-1 flex flex-wrap items-center gap-1.5">
                  <ShipmentBadge status={t.status} />
                  {t.codPaise > 0 && <Badge tone="warning">COD {money(t.codPaise)}</Badge>}
                  {t.riderName && <Badge tone="navy">{t.riderName}</Badge>}
                  {t.otpSent && <Badge tone="info">OTP sent</Badge>}
                </div>
                {t.failureReason && t.status === 'FAILED_ATTEMPT' && (
                  <p className="mt-1 text-xs text-slate-600">{t.failureReason}</p>
                )}
              </div>
              {opts.unassign && editable && (
                <Btn
                  size="sm"
                  tone="ghost"
                  onClick={async () => {
                    if (await run(() => shippingApi.unassign(t.id), 'Taken back')) void reload();
                  }}
                >
                  Take back
                </Btn>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );

  const riders = data.riders.filter((r) => r.active);
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Waiting for a rider" value={count(data.ready.length)} tone={data.ready.length ? 'alert' : 'default'} />
        <Stat label="On the way" value={count(data.onTheWay.length + data.assigned.length)} />
        <Stat label="Delivered today" value={count(data.deliveredToday.length)} />
        <Stat
          label="Riders online"
          value={`${count(riders.filter((r) => r.online).length)} / ${count(riders.length)}`}
        />
      </div>
      {editable && data.ready.length > 0 && (
        <Card>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="flex-1">
              <SelectField
                label={`Assign ${chosen.length || 'chosen'} trip${chosen.length === 1 ? '' : 's'} to`}
                value={riderId}
                onChange={setRiderId}
                placeholder="Choose a rider"
                options={riders.map((r) => ({
                  value: r.id,
                  label: `${r.name}${r.online ? ' · online' : ' · offline'} · ${r.activeTrips} open`,
                }))}
              />
            </div>
            <Btn
              size="sm"
              onClick={() => setChosen(chosen.length === data.ready.length ? [] : data.ready.map((t) => t.id))}
            >
              {chosen.length === data.ready.length ? 'Clear' : 'Choose all waiting'}
            </Btn>
            <Btn
              tone="primary"
              loading={busy}
              disabled={!chosen.length || !riderId}
              onClick={async () => {
                setBusy(true);
                const r = await run(() => shippingApi.assign(chosen, riderId), 'Assigned');
                setBusy(false);
                if (r) {
                  setChosen([]);
                  void reload();
                }
              }}
            >
              Assign
            </Btn>
          </div>
        </Card>
      )}
      <div className="grid gap-4 lg:grid-cols-2 xl:grid-cols-3">
        {column('Waiting for a rider', data.ready, { select: true, tone: data.ready.length ? 'alert' : undefined })}
        {column('Assigned, not picked up', data.assigned, { unassign: true })}
        {column('On the way', data.onTheWay)}
        {column('Failed attempts', data.failed, { tone: data.failed.length ? 'alert' : undefined })}
        {column('Delivered today', data.deliveredToday)}
      </div>
    </div>
  );
}

/* Riders */

const blankRider = { name: '', mobile: '', vehicle: '', loginEmail: '', warehouseId: '', active: true };

function RidersView({ warehouseId }: { warehouseId: string }) {
  const { can } = useAuth();
  const run = useAction();
  const { warehouses } = useWarehouse();
  const { data, error, loading, reload } = useApi<Rider[]>(`/admin/logistics/riders${qs({ warehouseId })}`);
  const [editing, setEditing] = useState<Rider | 'new' | null>(null);
  const [form, setForm] = useState(blankRider);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (editing === 'new') setForm({ ...blankRider, warehouseId });
    else if (editing)
      setForm({
        name: editing.name,
        mobile: editing.mobile,
        vehicle: editing.vehicle ?? '',
        loginEmail: editing.loginEmail ?? '',
        warehouseId: editing.warehouseId ?? '',
        active: editing.active,
      });
  }, [editing, warehouseId]);
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (loading && !data) return <Loading />;
  const mobileOk = /^\+?\d{10,15}$/.test(form.mobile.replace(/[\s-]/g, ''));
  const ok = form.name.trim().length >= 2 && mobileOk;
  return (
    <>
      {can('shipments:create') && (
        <div className="mb-4 flex justify-end">
          <Btn tone="primary" onClick={() => setEditing('new')}>
            Add rider
          </Btn>
        </div>
      )}
      <DataTable
        caption="Riders"
        rows={data ?? []}
        rowKey={(r) => r.id}
        columns={[
          {
            key: 'name',
            header: 'Rider',
            primary: true,
            cell: (r) => (
              <span>
                {r.name}
                <span className="block text-xs text-slate-500">
                  {r.mobile}
                  {r.vehicle ? ` · ${r.vehicle}` : ''}
                </span>
              </span>
            ),
          },
          {
            key: 'status',
            header: 'Status',
            cell: (r) =>
              !r.active ? (
                <Badge>Paused</Badge>
              ) : r.online ? (
                <Badge tone="success">Online</Badge>
              ) : (
                <Badge>Offline{r.lastSeenAt ? ` · ${ago(r.lastSeenAt)}` : ''}</Badge>
              ),
          },
          { key: 'trips', header: 'Open trips', align: 'end', cell: (r) => count(r.activeTrips) },
          { key: 'done', header: 'Delivered today', align: 'end', cell: (r) => count(r.deliveredToday) },
          {
            key: 'login',
            header: 'Rider app login',
            hideOnMobile: true,
            cell: (r) => r.loginEmail ?? <span className="text-amber-700">Not linked</span>,
          },
          {
            key: 'edit',
            header: '',
            align: 'end',
            cell: (r) =>
              can('shipments:edit') ? (
                <Btn size="sm" onClick={() => setEditing(r)}>
                  Edit
                </Btn>
              ) : null,
          },
        ]}
        empty={<EmptyState title="No riders yet" body="Add riders for same-day deliveries and return pickups." />}
      />
      <Dialog open={editing !== null} title={editing === 'new' ? 'Add rider' : 'Edit rider'} onClose={() => !busy && setEditing(null)}>
        <form
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!ok) return;
            setBusy(true);
            const body = {
              ...form,
              warehouseId: form.warehouseId || undefined,
              vehicle: form.vehicle || undefined,
              loginEmail: form.loginEmail || undefined,
            };
            const r = await run(
              () => (editing === 'new' ? shippingApi.createRider(body) : shippingApi.updateRider((editing as Rider).id, body)),
              'Saved',
            );
            setBusy(false);
            if (r) {
              setEditing(null);
              void reload();
            }
          }}
        >
          <TextField label="Name" value={form.name} maxLength={80} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <TextField
            label="Mobile"
            inputMode="tel"
            value={form.mobile}
            maxLength={16}
            error={form.mobile && !mobileOk ? 'Use a 10-digit mobile number' : undefined}
            onChange={(e) => setForm({ ...form, mobile: e.target.value })}
          />
          <TextField label="Vehicle (optional)" value={form.vehicle} maxLength={40} onChange={(e) => setForm({ ...form, vehicle: e.target.value })} />
          <SelectField
            label="Home warehouse"
            value={form.warehouseId}
            onChange={(v) => setForm({ ...form, warehouseId: v })}
            placeholder="Any warehouse"
            options={warehouses.map((w) => ({ value: w.id, label: `${w.code} · ${w.name}` }))}
          />
          <TextField
            label="Rider app login (staff email)"
            type="email"
            value={form.loginEmail}
            maxLength={160}
            hint="Add the rider as staff in Super Admin with the Rider role, then link the email here."
            onChange={(e) => setForm({ ...form, loginEmail: e.target.value })}
          />
          <Toggle label="Active" checked={form.active} onChange={(active) => setForm({ ...form, active })} />
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Btn onClick={() => setEditing(null)} disabled={busy}>
              Cancel
            </Btn>
            <Btn type="submit" tone="primary" loading={busy} disabled={!ok}>
              Save
            </Btn>
          </div>
        </form>
      </Dialog>
    </>
  );
}

/* Map: a plain plot of positions, no map tiles, so nothing leaves Trustlon. */

function MapView({ warehouseId }: { warehouseId: string }) {
  const { data, error, loading, reload } = useApi<RiderMap>(`/admin/logistics/dispatch/map${qs({ warehouseId })}`);
  useAutoReload(reload, 20_000);
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (loading && !data) return <Loading />;
  if (!data) return null;
  const points: LatLng[] = [
    ...data.riders.map((r) => r.position),
    ...data.trips.map((t) => t.position),
    ...data.warehouses.map((w) => w.position),
  ].filter((p): p is LatLng => Boolean(p));
  if (!points.length)
    return (
      <EmptyState
        title="No positions yet"
        body="Riders appear when they go online in the rider app. Drop points come from the PIN code master."
      />
    );
  const pad = 0.01;
  const minLat = Math.min(...points.map((p) => p.lat)) - pad;
  const maxLat = Math.max(...points.map((p) => p.lat)) + pad;
  const minLng = Math.min(...points.map((p) => p.lng)) - pad;
  const maxLng = Math.max(...points.map((p) => p.lng)) + pad;
  const W = 800;
  const H = 500;
  const x = (p: LatLng) => ((p.lng - minLng) / (maxLng - minLng)) * (W - 40) + 20;
  const y = (p: LatLng) => H - (((p.lat - minLat) / (maxLat - minLat)) * (H - 40) + 20);
  const osm = (p: LatLng) => `https://www.openstreetmap.org/?mlat=${p.lat}&mlon=${p.lng}#map=15/${p.lat}/${p.lng}`;
  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <Card className="lg:col-span-2" padded={false}>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Riders, warehouses and drop points" className="h-auto w-full rounded-lg bg-slate-50">
          {data.trips
            .filter((t) => t.position && t.riderId)
            .map((t) => {
              const r = data.riders.find((x) => x.id === t.riderId);
              return r?.position ? (
                <line key={`l-${t.id}`} x1={x(r.position)} y1={y(r.position)} x2={x(t.position!)} y2={y(t.position!)} stroke="currentColor" className="text-slate-300" strokeDasharray="4 4" />
              ) : null;
            })}
          {data.warehouses.filter((w) => w.position).map((w) => (
            <g key={w.id} transform={`translate(${x(w.position!)},${y(w.position!)})`}>
              <rect x={-8} y={-8} width={16} height={16} className="fill-navy" rx={3} />
              <text y={-12} textAnchor="middle" className="fill-navy text-[12px] font-semibold">{w.code}</text>
            </g>
          ))}
          {data.trips.filter((t) => t.position).map((t) => (
            <g key={t.id} transform={`translate(${x(t.position!)},${y(t.position!)})`}>
              <circle r={6} className={t.status === 'FAILED_ATTEMPT' ? 'fill-red-500' : t.riderId ? 'fill-amber-500' : 'fill-slate-400'} />
              <title>{`${t.shipmentNumber} · ${t.shipTo ?? t.toPincode ?? ''}`}</title>
            </g>
          ))}
          {data.riders.filter((r) => r.position).map((r) => (
            <g key={r.id} transform={`translate(${x(r.position!)},${y(r.position!)})`}>
              <circle r={9} className={r.online ? 'fill-teal' : 'fill-slate-400'} stroke="white" strokeWidth={2} />
              <text y={22} textAnchor="middle" className="fill-navy text-[12px]">{r.name}</text>
            </g>
          ))}
        </svg>
        <div className="flex flex-wrap gap-4 px-4 py-3 text-xs text-slate-600">
          <span className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded-full bg-teal" />Rider online</span>
          <span className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded bg-navy" />Warehouse</span>
          <span className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded-full bg-amber-500" />Drop, assigned</span>
          <span className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded-full bg-slate-400" />Drop, waiting</span>
          <span className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded-full bg-red-500" />Failed</span>
        </div>
      </Card>
      <Card title="Riders" padded={false}>
        <ul className="divide-y divide-slate-100">
          {data.riders.map((r) => (
            <li key={r.id} className="flex items-center justify-between gap-2 px-4 py-3 text-sm">
              <span>
                <span className="font-medium text-navy">{r.name}</span>
                <span className="block text-xs text-slate-500">
                  {r.online ? 'Online' : 'Offline'}
                  {r.lastSeenAt ? ` · seen ${ago(r.lastSeenAt)}` : ''} · {r.activeTrips} open
                </span>
              </span>
              {r.position && (
                <a href={osm(r.position)} target="_blank" rel="noopener noreferrer" className="text-xs text-teal-600 hover:underline">
                  Open map
                </a>
              )}
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
