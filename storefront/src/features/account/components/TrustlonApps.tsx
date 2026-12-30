'use client';

import { trustlonAppLink, trustlonAppsFor } from '@trustlon/shared/constants';
import { cn, focusRing } from '@/design-system';
import { useAuth } from '@/features/auth';
import { Panel } from './ui';

/** The panels this account can open (admin, seller, support, logistics), one click each. */
export function TrustlonAppsPanel() {
  const auth = useAuth();
  const apps = trustlonAppsFor(auth.user?.role).filter((app) => app.key !== 'storefront');
  if (!apps.length) return null;
  return (
    <Panel title="Your Trustlon apps">
      <p className="mb-3 text-sm text-slate-500">Your work panels. Each opens in a new tab and may ask you to sign in once.</p>
      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {apps.map((app) => (
          <li key={app.key}>
            <a
              href={trustlonAppLink(app)}
              target="_blank"
              rel="noopener noreferrer"
              className={cn(
                'flex h-full flex-col rounded-lg border border-slate-200 p-4 hover:border-teal hover:bg-teal-50/40',
                focusRing,
              )}
            >
              <span className="text-sm font-semibold text-navy">{app.name} ↗</span>
              <span className="mt-0.5 text-xs text-slate-500">{app.description}</span>
            </a>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

/** Links for the header account menu. */
export function TrustlonAppsMenu({ onPick }: { onPick: () => void }) {
  const auth = useAuth();
  if (auth.status !== 'authenticated') return null;
  const apps = trustlonAppsFor(auth.user?.role).filter((app) => app.key !== 'storefront');
  if (!apps.length) return null;
  return (
    <div className="border-t border-slate-100 pt-2">
      <p className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500">Your apps</p>
      {apps.map((app) => (
        <a
          key={app.key}
          href={trustlonAppLink(app)}
          target="_blank"
          rel="noopener noreferrer"
          onClick={onPick}
          className="block rounded-lg px-3 py-2.5 text-sm hover:bg-navy-50"
        >
          {app.name} ↗
        </a>
      ))}
    </div>
  );
}
