'use client';

import { createContext, useCallback, useContext, useEffect, useId, useMemo, useState } from 'react';
import { inputClass } from '@/design-system';
import { cn } from '@/design-system/utils/cn';
import { useAuth } from '@/features/auth/auth-provider';
import { useApi } from '@/lib/use-api';
import type { Bin, Warehouse } from './api';

const KEY = 'tl-logistics-warehouse';

interface WarehouseContextValue {
  warehouses: Warehouse[];
  loading: boolean;
  /** The chosen warehouse id; '' means all warehouses. */
  warehouseId: string;
  current: Warehouse | null;
  setWarehouseId: (id: string) => void;
  reload: () => Promise<void>;
}

const WarehouseContext = createContext<WarehouseContextValue | null>(null);

/** The warehouse every page works on, remembered in this browser. */
export function WarehouseProvider({ children }: { children: React.ReactNode }) {
  const { can } = useAuth();
  // Riders only see their own trips, so they don't load warehouses.
  const { data, loading, reload } = useApi<Warehouse[]>(
    can('logistics:view') ? '/admin/logistics/warehouses' : null,
  );
  const [warehouseId, setId] = useState('');

  useEffect(() => {
    try {
      setId(window.localStorage.getItem(KEY) ?? '');
    } catch {
      // Storage can be blocked; the picker still works for this visit.
    }
  }, []);

  // Forget a warehouse that no longer exists; with only one, pick it.
  useEffect(() => {
    if (!data) return;
    if (warehouseId && !data.some((w) => w.id === warehouseId)) setId('');
    else if (!warehouseId && data.length === 1) setId(data[0].id);
  }, [data, warehouseId]);

  const setWarehouseId = useCallback((id: string) => {
    setId(id);
    try {
      window.localStorage.setItem(KEY, id);
    } catch {
      // Not saved; fine.
    }
  }, []);

  const value = useMemo<WarehouseContextValue>(
    () => ({
      warehouses: data ?? [],
      loading,
      warehouseId,
      current: data?.find((w) => w.id === warehouseId) ?? null,
      setWarehouseId,
      reload,
    }),
    [data, loading, warehouseId, setWarehouseId, reload],
  );
  return <WarehouseContext.Provider value={value}>{children}</WarehouseContext.Provider>;
}

export function useWarehouse(): WarehouseContextValue {
  const value = useContext(WarehouseContext);
  if (!value) throw new Error('useWarehouse needs WarehouseProvider');
  return value;
}

/** Warehouse switcher for page headers. */
export function WarehousePicker({ allowAll = true }: { allowAll?: boolean }) {
  const { warehouses, warehouseId, setWarehouseId } = useWarehouse();
  const id = useId();
  if (!warehouses.length) return null;
  return (
    <div className="flex items-center gap-2">
      <label htmlFor={id} className="text-sm text-slate-600">
        Warehouse
      </label>
      <select
        id={id}
        value={warehouseId}
        onChange={(e) => setWarehouseId(e.target.value)}
        className={cn(inputClass(false), 'h-10 w-auto min-w-44')}
      >
        {allowAll && <option value="">All warehouses</option>}
        {!allowAll && !warehouseId && <option value="">Choose…</option>}
        {warehouses.map((w) => (
          <option key={w.id} value={w.id}>
            {w.code} · {w.name}
          </option>
        ))}
      </select>
    </div>
  );
}

/** A labelled native select in the design-system input style. */
export function SelectField({
  label,
  value,
  onChange,
  options,
  placeholder,
  hint,
  error,
  disabled,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: Array<{ value: string; label: string }>;
  placeholder?: string;
  hint?: React.ReactNode;
  error?: string;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium text-navy">
        {label}
      </label>
      <select
        id={id}
        value={value}
        disabled={disabled}
        aria-invalid={Boolean(error) || undefined}
        onChange={(e) => onChange(e.target.value)}
        className={inputClass(Boolean(error))}
      >
        {placeholder !== undefined && <option value="">{placeholder}</option>}
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      {error ? (
        <p className="mt-1.5 text-xs text-red-600">{error}</p>
      ) : hint ? (
        <p className="mt-1.5 text-xs text-slate-500">{hint}</p>
      ) : null}
    </div>
  );
}

/** Bins of one warehouse, for bin choosers. */
export function useBins(warehouseId: string | null | undefined) {
  return useApi<Bin[]>(warehouseId ? `/admin/logistics/warehouses/${warehouseId}/bins` : null);
}

export const binOptions = (bins: Bin[], kinds?: Bin['kind'][]) =>
  bins
    .filter((b) => !kinds || kinds.includes(b.kind))
    .map((b) => ({
      value: b.id,
      label: `${b.code} · ${b.kind.toLowerCase()}${b.capacity ? ` · max ${b.capacity}` : ''}`,
    }));
