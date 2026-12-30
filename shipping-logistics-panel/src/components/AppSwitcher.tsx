'use client';

import { useEffect, useRef, useState } from 'react';
import { trustlonAppLink, trustlonAppsFor, type TrustlonAppKey } from '@trustlon/shared/constants';
import { focusRing } from '@/design-system';
import { cn } from '@/design-system/utils/cn';

/** "Apps" menu in the top bar: every Trustlon app this person can open, one click away. */
export function AppSwitcher({ current, role }: { current: TrustlonAppKey; role: string }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const apps = trustlonAppsFor(role);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => box.current && !box.current.contains(e.target as Node) && setOpen(false);
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', close);
    window.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('mousedown', close);
      window.removeEventListener('keydown', key);
    };
  }, [open]);
  return (
    <div ref={box} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="menu"
        className={cn('flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-sm font-medium text-navy hover:bg-slate-100', focusRing)}
      >
        <svg aria-hidden viewBox="0 0 20 20" className="h-4 w-4" fill="currentColor">
          <rect x="2" y="2" width="6" height="6" rx="1.5" />
          <rect x="12" y="2" width="6" height="6" rx="1.5" />
          <rect x="2" y="12" width="6" height="6" rx="1.5" />
          <rect x="12" y="12" width="6" height="6" rx="1.5" />
        </svg>
        <span className="hidden sm:inline">Apps</span>
      </button>
      {open && (
        <div role="menu" className="absolute end-0 top-full z-50 mt-2 w-72 rounded-lg border border-slate-200 bg-white p-2 shadow-xl">
          <p className="px-2 pb-1 pt-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500">Trustlon apps</p>
          {apps.map((app) =>
            app.key === current ? (
              <div key={app.key} className="flex items-start gap-2 rounded-md bg-navy-50 px-2.5 py-2">
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-navy">{app.name}</span>
                  <span className="block text-xs text-slate-500">You are here</span>
                </span>
              </div>
            ) : (
              <a
                key={app.key}
                role="menuitem"
                href={trustlonAppLink(app)}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => setOpen(false)}
                className={cn('flex items-start gap-2 rounded-md px-2.5 py-2 hover:bg-slate-50', focusRing)}
              >
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-navy">{app.name} ↗</span>
                  <span className="block text-xs text-slate-500">{app.description}</span>
                </span>
              </a>
            ),
          )}
          <p className="border-t border-slate-100 px-2 pt-2 text-xs text-slate-500">Each app opens in a new tab and may ask you to sign in once.</p>
        </div>
      )}
    </div>
  );
}
