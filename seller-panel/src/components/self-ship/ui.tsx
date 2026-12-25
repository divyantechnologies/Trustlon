'use client';

import { X } from 'lucide-react';
import { createContext, useCallback, useContext, useEffect, useState } from 'react';

/* Small building blocks for the self-ship pages, in the seller panel's own look. */

export const btn =
  'inline-flex min-h-11 items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-primary px-4 text-sm font-semibold text-on-primary transition hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-50';
export const btnSecondary =
  'inline-flex min-h-11 items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-border bg-surface px-4 text-sm font-semibold text-text transition hover:bg-primary-soft disabled:cursor-not-allowed disabled:opacity-50';
export const btnGhost =
  'inline-flex min-h-11 items-center justify-center gap-2 whitespace-nowrap rounded-xl px-3 text-sm font-semibold text-muted transition hover:bg-primary-soft hover:text-text';
export const input =
  'h-11 w-full rounded-xl border border-border bg-surface px-3 text-sm text-text outline-none transition placeholder:text-placeholder focus:border-focus focus:ring-4 focus:ring-focus/20';

export type Tone = 'neutral' | 'success' | 'warning' | 'danger' | 'info' | 'navy';
const TONES: Record<Tone, string> = {
  neutral: 'bg-neutral-soft text-muted',
  success: 'bg-success-soft text-success',
  warning: 'bg-warning-soft text-warning',
  danger: 'bg-error-soft text-error',
  info: 'bg-primary-soft text-primary',
  navy: 'bg-panel-deep text-on-panel',
};

export function Pill({ tone = 'neutral', children }: { tone?: Tone; children: React.ReactNode }) {
  return <span className={`inline-flex min-h-6 items-center whitespace-nowrap rounded-pill px-2.5 text-xs font-semibold ${TONES[tone]}`}>{children}</span>;
}

export function Card({ title, description, action, children, className = '' }: { title?: string; description?: string; action?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={`min-w-0 rounded-card border border-border bg-surface p-5 shadow-card sm:p-6 ${className}`}>
      {(title || action) && (
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            {title && <h2 className="font-heading text-lg font-semibold text-panel-deep">{title}</h2>}
            {description && <p className="mt-0.5 text-sm text-muted">{description}</p>}
          </div>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

export function Stat({ label, value, hint, alert = false, onClick }: { label: string; value: React.ReactNode; hint?: string; alert?: boolean; onClick?: () => void }) {
  const body = (
    <>
      <p className="text-sm text-muted">{label}</p>
      <p className={`mt-2 font-heading text-2xl font-semibold tabular-nums ${alert ? 'text-warning' : 'text-panel-deep'}`}>{value}</p>
      {hint && <p className="mt-0.5 text-xs text-muted">{hint}</p>}
    </>
  );
  const cls = 'min-w-0 rounded-card border border-border bg-surface p-4 text-left shadow-card';
  return onClick ? (
    <button type="button" onClick={onClick} className={`${cls} transition hover:border-primary`}>
      {body}
    </button>
  ) : (
    <article className={cls}>{body}</article>
  );
}

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: Array<{ key: T; label: string; count?: number }>; value: T; onChange: (key: T) => void }) {
  return (
    <div role="tablist" className="mb-4 flex gap-1 overflow-x-auto border-b border-border">
      {tabs.map((t) => (
        <button
          key={t.key}
          type="button"
          role="tab"
          aria-selected={t.key === value}
          onClick={() => onChange(t.key)}
          className={`-mb-px inline-flex shrink-0 items-center gap-2 border-b-2 px-3 text-sm ${t.key === value ? 'border-primary font-semibold text-panel-deep' : 'border-transparent text-muted hover:text-text'}`}
        >
          {t.label}
          {t.count !== undefined && (
            <span className={`rounded-pill px-1.5 text-[11px] ${t.key === value ? 'bg-primary text-on-primary' : 'bg-neutral-soft text-muted'}`}>{t.count}</span>
          )}
        </button>
      ))}
    </div>
  );
}

export interface Col<T> {
  key: string;
  header: string;
  cell: (row: T) => React.ReactNode;
  align?: 'end';
  className?: string;
}

/** A table on wide screens, cards on phones. */
export function Table<T>({ rows, cols, rowKey, onRow, empty }: { rows: T[]; cols: Array<Col<T>>; rowKey: (r: T) => string; onRow?: (r: T) => void; empty?: React.ReactNode }) {
  if (!rows.length) return <div className="rounded-card border border-dashed border-border-strong bg-surface p-8 text-center text-sm text-muted">{empty ?? 'Nothing here yet.'}</div>;
  return (
    <>
      <div className="hidden overflow-x-auto rounded-card border border-border bg-surface md:block">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-border bg-bg text-xs uppercase tracking-wide text-muted">
            <tr>
              {cols.map((c) => (
                <th key={c.key} scope="col" className={`px-4 py-3 font-semibold ${c.align === 'end' ? 'text-right' : ''} ${c.className ?? ''}`}>
                  {c.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.map((r) => (
              <tr key={rowKey(r)} onClick={onRow ? () => onRow(r) : undefined} className={`align-top ${onRow ? 'cursor-pointer hover:bg-primary-soft/60' : ''}`}>
                {cols.map((c) => (
                  <td key={c.key} className={`px-4 py-3 ${c.align === 'end' ? 'text-right' : ''} ${c.className ?? ''}`}>
                    {c.cell(r)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="grid gap-2 md:hidden">
        {rows.map((r) => (
          <li key={rowKey(r)}>
            <div
              role={onRow ? 'button' : undefined}
              tabIndex={onRow ? 0 : undefined}
              onClick={onRow ? () => onRow(r) : undefined}
              className="rounded-card border border-border bg-surface p-4"
            >
              <div className="font-semibold text-panel-deep">{cols[0].cell(r)}</div>
              <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
                {cols.slice(1).map((c) => (
                  <div key={c.key} className="min-w-0">
                    <dt className="text-muted">{c.header}</dt>
                    <dd className="text-text">{c.cell(r)}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="grid gap-1.5">
      <span className="text-sm font-semibold text-text">{label}</span>
      {children}
      {hint && <span className="text-xs text-muted">{hint}</span>}
    </label>
  );
}

export function KeyValues({ items, cols = 2 }: { items: Array<[string, React.ReactNode]>; cols?: 2 | 3 }) {
  return (
    <dl className={`grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2 ${cols === 3 ? 'lg:grid-cols-3' : ''}`}>
      {items.map(([k, v]) => (
        <div key={k} className="min-w-0">
          <dt className="text-xs text-muted">{k}</dt>
          <dd className="mt-0.5 break-words text-text">{v ?? '—'}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Modal({ open, title, onClose, children, wide = false }: { open: boolean; title: string; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[70] grid place-items-center p-4" role="dialog" aria-modal="true" aria-label={title}>
      <button type="button" aria-label="Close" className="absolute inset-0 bg-panel-deep/50" onClick={onClose} />
      <div className={`relative max-h-[90vh] w-full overflow-y-auto rounded-card bg-surface p-6 shadow-card ${wide ? 'max-w-2xl' : 'max-w-lg'}`}>
        <div className="mb-4 flex items-start justify-between gap-3">
          <h2 className="font-heading text-lg font-semibold text-panel-deep">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="grid size-9 place-items-center rounded-lg text-muted hover:bg-primary-soft">
            <X size={18} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

/* Messages after an action */

type Note = { id: number; text: string; tone: 'success' | 'error' };
const NoticeContext = createContext<(text: string, tone?: 'success' | 'error') => void>(() => undefined);

export function NoticeProvider({ children }: { children: React.ReactNode }) {
  const [notes, setNotes] = useState<Note[]>([]);
  const push = useCallback((text: string, tone: 'success' | 'error' = 'success') => {
    const id = Date.now() + Math.random();
    setNotes((n) => [...n, { id, text, tone }]);
    window.setTimeout(() => setNotes((n) => n.filter((x) => x.id !== id)), 4500);
  }, []);
  return (
    <NoticeContext.Provider value={push}>
      {children}
      <div aria-live="polite" className="fixed bottom-4 right-4 z-[80] grid w-[min(24rem,calc(100vw-2rem))] gap-2">
        {notes.map((n) => (
          <div key={n.id} role="status" className={`rounded-xl border px-4 py-3 text-sm shadow-card ${n.tone === 'success' ? 'border-success bg-success-soft text-success' : 'border-error bg-error-soft text-error'}`}>
            {n.text}
          </div>
        ))}
      </div>
    </NoticeContext.Provider>
  );
}

/** Runs an action and shows how it went. */
export function useRun() {
  const notify = useContext(NoticeContext);
  return useCallback(
    async function run<T>(action: () => Promise<T>, success?: string): Promise<T | undefined> {
      try {
        const r = await action();
        if (success) notify(success);
        return r;
      } catch (e) {
        notify(e instanceof Error ? e.message : 'That didn’t work. Please try again.', 'error');
        return undefined;
      }
    },
    [notify],
  );
}
