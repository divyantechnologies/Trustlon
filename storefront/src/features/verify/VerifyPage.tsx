'use client';

import { useState } from 'react';
import { HomeFooter } from '@/features/home/components/HomeFooter';
import { HomeHeader } from '@/features/home/components/HomeHeader';
import { ApiError, apiFetch, apiUpload } from '@/lib/http';

interface ScanResult {
  code: string;
  result: 'GENUINE' | 'UNKNOWN_CODE' | 'DUPLICATE' | 'RECALLED' | 'REVOKED_KEY';
  genuine: boolean;
  message: string;
  brand: { name: string; trustlonId: string } | null;
  product: { name: string | null; batch: string | null } | null;
  firstScannedAt: string | null;
  recall: { title: string; reason: string } | null;
}

const field =
  'block w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-navy outline-none focus:border-teal-600 focus:ring-4 focus:ring-teal-600/15';

/** Verify a product (Storefront): check the printed code, and report a product that looks fake. */
export function VerifyPage() {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<ScanResult | null>(null);
  const [reporting, setReporting] = useState(false);
  const [reported, setReported] = useState<string | null>(null);

  return (
    <>
      <HomeHeader />
      <main className="mx-auto min-h-[60vh] max-w-xl space-y-6 px-4 py-10 sm:px-6">
        <header>
          <h1 className="text-2xl font-semibold text-navy">Verify a product</h1>
          <p className="mt-2 text-sm text-slate-600">
            Enter the code printed under the QR or on the label to check the product is genuine.
          </p>
        </header>
        <form
          className="flex flex-col gap-2 sm:flex-row"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError('');
            setResult(null);
            setReported(null);
            try {
              setResult(
                await apiFetch<ScanResult>('/authenticity/scan', {
                  method: 'POST',
                  body: { code: code.trim().toUpperCase() },
                }),
              );
            } catch (err) {
              setError(err instanceof Error ? err.message : 'That didn’t work. Please try again.');
            } finally {
              setBusy(false);
            }
          }}
        >
          <label className="sr-only" htmlFor="verify-code">
            Product code
          </label>
          <input
            id="verify-code"
            className={`${field} flex-1 font-mono uppercase`}
            placeholder="e.g. TLB-7F3K-92QD"
            value={code}
            maxLength={64}
            autoComplete="off"
            onChange={(e) => setCode(e.target.value)}
          />
          <button
            type="submit"
            disabled={busy || code.trim().length < 6}
            className="inline-flex min-h-11 items-center justify-center rounded-lg bg-navy px-5 text-sm font-semibold text-white disabled:opacity-50"
          >
            {busy ? 'Checking…' : 'Check'}
          </button>
        </form>
        {error && (
          <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
            {error}
          </p>
        )}
        {result && (
          <section
            className={`rounded-lg border p-5 ${result.genuine ? 'border-teal-200 bg-teal-50' : 'border-rose-200 bg-rose-50'}`}
          >
            <h2 className={`text-xl font-semibold ${result.genuine ? 'text-navy' : 'text-rose-900'}`}>
              {result.genuine ? '✓ Genuine product' : 'This may not be genuine'}
            </h2>
            <p className="mt-1 text-sm text-slate-700">{result.message}</p>
            {result.brand && (
              <p className="mt-3 text-sm text-slate-700">
                {result.brand.name}
                {result.product?.name ? ` · ${result.product.name}` : ''}
                {result.product?.batch ? ` · batch ${result.product.batch}` : ''}
              </p>
            )}
            {result.recall && (
              <p className="mt-3 rounded-lg bg-white p-3 text-sm text-rose-800">
                <strong>{result.recall.title}.</strong> {result.recall.reason}
              </p>
            )}
            {!reporting && !reported && (
              <button
                type="button"
                onClick={() => setReporting(true)}
                className="mt-4 text-sm font-semibold text-teal-700 underline"
              >
                {result.genuine ? 'Still think it’s fake? Tell us' : 'Report this product'}
              </button>
            )}
          </section>
        )}
        {!result && !reporting && !reported && (
          <button
            type="button"
            onClick={() => setReporting(true)}
            className="text-sm font-semibold text-teal-700 underline"
          >
            No code on the product, or it looks fake? Report it
          </button>
        )}
        {reported && (
          <section className="rounded-lg border border-teal-200 bg-teal-50 p-5">
            <h2 className="text-lg font-semibold text-navy">Thank you, we’ve got your report</h2>
            <p className="mt-1 text-sm text-slate-700">
              Your case number is <strong>{reported}</strong>. Our team will check it with the brand and
              get back to you.
            </p>
          </section>
        )}
        {reporting && !reported && (
          <ReportForm
            code={result?.code ?? code.trim().toUpperCase()}
            onCancel={() => setReporting(false)}
            onDone={(caseNumber) => {
              setReporting(false);
              setReported(caseNumber);
            }}
          />
        )}
      </main>
      <HomeFooter />
    </>
  );
}

function ReportForm({
  code,
  onCancel,
  onDone,
}: {
  code: string;
  onCancel: () => void;
  onDone: (caseNumber: string) => void;
}) {
  const [f, setF] = useState({ description: '', purchasedFrom: '', orderNumber: '', name: '', contact: '' });
  const [photos, setPhotos] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return (
    <form
      className="space-y-4 rounded-lg border border-slate-200 bg-white p-5"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError('');
        const form = new FormData();
        if (code.length >= 6) form.append('code', code);
        form.append('description', f.description.trim());
        for (const key of ['purchasedFrom', 'orderNumber', 'name', 'contact'] as const)
          if (f[key].trim()) form.append(key, f[key].trim());
        for (const p of photos) form.append('photos', p);
        try {
          const r = await apiUpload<{ caseNumber: string }>('/authenticity/report', form);
          onDone(r.caseNumber);
        } catch (err) {
          setError(err instanceof ApiError || err instanceof Error ? err.message : 'That didn’t work. Please try again.');
        } finally {
          setBusy(false);
        }
      }}
    >
      <h2 className="text-lg font-semibold text-navy">Report a fake</h2>
      <label className="block">
        <span className="mb-1.5 block text-sm font-medium text-navy">What looks wrong?</span>
        <textarea
          rows={4}
          maxLength={1000}
          required
          value={f.description}
          onChange={(e) => setF({ ...f, description: e.target.value })}
          className={field}
          placeholder="Packaging, print quality, smell, missing hologram…"
        />
      </label>
      <label className="block">
        <span className="mb-1.5 block text-sm font-medium text-navy">Where did you buy it? (optional)</span>
        <input
          className={field}
          maxLength={200}
          value={f.purchasedFrom}
          onChange={(e) => setF({ ...f, purchasedFrom: e.target.value })}
          placeholder="Shop name and city, or website"
        />
      </label>
      <label className="block">
        <span className="mb-1.5 block text-sm font-medium text-navy">Trustlon order number (optional)</span>
        <input
          className={field}
          maxLength={20}
          value={f.orderNumber}
          onChange={(e) => setF({ ...f, orderNumber: e.target.value })}
        />
      </label>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block">
          <span className="mb-1.5 block text-sm font-medium text-navy">Your name</span>
          <input
            className={field}
            maxLength={100}
            value={f.name}
            onChange={(e) => setF({ ...f, name: e.target.value })}
          />
        </label>
        <label className="block">
          <span className="mb-1.5 block text-sm font-medium text-navy">Mobile or email</span>
          <input
            className={field}
            maxLength={120}
            value={f.contact}
            onChange={(e) => setF({ ...f, contact: e.target.value })}
          />
        </label>
      </div>
      <p className="-mt-2 text-xs text-slate-500">Not needed if you’re signed in.</p>
      <label className="block">
        <span className="mb-1.5 block text-sm font-medium text-navy">Photos (up to 3, optional)</span>
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp"
          multiple
          onChange={(e) => setPhotos([...(e.target.files ?? [])].slice(0, 3))}
          className="block w-full text-sm text-slate-600 file:me-3 file:rounded-lg file:border-0 file:bg-navy-50 file:px-3 file:py-2 file:text-sm file:font-semibold file:text-navy"
        />
        {photos.length > 0 && (
          <span className="mt-1 block text-xs text-slate-500">{photos.map((p) => p.name).join(', ')}</span>
        )}
      </label>
      {error && (
        <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-800">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-3">
        <button
          type="submit"
          disabled={busy || f.description.trim().length < 10}
          className="inline-flex min-h-11 items-center rounded-lg bg-navy px-5 text-sm font-semibold text-white disabled:opacity-50"
        >
          {busy ? 'Sending…' : 'Send report'}
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="inline-flex min-h-11 items-center rounded-lg border border-slate-300 px-5 text-sm font-semibold text-navy"
        >
          Cancel
        </button>
      </div>
    </form>
  );
}
