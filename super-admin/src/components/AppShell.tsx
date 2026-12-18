'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { focusRing } from '@/design-system';
import { cn } from '@/design-system/utils/cn';
import { useAuth } from '@/features/auth/auth-provider';
import type { Permission } from '@/features/auth/api';
import { apiFetch } from '@/lib/http';
import { humanize } from '@/lib/format';
import { BrandLogo } from './BrandLogo';
import { NAV } from './nav';
import { NavIcon } from './NavIcon';
import { Loading, useToast } from './ui';

/** The nav address a page belongs to: the longest matching item (partner pages count as partners). */
function activeHref(pathname: string): string {
  if (pathname.startsWith('/vendors')) return '/organizations/partners';
  let best = '';
  for (const section of NAV)
    for (const item of section.items) {
      const match =
        item.href === '/'
          ? pathname === '/'
          : pathname === item.href || pathname.startsWith(`${item.href}/`);
      if (match && item.href.length > best.length) best = item.href;
    }
  return best;
}

/** Full sidebar: every group with its icon and the names of its pages. */
function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  const { can } = useAuth();
  const current = activeHref(pathname);
  return (
    <nav aria-label="Super Admin sections" className="space-y-4 px-3 py-4">
      {NAV.map((section) => {
        const items = section.items.filter((item) => can(item.permission));
        if (!items.length) return null;
        return (
          <div key={section.group || 'home'} id={groupId(section.group)}>
            {section.group && (
              <p className="mb-1 flex items-center gap-2.5 px-3 text-[11px] font-semibold uppercase tracking-wider text-white/50">
                <NavIcon name={section.icon} className="h-4 w-4 shrink-0" />
                <span className="truncate">{section.group}</span>
              </p>
            )}
            <ul className="space-y-0.5">
              {items.map((item) => {
                const active = item.href === current;
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      onClick={onNavigate}
                      aria-current={active ? 'page' : undefined}
                      className={cn(
                        'flex min-h-9 items-center gap-2.5 rounded-lg py-1.5 pe-3 text-sm transition',
                        section.group ? 'ps-9' : 'ps-3',
                        'focus:outline-none focus-visible:ring-2 focus-visible:ring-logo-accent',
                        active
                          ? 'bg-white/15 font-semibold text-white'
                          : 'text-white/75 hover:bg-white/10 hover:text-white',
                      )}
                    >
                      {!section.group && (
                        <NavIcon name={section.icon} className="-ms-0.5 h-5 w-5 shrink-0" />
                      )}
                      <span className="min-w-0 flex-1">{item.label}</span>
                      {item.soon && (
                        <span className="shrink-0 rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-medium text-white/60">
                          Soon
                        </span>
                      )}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </nav>
  );
}

const groupId = (group: string) => `nav-${group.toLowerCase().replace(/[^a-z]+/g, '-') || 'home'}`;

/** Compact sidebar: one icon per group. Choosing one opens the full sidebar at that group. */
function IconRail({ onOpen }: { onOpen: (group: string) => void }) {
  const pathname = usePathname();
  const { can } = useAuth();
  const current = activeHref(pathname);
  return (
    <nav aria-label="Super Admin sections" className="flex flex-col items-center gap-1 py-4">
      {NAV.map((section) => {
        const items = section.items.filter((item) => can(item.permission));
        if (!items.length) return null;
        const active = items.some((item) => item.href === current);
        const label = section.group || items[0].label;
        const className = cn(
          'flex h-10 w-10 items-center justify-center rounded-lg transition',
          'focus:outline-none focus-visible:ring-2 focus-visible:ring-logo-accent',
          active ? 'bg-white/15 text-white' : 'text-white/70 hover:bg-white/10 hover:text-white',
        );
        return section.group ? (
          <button
            key={section.group}
            type="button"
            title={label}
            aria-label={label}
            aria-current={active ? 'true' : undefined}
            onClick={() => onOpen(section.group)}
            className={className}
          >
            <NavIcon name={section.icon} />
          </button>
        ) : (
          <Link
            key="home"
            href={items[0].href}
            title={label}
            aria-label={label}
            aria-current={active ? 'page' : undefined}
            className={className}
          >
            <NavIcon name={section.icon} />
          </Link>
        );
      })}
    </nav>
  );
}

/** Header search: jump to an organization by its Trustlon ID. */
function TrustlonIdLookup() {
  const router = useRouter();
  const notify = useToast();
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <form
      role="search"
      className="hidden md:block"
      onSubmit={async (event) => {
        event.preventDefault();
        const id = value.replace(/[\s-]/g, '').toUpperCase();
        if (!id) return;
        setBusy(true);
        try {
          const org = await apiFetch<{ id: string }>(
            `/admin/organizations/lookup?trustlonId=${encodeURIComponent(id)}`,
          );
          setValue('');
          router.push(`/organizations/${org.id}`);
        } catch (error) {
          notify(error instanceof Error ? error.message : 'Not found', 'error');
        } finally {
          setBusy(false);
        }
      }}
    >
      <label className="sr-only" htmlFor="trustlon-id-lookup">
        Find by Trustlon ID
      </label>
      <input
        id="trustlon-id-lookup"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder="Find by Trustlon ID"
        maxLength={14}
        autoComplete="off"
        disabled={busy}
        className={cn(
          'h-9 w-48 rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm text-navy placeholder:text-slate-400',
          focusRing,
        )}
      />
    </form>
  );
}

/** Frame for every signed-in page: sidebar (drawer on phones), top bar and the page. */
export function AppShell({ children }: { children: React.ReactNode }) {
  const { status, profile, logout, can } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  // Desktop sidebar: full on the overview, icons only once a section is open (hover to peek).
  const [pinned, setPinned] = useState(true);
  const [peek, setPeek] = useState(false);
  const wide = pinned || peek;

  useEffect(() => {
    setPinned(pathname === '/');
    setPeek(false);
  }, [pathname]);

  const openGroup = (group: string) => {
    setPinned(true);
    requestAnimationFrame(() =>
      document.getElementById(groupId(group))?.scrollIntoView({ block: 'start' }),
    );
  };

  useEffect(() => {
    if (status === 'guest')
      router.replace(
        `/login${pathname && pathname !== '/' ? `?next=${encodeURIComponent(pathname)}` : ''}`,
      );
  }, [status, pathname, router]);

  useEffect(() => setOpen(false), [pathname]);

  useEffect(() => {
    if (!open) return;
    const close = (event: KeyboardEvent) => event.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [open]);

  if (status !== 'authenticated' || !profile) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-cream">
        <Loading label={status === 'guest' ? 'Redirecting to sign in…' : 'Loading…'} />
      </div>
    );
  }

  const storefront = process.env.NEXT_PUBLIC_STOREFRONT_URL || 'http://localhost:3000';

  return (
    <div className="min-h-dvh bg-cream">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:start-2 focus:top-2 focus:z-[70] focus:rounded-lg focus:bg-white focus:px-3 focus:py-2"
      >
        Skip to content
      </a>
      {/* Desktop sidebar: full width, or an icon rail that opens on hover */}
      <aside
        onMouseEnter={() => !pinned && setPeek(true)}
        onMouseLeave={() => setPeek(false)}
        className={cn(
          'fixed inset-y-0 start-0 z-40 hidden flex-col bg-navy transition-[width] duration-200 lg:flex',
          wide ? 'w-64' : 'w-16',
          peek && !pinned && 'shadow-2xl',
        )}
      >
        <div
          className={cn(
            'flex h-14 shrink-0 items-center border-b border-white/10',
            wide ? 'justify-between gap-2 px-4' : 'justify-center',
          )}
        >
          {wide && (
            <span className="flex min-w-0 items-center gap-2">
              <BrandLogo inverted />
              <span className="whitespace-nowrap rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-semibold text-white">
                Super Admin
              </span>
            </span>
          )}
          <button
            type="button"
            onClick={() => {
              setPinned(!pinned);
              setPeek(false);
            }}
            aria-label={pinned ? 'Show icons only' : 'Show full menu'}
            title={pinned ? 'Show icons only' : 'Show full menu'}
            aria-expanded={pinned}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-white/80 hover:bg-white/10 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-logo-accent"
          >
            <NavIcon name={pinned ? 'collapse' : wide ? 'expand' : 'menu'} />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
          {wide ? <Sidebar /> : <IconRail onOpen={openGroup} />}
        </div>
      </aside>

      {/* Phone and tablet drawer */}
      {open && (
        <div
          className="fixed inset-0 z-50 lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Menu"
        >
          <button
            type="button"
            aria-label="Close menu"
            className="absolute inset-0 bg-navy/60"
            onClick={() => setOpen(false)}
          />
          <aside className="absolute inset-y-0 start-0 w-72 max-w-[85vw] overflow-y-auto bg-navy shadow-xl">
            <div className="flex h-14 items-center justify-between border-b border-white/10 px-4">
              <BrandLogo inverted />
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close menu"
                className="flex h-10 w-10 items-center justify-center rounded-lg text-2xl text-white hover:bg-white/10"
              >
                ×
              </button>
            </div>
            <Sidebar onNavigate={() => setOpen(false)} />
          </aside>
        </div>
      )}

      <div
        className={cn(
          'min-w-0 transition-[padding] duration-200',
          pinned ? 'lg:ps-64' : 'lg:ps-16',
        )}
      >
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-slate-200 bg-white/95 px-4 backdrop-blur sm:px-6">
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setOpen(true)}
              aria-label="Open menu"
              aria-expanded={open}
              className={cn(
                'flex h-10 w-10 items-center justify-center rounded-lg text-navy hover:bg-slate-100 lg:hidden',
                focusRing,
              )}
            >
              <svg
                aria-hidden
                viewBox="0 0 24 24"
                className="h-5 w-5"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
              >
                <path d="M4 7h16M4 12h16M4 17h16" strokeLinecap="round" />
              </svg>
            </button>
            <div className="lg:hidden">
              <BrandLogo />
            </div>
          </div>
          <div className="flex items-center gap-1 text-sm sm:gap-2">
            {can('vendors:view') && <TrustlonIdLookup />}
            <a
              href={storefront}
              target="_blank"
              rel="noopener noreferrer"
              className={cn(
                'hidden rounded-lg px-2 py-1.5 text-teal-600 hover:underline sm:inline',
                focusRing,
              )}
            >
              View store
            </a>
            <Link
              href="/account"
              className={cn(
                'flex min-w-0 items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-slate-100',
                focusRing,
              )}
            >
              <span
                aria-hidden
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-navy-50 text-xs font-semibold text-navy"
              >
                {profile.user.fullName
                  .split(' ')
                  .map((p) => p[0])
                  .slice(0, 2)
                  .join('')}
              </span>
              <span className="hidden min-w-0 text-start leading-tight md:block">
                <span className="block truncate font-medium text-navy">
                  {profile.user.fullName}
                </span>
                <span className="block text-xs text-slate-500">{humanize(profile.user.role)}</span>
              </span>
            </Link>
            <button
              type="button"
              onClick={() => void logout().then(() => router.replace('/login'))}
              className={cn('rounded-lg px-2 py-1.5 text-slate-600 hover:bg-slate-100', focusRing)}
            >
              Sign out
            </button>
          </div>
        </header>
        <main id="main" className="mx-auto max-w-7xl px-4 py-5 sm:px-6 sm:py-6 lg:px-8">
          {children}
        </main>
      </div>
    </div>
  );
}

/** Shown in place of a page the signed-in role can't open, with links to what it can. */
export function Forbidden() {
  const { can } = useAuth();
  const allowed = NAV.flatMap((s) => s.items).filter((item) => !item.soon && can(item.permission));
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-8 text-center">
      <h1 className="text-lg font-semibold text-navy">This page isn’t part of your role</h1>
      <p className="mt-1 text-slate-600">Ask a Super Admin if you need access.</p>
      {allowed.length > 0 && (
        <ul className="mt-4 flex flex-wrap justify-center gap-2">
          {allowed.slice(0, 6).map((item) => (
            <li key={item.href}>
              <Link
                href={item.href}
                className={cn(
                  'inline-flex h-9 items-center rounded-lg border border-slate-300 px-3 text-sm text-navy hover:bg-slate-50',
                  focusRing,
                )}
              >
                {item.label}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Renders the page only when the role has the permission. */
export function RequirePermission({
  permission,
  children,
}: {
  permission: Permission;
  children: React.ReactNode;
}) {
  const { can } = useAuth();
  return can(permission) ? <>{children}</> : <Forbidden />;
}
