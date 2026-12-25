'use client';

import { useState } from 'react';
import {
  Btn,
  Card,
  type Column,
  DataTable,
  EmptyState,
  Loading,
  PageHeader,
  NumberInput,
  StatusBadge,
  useAction,
} from '@/components/ui';
import { Dialog, TextField } from '@/design-system';
import { useAuth } from '@/features/auth/auth-provider';
import { count } from '@/lib/format';
import { useApi } from '@/lib/use-api';
import { type Bin, type BinKind, logisticsApi, type Warehouse } from './api';
import { SelectField, useBins, useWarehouse } from './warehouse';

const KINDS: Array<{ value: BinKind; label: string }> = [
  { value: 'STORAGE', label: 'Storage' },
  { value: 'PICK', label: 'Pick face' },
  { value: 'RECEIVING', label: 'Receiving dock' },
  { value: 'QUARANTINE', label: 'Quarantine cage' },
  { value: 'DISPATCH', label: 'Dispatch dock' },
];

/** Warehouses and bins: the setup every other logistics page needs. */
export function SetupPage() {
  const { can } = useAuth();
  const { warehouses, loading, warehouseId, setWarehouseId, reload } = useWarehouse();
  const [adding, setAdding] = useState(false);
  const selected = warehouses.find((w) => w.id === warehouseId) ?? null;

  const columns: Array<Column<Warehouse>> = [
    {
      key: 'code',
      header: 'Warehouse',
      primary: true,
      cell: (w) => (
        <span>
          <span className="font-medium">{w.code}</span> · {w.name}
        </span>
      ),
    },
    { key: 'brand', header: 'Brand', cell: (w) => w.brand?.name ?? '—' },
    { key: 'city', header: 'City', cell: (w) => [w.city, w.pincode].filter(Boolean).join(' ') || '—' },
    { key: 'bins', header: 'Bins', align: 'end', cell: (w) => count(w.bins) },
    { key: 'units', header: 'Units', align: 'end', cell: (w) => count(w.units) },
    {
      key: 'open',
      header: '',
      align: 'end',
      cell: (w) =>
        w.id === warehouseId ? (
          <StatusBadge value="ACTIVE" label="Selected" />
        ) : (
          <Btn size="sm" onClick={() => setWarehouseId(w.id)}>
            Select
          </Btn>
        ),
    },
  ];

  return (
    <>
      <PageHeader
        title="Warehouses and bins"
        description="Each warehouse belongs to a brand. Bins are named zone-rack-level, like A-01-2."
        actions={
          can('logistics:create') && (
            <Btn tone="primary" onClick={() => setAdding(true)}>
              Add warehouse
            </Btn>
          )
        }
      />
      {loading && !warehouses.length ? (
        <Loading />
      ) : (
        <DataTable
          caption="Warehouses"
          columns={columns}
          rows={warehouses}
          rowKey={(w) => w.id}
          empty={
            <EmptyState
              title="No warehouse yet"
              body="Add a warehouse; a receiving dock, quarantine cage and dispatch dock are made for it."
            />
          }
        />
      )}
      {selected && <BinsCard warehouse={selected} onChange={reload} />}
      <AddWarehouse
        open={adding}
        onClose={() => setAdding(false)}
        onDone={async (w) => {
          await reload();
          setWarehouseId(w.id);
        }}
      />
    </>
  );
}

function AddWarehouse({
  open,
  onClose,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  onDone: (w: Warehouse) => Promise<void>;
}) {
  const run = useAction();
  const { data: brands } = useApi<Array<{ id: string; name: string; trustlonId: string | null }>>(
    open ? '/admin/logistics/brands' : null,
  );
  const [form, setForm] = useState({ code: '', name: '', organizationId: '', city: '', pincode: '', address: '' });
  const [busy, setBusy] = useState(false);
  const codeOk = /^[A-Z0-9-]{2,12}$/.test(form.code);
  const pinOk = !form.pincode || /^\d{6}$/.test(form.pincode);
  const ok = codeOk && form.name.trim().length >= 2 && pinOk;
  return (
    <Dialog open={open} title="Add warehouse" onClose={() => !busy && onClose()}>
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!ok) return;
          setBusy(true);
          const w = await run(() => logisticsApi.createWarehouse(form), 'Warehouse added');
          setBusy(false);
          if (w) {
            await onDone(w);
            setForm({ code: '', name: '', organizationId: '', city: '', pincode: '', address: '' });
            onClose();
          }
        }}
      >
        <TextField
          label="Code"
          value={form.code}
          maxLength={12}
          placeholder="WH-JPR"
          error={form.code && !codeOk ? 'Use 2 to 12 letters, digits or dashes' : undefined}
          onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, '') })}
        />
        <TextField
          label="Name"
          value={form.name}
          maxLength={120}
          placeholder="Jaipur main warehouse"
          onChange={(e) => setForm({ ...form, name: e.target.value })}
        />
        <SelectField
          label="Brand"
          value={form.organizationId}
          onChange={(organizationId) => setForm({ ...form, organizationId })}
          placeholder="No brand yet"
          hint="Pick lists come from this brand’s orders and accepted purchase orders."
          options={(brands ?? []).map((b) => ({
            value: b.id,
            label: b.trustlonId ? `${b.name} (${b.trustlonId})` : b.name,
          }))}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            label="City"
            value={form.city}
            maxLength={80}
            onChange={(e) => setForm({ ...form, city: e.target.value })}
          />
          <TextField
            label="PIN code"
            value={form.pincode}
            inputMode="numeric"
            maxLength={6}
            error={pinOk ? undefined : 'PIN codes have 6 digits'}
            onChange={(e) => setForm({ ...form, pincode: e.target.value.replace(/\D/g, '') })}
          />
        </div>
        <TextField
          label="Address"
          value={form.address}
          maxLength={300}
          onChange={(e) => setForm({ ...form, address: e.target.value })}
        />
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Btn onClick={onClose} disabled={busy}>
            Cancel
          </Btn>
          <Btn type="submit" tone="primary" loading={busy} disabled={!ok}>
            Add warehouse
          </Btn>
        </div>
      </form>
    </Dialog>
  );
}

function BinsCard({ warehouse, onChange }: { warehouse: Warehouse; onChange: () => Promise<void> }) {
  const { can } = useAuth();
  const run = useAction();
  const { data: bins, loading, reload } = useBins(warehouse.id);
  const [zone, setZone] = useState('A');
  const [racks, setRacks] = useState<number | null>(4);
  const [levels, setLevels] = useState<number | null>(3);
  const [kind, setKind] = useState<BinKind>('STORAGE');
  const [capacity, setCapacity] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const total = (racks ?? 0) * (levels ?? 0);
  const ok = /^[A-Z0-9]{1,4}$/.test(zone) && total > 0 && total <= 500;

  const zones = new Map<string, Bin[]>();
  for (const b of bins ?? []) zones.set(b.zone, [...(zones.get(b.zone) ?? []), b]);

  return (
    <Card
      className="mt-6"
      title={`Bins in ${warehouse.code}`}
      description={`${count(bins?.length ?? 0)} bins`}
    >
      {can('logistics:create') && (
        <form
          className="mb-5 grid gap-4 rounded-lg bg-slate-50 p-4 sm:grid-cols-3 lg:grid-cols-6 lg:items-end"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!ok) return;
            setBusy(true);
            const result = await run(() =>
              logisticsApi.generateBins(warehouse.id, {
                zone,
                racks,
                levels,
                kind,
                capacity: capacity ?? undefined,
              }),
            );
            setBusy(false);
            if (result) {
              await Promise.all([reload(), onChange()]);
            }
          }}
        >
          <TextField
            label="Zone"
            value={zone}
            maxLength={4}
            onChange={(e) => setZone(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
          />
          <NumberInput label="Racks" value={racks} onChange={setRacks} min={1} max={50} />
          <NumberInput label="Levels" value={levels} onChange={setLevels} min={1} max={10} />
          <SelectField
            label="Kind"
            value={kind}
            onChange={(v) => setKind(v as BinKind)}
            options={KINDS}
          />
          <NumberInput
            label="Capacity"
            value={capacity}
            onChange={setCapacity}
            min={1}
            unit="units"
            hint="Optional"
          />
          <Btn type="submit" tone="primary" loading={busy} disabled={!ok}>
            Make {total || ''} bins
          </Btn>
        </form>
      )}
      {loading && !bins ? (
        <Loading />
      ) : (
        <div className="space-y-4">
          {[...zones.entries()].map(([z, list]) => (
            <div key={z}>
              <h3 className="mb-2 text-sm font-semibold text-navy">
                Zone {z} <span className="font-normal text-slate-500">· {list.length} bins</span>
              </h3>
              <div className="flex flex-wrap gap-1.5">
                {list.map((b) => (
                  <span
                    key={b.id}
                    className="rounded border border-slate-200 bg-white px-2 py-1 font-mono text-xs text-navy"
                    title={`${b.kind.toLowerCase()}${b.capacity ? `, max ${b.capacity}` : ''}`}
                  >
                    {b.code}
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}
