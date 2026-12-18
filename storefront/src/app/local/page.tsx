import { Suspense } from 'react';
import type { Metadata } from 'next';
import { LocalPage } from '@/features/local/LocalPage';

export const metadata: Metadata = { title: 'Local dealers' };

export default function Page() {
  return (
    <Suspense
      fallback={
        <p role="status" className="p-6 text-slate-500">
          Loading local dealers…
        </p>
      }
    >
      <LocalPage />
    </Suspense>
  );
}
