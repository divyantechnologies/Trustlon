'use client';

import { ChevronDown, Search, X } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { api, qs, rupees } from '@/lib/seller-api';
import type { SellerProduct, SellerProducts } from '@/lib/self-ship';

export type SearchBy = 'all' | 'title' | 'id' | 'brand' | 'sku' | 'tuin';

export const SEARCH_BY: Array<{ key: SearchBy; label: string; hint: string; example: string }> = [
  { key: 'all', label: 'All fields', hint: 'Title, brand, SKU and TUIN together', example: 'towel' },
  { key: 'title', label: 'Title', hint: 'Product name, any part of it', example: 'Bath towel' },
  { key: 'id', label: 'Product ID', hint: 'The full product ID', example: '3f2a…' },
  { key: 'brand', label: 'Brand', hint: 'Brand name, any part of it', example: 'HomeNest' },
  { key: 'sku', label: 'SKU', hint: 'Your own product code', example: 'HN-TWL-4' },
  { key: 'tuin', label: 'TUIN', hint: 'Trustlon Unique ID: TU + 8 characters', example: 'TU7K3M9Q2X' },
];

/**
 * Search box for your products. Click it to choose what to search by (all fields, title, product
 * ID, brand, SKU, TUIN); matching products show while you type.
 */
export function ProductSearch({
  value,
  by,
  onChange,
  vendorId,
  placeholder,
}: {
  value: string;
  by: SearchBy;
  onChange: (next: { q: string; by: SearchBy }) => void;
  vendorId?: string;
  placeholder?: string;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(value);
  const [hits, setHits] = useState<SellerProduct[] | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const listId = useId();
  const current = SEARCH_BY.find((o) => o.key === by) ?? SEARCH_BY[0];

  useEffect(() => setText(value), [value]);
  useEffect(() => {
    if (text === value) return;
    const t = window.setTimeout(() => onChange({ q: text, by }), 350);
    return () => window.clearTimeout(t);
  }, [text, value, by, onChange]);
  useEffect(() => {
    if (!open || text.trim().length < 2) {
      setHits(null);
      return;
    }
    let alive = true;
    const t = window.setTimeout(() => {
      api<SellerProducts>(`/seller/self-ship/products${qs({ q: text.trim(), by, vendorId, pageSize: 6 })}`)
        .then((r) => alive && setHits(r.items))
        .catch(() => alive && setHits([]));
    }, 250);
    return () => {
      alive = false;
      window.clearTimeout(t);
    };
  }, [open, text, by, vendorId]);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => box.current && !box.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  return (
    <div ref={box} className="relative min-w-0 flex-1">
      <div className="flex min-h-11 items-center rounded-xl border border-border bg-surface focus-within:border-focus focus-within:ring-4 focus-within:ring-focus/20">
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          aria-controls={listId}
          className="ml-1 inline-flex min-h-9 shrink-0 items-center gap-1 rounded-lg bg-primary-soft px-2.5 text-xs font-semibold text-primary"
          style={{ minHeight: '2.25rem' }}
        >
          {current.label} <ChevronDown size={14} aria-hidden />
        </button>
        <Search size={16} className="ml-2 shrink-0 text-placeholder" aria-hidden />
        <input
          ref={field}
          type="search"
          value={text}
          aria-label={`Search by ${current.label}`}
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
          className="h-10 min-w-0 flex-1 bg-transparent px-2 text-sm text-text outline-none placeholder:text-placeholder focus:ring-0 [&::-webkit-search-cancel-button]:appearance-none"
          style={{ minHeight: '2.5rem' }}
        />
        {text && (
          <button
            type="button"
            aria-label="Clear search"
            onClick={() => {
              setText('');
              onChange({ q: '', by });
            }}
            className="mr-1 grid size-9 shrink-0 place-items-center rounded-lg text-muted hover:bg-primary-soft"
            style={{ minHeight: '2.25rem' }}
          >
            <X size={16} />
          </button>
        )}
      </div>
      {open && (
        <div id={listId} className="absolute inset-x-0 top-[3.25rem] z-40 max-h-[70vh] overflow-y-auto rounded-xl border border-border bg-surface shadow-card sm:min-w-[26rem]">
          <p className="px-3 pt-3 text-[11px] font-semibold uppercase tracking-wider text-muted">Search by</p>
          <ul role="listbox" aria-label="Search by" className="grid gap-0.5 p-1.5 sm:grid-cols-2">
            {SEARCH_BY.map((o) => (
              <li key={o.key}>
                <button
                  type="button"
                  role="option"
                  aria-selected={o.key === by}
                  onClick={() => {
                    onChange({ q: text, by: o.key });
                    field.current?.focus();
                  }}
                  className={`flex w-full flex-col items-start rounded-lg px-2.5 py-2 text-left ${o.key === by ? 'bg-primary text-on-primary' : 'hover:bg-primary-soft'}`}
                >
                  <span className="text-sm font-semibold">{o.label}</span>
                  <span className={`text-xs ${o.key === by ? 'opacity-80' : 'text-muted'}`}>{o.hint}</span>
                </button>
              </li>
            ))}
          </ul>
          {text.trim().length >= 2 && (
            <div className="border-t border-border">
              <p className="px-3 pt-3 text-[11px] font-semibold uppercase tracking-wider text-muted">
                {hits === null ? 'Searching…' : hits.length ? 'Your matching products' : 'No product matches'}
              </p>
              {hits && hits.length > 0 && (
                <ul className="p-1.5">
                  {hits.map((p) => (
                    <li key={p.id}>
                      <button
                        type="button"
                        onClick={() => {
                          setOpen(false);
                          setText(p.tuin);
                          onChange({ q: p.tuin, by: 'tuin' });
                        }}
                        className="flex w-full items-start justify-between gap-3 rounded-lg px-2.5 py-2 text-left hover:bg-primary-soft"
                      >
                        <span className="min-w-0">
                          <span className="block truncate text-sm font-semibold text-text">{p.name}</span>
                          <span className="block truncate text-xs text-muted">{[p.brand, p.sku ? `SKU ${p.sku}` : 'No SKU'].filter(Boolean).join(' · ')}</span>
                        </span>
                        <span className="shrink-0 text-right">
                          <span className="block font-mono text-xs font-semibold text-panel-deep">{p.tuin}</span>
                          <span className={`block text-xs ${p.stock > 0 ? 'text-muted' : 'text-error'}`}>
                            {p.stock > 0 ? `${p.stock} in stock` : 'Out of stock'} · {rupees(p.pricePaise)}
                          </span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
          <p className="border-t border-border px-3 py-2 text-xs text-muted">Enter to search · Esc to close</p>
        </div>
      )}
    </div>
  );
}
