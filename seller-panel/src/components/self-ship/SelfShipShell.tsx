'use client';
/* eslint-disable react-hooks/set-state-in-effect */

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { LogOut, PackageCheck, Store } from 'lucide-react';
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { api, ApiError, refreshSession, signIn, signOut } from '@/lib/seller-api';
import type { SelfShipSummary, SellerStore } from '@/lib/self-ship';
import { btn, btnGhost, Field, input, NoticeProvider } from './ui';

/** Loads a seller API path and keeps it fresh; pass null to wait. */
export function useLoad<T>(path: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(Boolean(path));
  const latest = useRef(0);
  const reload = useCallback(async () => {
    if (!path) return;
    const n = ++latest.current;
    setLoading(true);
    try {
      const r = await api<T>(path);
      if (n === latest.current) {
        setData(r);
        setError(null);
      }
    } catch (e) {
      if (n === latest.current) setError(e instanceof Error ? e.message : 'Could not load');
    } finally {
      if (n === latest.current) setLoading(false);
    }
  }, [path]);
  useEffect(() => {
    void reload();
  }, [reload]);
  return { data, error, loading, reload, setData };
}

interface Seller {
  stores: SellerStore[];
  /** The store being shown; '' means all of them. */
  vendorId: string;
  setVendorId: (id: string) => void;
  summary: SelfShipSummary | null;
  refreshSummary: () => void;
}

const SellerContext = createContext<Seller | null>(null);
export const useSeller = () => {
  const s = useContext(SellerContext);
  if (!s) throw new Error('useSeller outside SelfShipShell');
  return s;
};

const STORE_KEY = 'trustlon.seller.store';

const TABS = [
  { href: '/dashboard/self-ship/orders', label: 'Orders' },
  { href: '/dashboard/self-ship/products', label: 'Products and stock' },
  { href: '/dashboard/self-ship/performance', label: 'Performance' },
  { href: '/dashboard/self-ship/settings', label: 'Settings' },
  { href: '/dashboard/self-ship/guide', label: 'How it works' },
];

/**
 * Frame for the self-ship pages: signs the seller in to Trustlon (their real account), picks the
 * store and shows the section tabs.
 */
export function SelfShipShell({ children, title, description, hideTabs = false }: { children: React.ReactNode; title?: string; description?: string; hideTabs?: boolean }) {
  const pathname = usePathname();
  const [status, setStatus] = useState<'loading' | 'guest' | 'ready'>('loading');
  const [me, setMe] = useState<{ stores: SellerStore[]; summary: SelfShipSummary | null } | null>(null);
  const [vendorId, setVendor] = useState('');

  const loadMe = useCallback(async (store: string) => {
    try {
      const r = await api<{ stores: SellerStore[]; summary: SelfShipSummary | null }>(`/seller/self-ship/me${store ? `?vendorId=${store}` : ''}`);
      setMe(r);
      setStatus('ready');
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) setStatus('guest');
      else if (e instanceof ApiError && e.status === 403 && store) {
        // The saved store is not this account's any more.
        localStorage.removeItem(STORE_KEY);
        setVendor('');
        void loadMe('');
      } else setStatus('guest');
    }
  }, []);

  useEffect(() => {
    const saved = localStorage.getItem(STORE_KEY) ?? '';
    setVendor(saved);
    void refreshSession().then((t) => (t ? loadMe(saved) : setStatus('guest')));
  }, [loadMe]);

  const setVendorId = (id: string) => {
    setVendor(id);
    if (id) localStorage.setItem(STORE_KEY, id);
    else localStorage.removeItem(STORE_KEY);
    void loadMe(id);
  };

  if (status === 'loading') return <p className="py-16 text-center text-sm text-muted">Loading self-ship…</p>;
  if (status === 'guest') return <SignIn onDone={() => void loadMe(vendorId)} />;
  if (!me?.stores.length)
    return (
      <section className="mx-auto max-w-lg rounded-card border border-border bg-surface p-8 text-center shadow-card">
        <Store className="mx-auto text-primary" aria-hidden />
        <h1 className="mt-4 font-heading text-xl font-semibold text-panel-deep">No store on this account</h1>
        <p className="mt-2 text-sm text-muted">Self-ship works for accounts that own a seller store on Trustlon. Sign in with your store owner account, or ask Trustlon to link your store.</p>
        <button type="button" className={`${btnGhost} mt-4`} onClick={() => void signOut().then(() => setStatus('guest'))}>
          Use another account
        </button>
      </section>
    );

  const active = TABS.find((t) => pathname === t.href || pathname.startsWith(`${t.href}/`))?.href ?? TABS[0].href;
  return (
    <NoticeProvider>
      <SellerContext.Provider value={{ stores: me.stores, vendorId, setVendorId, summary: me.summary, refreshSummary: () => void loadMe(vendorId) }}>
        <div className="mb-6 flex flex-col gap-4 border-b border-border pb-5 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0">
            <p className="flex items-center gap-2 text-sm font-semibold text-primary">
              <PackageCheck size={16} aria-hidden /> Self-ship
            </p>
            <h1 className="mt-1 font-heading text-2xl font-semibold tracking-tight text-panel-deep sm:text-3xl">{title ?? 'Self-ship'}</h1>
            {description && <p className="mt-2 max-w-2xl text-sm text-muted">{description}</p>}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {me.stores.length > 1 && (
              <label className="flex items-center gap-2 text-sm text-muted">
                Store
                <select value={vendorId} onChange={(e) => setVendorId(e.target.value)} className={`${input} w-56`}>
                  <option value="">All my stores</option>
                  {me.stores.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.displayName}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <button type="button" className={btnGhost} onClick={() => void signOut().then(() => setStatus('guest'))}>
              <LogOut size={16} aria-hidden /> Sign out
            </button>
          </div>
        </div>
        {me.stores.some((s) => !s.selfShip) && (
          <p className="mb-4 rounded-xl border border-warning bg-warning-soft px-4 py-3 text-sm text-warning">
            Self-ship is off for {me.stores.filter((s) => !s.selfShip).map((s) => s.displayName).join(', ')}: new orders there go to a Trustlon warehouse. Ask Trustlon to switch it on.
          </p>
        )}
        {!hideTabs && (
          <nav aria-label="Self-ship" className="mb-6 flex gap-1 overflow-x-auto rounded-xl border border-border bg-surface p-1">
            {TABS.map((t) => (
              <Link
                key={t.href}
                href={t.href}
                aria-current={active === t.href ? 'page' : undefined}
                className={`inline-flex shrink-0 items-center rounded-lg px-3 text-sm ${active === t.href ? 'bg-primary font-semibold text-on-primary' : 'text-muted hover:bg-primary-soft hover:text-text'}`}
              >
                {t.label}
              </Link>
            ))}
          </nav>
        )}
        {children}
      </SellerContext.Provider>
    </NoticeProvider>
  );
}

function SignIn({ onDone }: { onDone: () => void }) {
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <section className="mx-auto max-w-md rounded-card border border-border bg-surface p-8 shadow-card">
      <p className="flex items-center gap-2 text-sm font-semibold text-primary">
        <PackageCheck size={16} aria-hidden /> Self-ship
      </p>
      <h1 className="mt-2 font-heading text-2xl font-semibold text-panel-deep">Sign in to ship your orders</h1>
      <p className="mt-2 text-sm text-muted">Use the Trustlon account that owns your store: the same email or mobile and password you use on Trustlon.</p>
      <form
        className="mt-6 grid gap-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError('');
          try {
            await signIn(identifier.trim(), password);
            setPassword('');
            onDone();
          } catch (err) {
            setError(err instanceof Error ? err.message : 'Could not sign in');
          } finally {
            setBusy(false);
          }
        }}
      >
        <Field label="Email or mobile">
          <input className={input} value={identifier} autoComplete="username" onChange={(e) => setIdentifier(e.target.value)} />
        </Field>
        <Field label="Password">
          <input className={input} type="password" value={password} autoComplete="current-password" onChange={(e) => setPassword(e.target.value)} />
        </Field>
        {error && (
          <p role="alert" className="rounded-xl bg-error-soft px-3 py-2 text-sm text-error">
            {error}
          </p>
        )}
        <button type="submit" className={btn} disabled={busy || !identifier.trim() || !password}>
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
    </section>
  );
}
