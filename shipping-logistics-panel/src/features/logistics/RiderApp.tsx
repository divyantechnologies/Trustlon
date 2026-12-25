'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Badge, Btn, Card, EmptyState, ErrorState, Loading, Toggle, useAction } from '@/components/ui';
import { TextField } from '@/design-system';
import { money } from '@/lib/format';
import { useApi } from '@/lib/use-api';
import { type MyTrips, shippingApi } from './api';
import { ShipmentBadge } from './ShipmentsPages';

type Trip = MyTrips['trips'][number];

/** Position from the phone, if the rider allows it. */
function position(): Promise<{ lat: number; lng: number } | null> {
  return new Promise((resolve) => {
    if (!('geolocation' in navigator)) return resolve(null);
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 60_000 },
    );
  });
}

/**
 * The rider app (SRS Module 5): a rider's own trips. Scan the label at pickup, ask the customer
 * for the OTP, note who received it and take a photo. Location is shared every minute while online.
 */
export function RiderApp() {
  const run = useAction();
  const { data, error, loading, reload, setData } = useApi<MyTrips>('/admin/logistics/trips/me');
  const online = data?.rider.online ?? false;

  // Share the position every minute while online.
  useEffect(() => {
    if (!online) return;
    const send = async () => {
      const p = await position();
      if (p) await shippingApi.ping(p.lat, p.lng).catch(() => undefined);
    };
    void send();
    const timer = window.setInterval(() => void send(), 60_000);
    return () => window.clearInterval(timer);
  }, [online]);

  // New trips show without a refresh.
  useEffect(() => {
    const timer = window.setInterval(() => void reload(), 45_000);
    return () => window.clearInterval(timer);
  }, [reload]);

  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (loading && !data) return <Loading />;
  if (!data) return null;
  const open = data.trips.filter((t) => !['DELIVERED', 'FAILED_ATTEMPT'].includes(t.status));
  const done = data.trips.filter((t) => ['DELIVERED', 'FAILED_ATTEMPT'].includes(t.status));

  return (
    <div className="mx-auto max-w-xl space-y-4">
      <Card>
        <div className="flex items-start justify-between gap-3">
          <div>
            <h1 className="text-lg font-semibold text-navy">Hi {data.rider.name.split(' ')[0]}</h1>
            <p className="text-sm text-slate-600">
              {data.today.delivered} delivered today
              {data.today.failed ? ` · ${data.today.failed} not delivered` : ''}
              {data.today.codCollectedPaise ? ` · ${money(data.today.codCollectedPaise)} cash` : ''}
            </p>
          </div>
          <div className="w-36">
            <Toggle
              label={online ? 'Online' : 'Offline'}
              checked={online}
              onChange={async (next) => {
                const p = next ? await position() : null;
                const r = await run(() => shippingApi.tripStatus(next, p?.lat, p?.lng));
                if (r) setData(r);
              }}
            />
          </div>
        </div>
      </Card>
      {open.length === 0 ? (
        <EmptyState title="No trips right now" body={online ? 'New trips show here when dispatch assigns them.' : 'Go online to get trips.'} />
      ) : (
        open.map((t) => <TripCardView key={t.id} trip={t} onChange={setData} />)
      )}
      {done.length > 0 && (
        <Card title="Done today" padded={false}>
          <ul className="divide-y divide-slate-100">
            {done.map((t) => (
              <li key={t.id} className="flex items-center justify-between gap-2 px-4 py-3 text-sm">
                <span className="text-navy">{t.sourceNumber}</span>
                <ShipmentBadge status={t.status} />
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}

function TripCardView({ trip, onChange }: { trip: Trip; onChange: (d: MyTrips) => void }) {
  const run = useAction();
  const [code, setCode] = useState('');
  const [otp, setOtp] = useState('');
  const [receivedBy, setReceivedBy] = useState('');
  const [cash, setCash] = useState(false);
  const [photo, setPhoto] = useState<File | null>(null);
  const [failing, setFailing] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const reverse = trip.direction === 'REVERSE';
  const out = trip.status === (reverse ? 'IN_TRANSIT' : 'OUT_FOR_DELIVERY');
  const act = useCallback(
    async (fn: () => Promise<MyTrips>, ok: string) => {
      setBusy(true);
      const r = await run(fn, ok);
      setBusy(false);
      if (r) onChange(r);
      return r;
    },
    [run, onChange],
  );
  const needPhoto = !trip.otpRequired;
  const canDeliver =
    receivedBy.trim().length >= 2 &&
    (!trip.otpRequired || /^\d{4}$/.test(otp)) &&
    (!needPhoto || Boolean(photo)) &&
    (trip.codPaise === 0 || cash);
  const w = trip.warehouse;
  return (
    <Card>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <p className="font-semibold text-navy">
          {reverse ? 'Return pickup ' : ''}
          {trip.sourceNumber}
        </p>
        <ShipmentBadge status={trip.status} />
      </div>
      <dl className="space-y-1 text-sm">
        <div>
          <dt className="inline text-slate-500">{reverse ? 'Collect from: ' : trip.status === 'ASSIGNED' ? 'Pick up at: ' : 'Deliver to: '}</dt>
          <dd className="inline text-navy">
            {trip.status === 'ASSIGNED' && !reverse ? [w.name, w.address, w.city, w.pincode].filter(Boolean).join(', ') : (trip.shipTo ?? trip.toPincode ?? '—')}
          </dd>
        </div>
        {reverse && out && (
          <div>
            <dt className="inline text-slate-500">Drop at: </dt>
            <dd className="inline text-navy">{[w.name, w.address, w.city].filter(Boolean).join(', ')}</dd>
          </div>
        )}
        {trip.contactPhone && (
          <div>
            <dt className="inline text-slate-500">Phone: </dt>
            <dd className="inline">
              <a href={`tel:${trip.contactPhone}`} className="text-teal-600 underline">
                {trip.contactPhone}
              </a>
            </dd>
          </div>
        )}
        <div className="flex flex-wrap gap-1.5 pt-1">
          <Badge>{trip.packages} package{trip.packages === 1 ? '' : 's'}</Badge>
          {trip.codPaise > 0 && <Badge tone="warning">Collect {money(trip.codPaise)} cash</Badge>}
          {trip.otpRequired && <Badge tone="info">OTP needed</Badge>}
        </div>
      </dl>

      {trip.status === 'ASSIGNED' && (
        <form
          className="mt-4 flex items-end gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            if (code.trim().length >= 4) await act(() => shippingApi.tripPickup(trip.id, code.trim().toUpperCase()), 'Picked up');
          }}
        >
          <div className="flex-1">
            <TextField
              label={reverse ? 'Return number on the parcel' : 'Scan or type the label'}
              value={code}
              autoComplete="off"
              maxLength={60}
              placeholder={reverse ? trip.sourceNumber : 'AWB or SSCC'}
              onChange={(e) => setCode(e.target.value)}
            />
          </div>
          <Btn type="submit" tone="primary" loading={busy} disabled={code.trim().length < 4}>
            Picked up
          </Btn>
        </form>
      )}

      {out && !failing && (
        <form
          className="mt-4 space-y-3"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!canDeliver) return;
            const form = new FormData();
            if (otp) form.append('otp', otp);
            form.append('receivedBy', receivedBy.trim());
            if (trip.codPaise) form.append('collectedCod', String(cash));
            if (photo) form.append('photo', photo);
            await act(() => shippingApi.tripDeliver(trip.id, form), reverse ? 'Handed in at the warehouse' : 'Delivered');
          }}
        >
          {trip.otpRequired && (
            <TextField label="OTP from the customer" inputMode="numeric" maxLength={4} value={otp} onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))} />
          )}
          <TextField
            label={reverse ? 'Received at the warehouse by' : 'Received by'}
            value={receivedBy}
            maxLength={80}
            onChange={(e) => setReceivedBy(e.target.value)}
          />
          {trip.codPaise > 0 && (
            <label className="flex items-center gap-2 text-sm text-navy">
              <input type="checkbox" className="h-5 w-5 accent-navy" checked={cash} onChange={() => setCash(!cash)} />I collected {money(trip.codPaise)} cash
            </label>
          )}
          <div>
            <input
              ref={fileRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              capture="environment"
              className="sr-only"
              onChange={(e) => setPhoto(e.target.files?.[0] ?? null)}
            />
            <Btn onClick={() => fileRef.current?.click()}>{photo ? 'Retake photo' : needPhoto ? 'Take photo (needed)' : 'Take photo (optional)'}</Btn>
            {photo && <span className="ms-2 text-xs text-slate-500">{photo.name}</span>}
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Btn type="submit" tone="primary" loading={busy} disabled={!canDeliver} className="flex-1">
              {reverse ? 'Handed in' : 'Delivered'}
            </Btn>
            {!reverse && (
              <Btn tone="secondary" onClick={() => setFailing(true)}>
                Could not deliver
              </Btn>
            )}
          </div>
        </form>
      )}

      {failing && (
        <form
          className="mt-4 space-y-3"
          onSubmit={async (e) => {
            e.preventDefault();
            if (reason.trim().length >= 3) await act(() => shippingApi.tripFail(trip.id, reason.trim()), 'Marked not delivered');
          }}
        >
          <TextField label="What happened?" value={reason} maxLength={300} placeholder="Customer not at home, address not found…" onChange={(e) => setReason(e.target.value)} />
          <div className="flex gap-2">
            <Btn type="submit" tone="danger" loading={busy} disabled={reason.trim().length < 3}>
              Not delivered
            </Btn>
            <Btn tone="ghost" onClick={() => setFailing(false)}>
              Back
            </Btn>
          </div>
        </form>
      )}
    </Card>
  );
}
