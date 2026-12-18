'use client';

import { useState } from 'react';
import { cn } from '@/design-system/utils/cn';

/** A Trustlon ID with a copy button, e.g. on an organization's profile. */
export function TrustlonId({
  value,
  className,
}: {
  value: string | null | undefined;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);
  if (!value) return null;
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white py-0.5 pe-1 ps-2.5 text-xs',
        className,
      )}
    >
      <span className="text-slate-500">Trustlon ID</span>
      <span className="font-mono font-semibold text-navy">{value}</span>
      <button
        type="button"
        className="rounded-full px-1.5 py-0.5 text-teal-600 hover:bg-teal-50"
        aria-label={`Copy Trustlon ID ${value}`}
        onClick={() => {
          void navigator.clipboard?.writeText(value).then(() => {
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1500);
          });
        }}
      >
        {copied ? 'Copied' : 'Copy'}
      </button>
    </span>
  );
}
