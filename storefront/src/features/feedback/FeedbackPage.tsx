'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { HomeFooter } from '@/features/home/components/HomeFooter';
import { HomeHeader } from '@/features/home/components/HomeHeader';
import { apiFetch } from '@/lib/http';

interface Survey {
  ticketNumber: string | null;
  subject: string | null;
  answered: boolean;
  rating: number | null;
}

const FACES = [
  { value: 1, label: 'Very unhappy' },
  { value: 2, label: 'Unhappy' },
  { value: 3, label: 'Okay' },
  { value: 4, label: 'Happy' },
  { value: 5, label: 'Very happy' },
];

/** CSAT survey sent in the support ticket when it is resolved. Works without signing in. */
export function FeedbackPage({ token }: { token: string }) {
  const [survey, setSurvey] = useState<Survey | null>(null);
  const [error, setError] = useState('');
  const [rating, setRating] = useState<number | null>(null);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    apiFetch<Survey>(`/feedback/${encodeURIComponent(token)}`)
      .then(setSurvey)
      .catch((e) => setError(e instanceof Error ? e.message : 'This survey link isn’t valid'));
  }, [token]);

  return (
    <>
      <HomeHeader />
      <main className="mx-auto min-h-[60vh] max-w-xl px-4 py-10 sm:px-6">
        {error && (
          <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-4 text-rose-800">
            {error}
          </p>
        )}
        {!survey && !error && (
          <p role="status" className="rounded-lg border border-slate-200 bg-white p-6">
            Loading…
          </p>
        )}
        {survey?.answered && (
          <section className="rounded-lg border border-teal-200 bg-teal-50 p-6">
            <h1 className="text-2xl font-semibold text-navy">Thank you for your feedback</h1>
            <p className="mt-2 text-slate-700">
              It helps us get better at support. You can see your tickets any time in{' '}
              <Link href="/account/support" className="font-semibold text-teal-700 underline">
                Help and support
              </Link>
              .
            </p>
          </section>
        )}
        {survey && !survey.answered && (
          <section className="rounded-lg border border-slate-200 bg-white p-6">
            <h1 className="text-2xl font-semibold text-navy">How did we do?</h1>
            <p className="mt-2 text-sm text-slate-600">
              Ticket {survey.ticketNumber}
              {survey.subject ? ` · ${survey.subject}` : ''}
            </p>
            <form
              className="mt-6 space-y-5"
              onSubmit={async (e) => {
                e.preventDefault();
                if (!rating) return;
                setBusy(true);
                setError('');
                try {
                  setSurvey(
                    await apiFetch<Survey>(`/feedback/${encodeURIComponent(token)}`, {
                      method: 'POST',
                      body: { rating, comment: comment.trim() || undefined },
                    }),
                  );
                } catch (caught) {
                  setError(caught instanceof Error ? caught.message : 'That didn’t work. Please try again.');
                } finally {
                  setBusy(false);
                }
              }}
            >
              <fieldset>
                <legend className="mb-3 text-sm font-medium text-navy">
                  Rate the help you got
                </legend>
                <div role="radiogroup" className="grid grid-cols-5 gap-2">
                  {FACES.map((f) => (
                    <label
                      key={f.value}
                      className={`flex min-h-16 cursor-pointer flex-col items-center justify-center rounded-xl border p-2 text-center text-xs transition ${
                        rating === f.value
                          ? 'border-teal-600 bg-teal-50 font-semibold text-navy'
                          : 'border-slate-200 text-slate-600 hover:border-teal-600'
                      }`}
                    >
                      <input
                        type="radio"
                        name="rating"
                        value={f.value}
                        checked={rating === f.value}
                        onChange={() => setRating(f.value)}
                        className="sr-only"
                      />
                      <span aria-hidden className="text-xl text-amber-500">
                        {'★'.repeat(f.value)}
                      </span>
                      <span className="mt-1">{f.label}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
              <label className="block">
                <span className="mb-1.5 block text-sm font-medium text-navy">
                  Anything we could do better? (optional)
                </span>
                <textarea
                  rows={3}
                  maxLength={500}
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  className="block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-teal-600 focus:ring-4 focus:ring-teal-600/15"
                />
              </label>
              <button
                type="submit"
                disabled={!rating || busy}
                className="inline-flex min-h-11 items-center rounded-lg bg-navy px-5 text-sm font-semibold text-white disabled:opacity-50"
              >
                {busy ? 'Sending…' : 'Send feedback'}
              </button>
            </form>
          </section>
        )}
      </main>
      <HomeFooter />
    </>
  );
}
