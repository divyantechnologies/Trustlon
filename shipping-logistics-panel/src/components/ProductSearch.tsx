'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { focusRing } from '@/design-system';
import { cn } from '@/design-system/utils/cn';
import { apiFetch, qs } from '@/lib/http';
import { money } from '@/lib/format';

/** The product fields a search can look in. */
export type SearchBy = 'all' | 'title' | 'id' | 'brand' | 'sku' | 'tuin';

export const SEARCH_BY: Array<{ key: SearchBy; label: string; hint: string; example: string }> = [
  { key: 'all', label: 'All fields', hint: 'Title, brand, SKU and TUIN together', example: 'towel' },
  { key: 'title', label: 'Title', hint: 'Product name, any part of it', example: 'Bath towel' },
  { key: 'id', label: 'Product ID', hint: 'The full product ID', example: '3f2a…-…' },
  { key: 'brand', label: 'Brand', hint: 'Brand name, any part of it', example: 'HomeNest' },
  { key: 'sku', label: 'SKU', hint: 'The seller’s own product code', example: 'HN-TWL-4' },
  { key: 'tuin', label: 'TUIN', hint: 'Trustlon Unique ID: TU and 8 characters', example: 'TU7K3M9Q2X' },
];

export interface ProductHit {
  id: string;
  name: string;
  brand: string | null;
  sku: string | null;
  tuin: string;
  stock: number;
  status: string;
  pricePaise: number;
  vendor: { id: string; displayName: string; selfShip: boolean };
}

/**
 * One search box for products. Clicking it opens a "search by" list (all fields, title, product
 * ID, brand, SKU, TUIN) and, while typing, the matching products. The list below filters as you type.
 */
export function ProductSearch({
  value,
  by,
  onChange,
  onPick,
  vendorId,
  placeholder,
  className,
  searchPath = '/admin/logistics/products/search',
  suggestions = true,
}: {
  value: string;
  by: SearchBy;
  onChange: (next: { q: string; by: SearchBy }) => void;
  /** Called when a suggested product is chosen. Default: search for its TUIN. */
  onPick?: (product: ProductHit) => void;
  vendorId?: string;
  placeholder?: string;
  className?: string;
  searchPath?: string;
  /** Show matching products in the panel while typing. */
  suggestions?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(value);
  const [hits, setHits] = useState<ProductHit[] | null>(null);
  const [loading, setLoading] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const listId = useId();
  const current = SEARCH_BY.find((o) => o.key === by) ?? SEARCH_BY[0];

  useEffect(() => setText(value), [value]);

  // The list filters as you type.
  useEffect(() => {
    if (text === value) return;
    const timer = window.setTimeout(() => onChange({ q: text, by }), 350);
    return () => window.clearTimeout(timer);
  }, [text, value, by, onChange]);

  // Suggestions while the panel is open.
  useEffect(() => {
    if (!open || !suggestions || text.trim().length < 2) {
      setHits(null);
      return;
    }
    let alive = true;
    setLoading(true);
    const timer = window.setTimeout(async () => {
      try {
        const r = await apiFetch<{ items: ProductHit[] }>(`${searchPath}${qs({ q: text.trim(), by, vendorId, limit: 6 })}`);
        if (alive) setHits(r.items);
      } catch {
        if (alive) setHits([]);
      } finally {
        if (alive) setLoading(false);
      }
    }, 250);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [open, text, by, vendorId, searchPath, suggestions]);

  // Close on a click outside.
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  const choose = (key: SearchBy) => {
    onChange({ q: text, by: key });
    input.current?.focus();
  };
  const pick = (p: ProductHit) => {
    setOpen(false);
    if (onPick) onPick(p);
    else {
      setText(p.tuin);
      onChange({ q: p.tuin, by: 'tuin' });
    }
  };

  return (
    <div ref={box} className={cn('relative min-w-0 flex-1', className)}>
      <div className="flex h-10 w-full items-center rounded-lg border border-slate-300 bg-white focus-within:border-teal focus-within:ring-4 focus-within:ring-teal/15">
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          aria-controls={listId}
          title="Choose what to search by"
          className={cn('ms-1 inline-flex h-8 shrink-0 items-center gap-1 rounded-md bg-navy-50 px-2 text-xs font-semibold text-navy hover:bg-navy/10', focusRing)}
        >
          {current.label}
          <svg aria-hidden viewBox="0 0 20 20" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="m5 8 5 5 5-5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
        <label className="relative min-w-0 flex-1">
          <span className="sr-only">Search products by {current.label}</span>
          <input
            ref={input}
            type="search"
            value={text}
            onFocus={() => setOpen(true)}
            onClick={() => setOpen(true)}
            onChange={(e) => {
              setText(e.target.value);
              setOpen(true);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setOpen(false);
              if (e.key === 'Enter') {
                e.preventDefault();
                onChange({ q: text, by });
                setOpen(false);
              }
            }}
            placeholder={placeholder ?? `Search by ${current.label.toLowerCase()}, e.g. ${current.example}`}
            className="h-9 w-full bg-transparent px-2 text-sm text-navy outline-none placeholder:text-slate-400 [&::-webkit-search-cancel-button]:appearance-none"
          />
        </label>
        {text && (
          <button
            type="button"
            aria-label="Clear search"
            onClick={() => {
              setText('');
              onChange({ q: '', by });
            }}
            className={cn('me-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-navy', focusRing)}
          >
            ×
          </button>
        )}
      </div>

      {open && (
        <div
          id={listId}
          className="absolute inset-x-0 top-11 z-30 max-h-[70vh] overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-xl sm:min-w-[26rem]"
        >
          <p className="px-3 pt-3 text-[11px] font-semibold uppercase tracking-wider text-slate-500">Search by</p>
          <ul role="listbox" aria-label="Search by" className="grid grid-cols-1 gap-0.5 p-1.5 sm:grid-cols-2">
            {SEARCH_BY.map((o) => (
              <li key={o.key}>
                <button
                  type="button"
                  role="option"
                  aria-selected={o.key === by}
                  onClick={() => choose(o.key)}
                  className={cn(
                    'flex w-full flex-col rounded-md px-2.5 py-2 text-start transition',
                    focusRing,
                    o.key === by ? 'bg-navy text-white' : 'hover:bg-slate-50',
                  )}
                >
                  <span className="text-sm font-semibold">{o.label}</span>
                  <span className={cn('text-xs', o.key === by ? 'text-white/75' : 'text-slate-500')}>{o.hint}</span>
                </button>
              </li>
            ))}
          </ul>
          {suggestions && text.trim().length >= 2 && (
            <div className="border-t border-slate-100">
              <p className="px-3 pt-3 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                {loading ? 'Searching…' : hits && hits.length ? 'Matching products' : 'No product matches'}
              </p>
              {hits && hits.length > 0 && (
                <ul className="p-1.5">
                  {hits.map((p) => (
                    <li key={p.id}>
                      <button
                        type="button"
                        onClick={() => pick(p)}
                        className={cn('flex w-full items-start justify-between gap-3 rounded-md px-2.5 py-2 text-start hover:bg-slate-50', focusRing)}
                      >
                        <span className="min-w-0">
                          <span className="block truncate text-sm font-medium text-navy">{p.name}</span>
                          <span className="block truncate text-xs text-slate-500">
                            {[p.brand, p.sku ? `SKU ${p.sku}` : 'No SKU', p.vendor.displayName].filter(Boolean).join(' · ')}
                          </span>
                        </span>
                        <span className="shrink-0 text-end">
                          <span className="block font-mono text-xs font-semibold text-navy">{p.tuin}</span>
                          <span className={cn('block text-xs', p.stock > 0 ? 'text-slate-500' : 'text-red-700')}>
                            {p.stock > 0 ? `${p.stock} in stock` : 'Out of stock'} · {money(p.pricePaise)}
                          </span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
          <p className="border-t border-slate-100 px-3 py-2 text-xs text-slate-500">
            Enter to search · Esc to close · pick a product to see only that one
          </p>
        </div>
      )}
    </div>
  );
}

/** Product codes under a product name: brand, SKU and TUIN. */
export function ProductCodes({ brand, sku, tuin, seller }: { brand?: string | null; sku?: string | null; tuin?: string | null; seller?: string | null }) {
  return (
    <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs font-normal text-slate-500">
      {brand && <span>{brand}</span>}
      {seller && seller !== brand && <span>by {seller}</span>}
      <span>{sku ? `SKU ${sku}` : 'No SKU'}</span>
      {tuin && <span className="rounded bg-slate-100 px-1 font-mono text-[11px] text-navy">{tuin}</span>}
    </span>
  );
}
