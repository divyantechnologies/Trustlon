'use client';

import Link from 'next/link';
import { useState } from 'react';
import {
  Badge,
  type BadgeTone,
  Btn,
  DataTable,
  EmptyState,
  ErrorState,
  FilterSelect,
  Loading,
  PageHeader,
  Pagination,
  SearchInput,
  Stat,
  Tabs,
  Toolbar,
  useAction,
} from '@/components/ui';
import { Dialog, TextField } from '@/design-system';
import { useAuth } from '@/features/auth/auth-provider';
import { apiDownload, apiFetch, qs } from '@/lib/http';
import { count, date, dateTime, money, moneyWhole, shiftDate, todayIst } from '@/lib/format';
import { useApi, useQueryState } from '@/lib/use-api';
import { WriteOffDialog } from './WriteOffs';

interface PageOf<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

/* Gateway reconciliation */

interface ReconRow {
  status: 'matched' | 'mismatch' | 'not_settled' | 'pending' | 'unknown';
  paymentId: string | null;
  orderId: string | null;
  orderNumber: string | null;
  placedAt: string | null;
  method: string | null;
  expectedPaise: number | null;
  settledAmountPaise: number | null;
  feePaise: number | null;
  taxPaise: number | null;
  settledPaise: number | null;
  differencePaise: number | null;
  utr: string | null;
  settledAt: string | null;
}

interface Recon extends PageOf<ReconRow> {
  summary: {
    payments: number;
    expectedPaise: number;
    settledPaise: number;
    feesPaise: number;
    matched: number;
    mismatch: number;
    notSettled: number;
    pending: number;
    unknown: number;
    lastImport: { importedAt: string; batchName: string | null } | null;
  };
}

const RECON_LABEL: Record<ReconRow['status'], { label: string; tone: BadgeTone }> = {
  matched: { label: 'Matched', tone: 'success' },
  mismatch: { label: 'Amount differs', tone: 'danger' },
  not_settled: { label: 'Not settled', tone: 'warning' },
  pending: { label: 'Waiting', tone: 'neutral' },
  unknown: { label: 'No matching order', tone: 'danger' },
};

/** Reads a gateway settlement report (CSV). Amounts in rupees, like Razorpay’s report. */
function parseSettlementCsv(text: string) {
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) throw new Error('The file has no rows');
  const split = (line: string) => {
    const out: string[] = [];
    let cur = '';
    let quoted = false;
    for (const ch of line) {
      if (ch === '"') quoted = !quoted;
      else if (ch === ',' && !quoted) {
        out.push(cur);
        cur = '';
      } else cur += ch;
    }
    out.push(cur);
    return out.map((c) => c.trim());
  };
  const head = split(lines[0]).map((h) => h.toLowerCase().replace(/\s+/g, '_'));
  const col = (...names: string[]) => head.findIndex((h) => names.includes(h));
  const id = col('payment_id', 'entity_id', 'id');
  const amount = col('amount', 'credit', 'gross_amount');
  const fee = col('fee', 'fees');
  const tax = col('tax', 'gst');
  const utr = col('utr', 'settlement_utr');
  const settled = col('settled_at', 'settled_on', 'settlement_date', 'date');
  if (id < 0 || amount < 0) throw new Error('The file needs payment_id and amount columns');
  const paise = (v: string | undefined) =>
    Math.round(Number((v ?? '0').replace(/[₹,\s]/g, '') || 0) * 100);
  return lines.slice(1).map((line) => {
    const c = split(line);
    const when = settled >= 0 ? c[settled] : '';
    const iso = /^\d{4}-\d{2}-\d{2}/.test(when)
      ? when.slice(0, 10)
      : /^(\d{2})[/-](\d{2})[/-](\d{4})/.test(when)
        ? when.replace(/^(\d{2})[/-](\d{2})[/-](\d{4}).*/, '$3-$2-$1')
        : undefined;
    return {
      paymentId: c[id],
      amountPaise: paise(c[amount]),
      feePaise: fee >= 0 ? paise(c[fee]) : 0,
      taxPaise: tax >= 0 ? paise(c[tax]) : 0,
      utr: utr >= 0 ? c[utr] || undefined : undefined,
      settledOn: iso,
    };
  });
}

/** Gateway reconciliation (panel design page 3, Finance): paid orders against the gateway’s settlements. */
export function GatewayReconciliationPage({
  embedded = false,
}: { embedded?: boolean } = {}) {
  const { can } = useAuth();
  const run = useAction();
  const [filters, setFilters] = useQueryState({
    from: shiftDate(todayIst(), -29),
    to: todayIst(),
    view: 'all',
    page: '1',
  });
  const { data, error, reload } = useApi<Recon>(`/admin/finance-ops/reconciliation${qs(filters)}`);
  const [importing, setImporting] = useState(false);

  const upload = async (file: File) => {
    setImporting(true);
    await run(async () => {
      const rows = parseSettlementCsv(await file.text());
      let added = 0;
      let updated = 0;
      for (let i = 0; i < rows.length; i += 500) {
        const result = await apiFetch<{ added: number; updated: number }>(
          '/admin/finance-ops/settlements',
          {
            method: 'POST',
            body: { batchName: file.name.slice(0, 120), rows: rows.slice(i, i + 500) },
          },
        );
        added += result.added;
        updated += result.updated;
      }
      await reload();
      return { added, updated };
    }, 'Settlement report imported');
    setImporting(false);
  };

  const actions = (
    <span className="flex flex-wrap gap-2">
      {can('finance:export') && (
        <Btn
          size="sm"
          onClick={() =>
            run(() =>
              apiDownload(
                `/admin/finance-ops/reconciliation${qs({ ...filters, format: 'csv' })}`,
                'gateway-reconciliation.csv',
              ),
            )
          }
        >
          Export CSV
        </Btn>
      )}
      {can('finance:edit') && (
        <label className="inline-flex h-9 cursor-pointer items-center rounded-lg bg-teal px-3 text-sm font-semibold text-white hover:opacity-90">
          {importing ? 'Importing…' : 'Import settlement report'}
          <input
            type="file"
            accept=".csv,text/csv"
            className="sr-only"
            disabled={importing}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) void upload(file);
            }}
          />
        </label>
      )}
    </span>
  );

  return (
    <div>
      {embedded ? (
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <p className="max-w-2xl text-sm text-slate-600">
            Each paid online order against the payment gateway’s settlement report (CSV with
            payment_id, amount, fee, tax, utr, settled_at).
          </p>
          {actions}
        </div>
      ) : (
        <PageHeader
          title="Gateway reconciliation"
          description="Each paid online order against the payment gateway’s settlement report. Import the report (CSV with payment_id, amount, fee, tax, utr, settled_at) to match them."
          actions={actions}
        />
      )}
      <Toolbar>
        <TextField
          label="From"
          type="date"
          value={filters.from}
          max={filters.to}
          onChange={(e) => setFilters({ from: e.target.value, page: '1' })}
        />
        <TextField
          label="To"
          type="date"
          value={filters.to}
          min={filters.from}
          max={todayIst()}
          onChange={(e) => setFilters({ to: e.target.value, page: '1' })}
        />
        <FilterSelect
          label="Show"
          value={filters.view === 'all' ? '' : filters.view}
          onChange={(view) => setFilters({ view: view || 'all', page: '1' })}
          options={[
            { value: 'matched', label: 'Matched' },
            { value: 'mismatch', label: 'Amount differs' },
            { value: 'not_settled', label: 'Not settled' },
            { value: 'unknown', label: 'No matching order' },
          ]}
        />
      </Toolbar>
      {error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !data ? (
        <Loading />
      ) : (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-5">
            <Stat
              label="Online payments"
              value={count(data.summary.payments)}
              hint={moneyWhole(data.summary.expectedPaise)}
            />
            <Stat label="Matched" value={count(data.summary.matched)} />
            <Stat
              label="Amount differs"
              value={count(data.summary.mismatch)}
              tone={data.summary.mismatch ? 'alert' : 'default'}
            />
            <Stat
              label="Not settled after 3 days"
              value={count(data.summary.notSettled)}
              tone={data.summary.notSettled ? 'alert' : 'default'}
            />
            <Stat label="Gateway fees and tax" value={moneyWhole(data.summary.feesPaise)} />
          </div>
          <p className="mb-3 text-sm text-slate-600">
            {data.summary.lastImport
              ? `Last import ${dateTime(data.summary.lastImport.importedAt)}${data.summary.lastImport.batchName ? ` (${data.summary.lastImport.batchName})` : ''}.`
              : 'No settlement report imported yet.'}{' '}
            {data.summary.unknown > 0 &&
              `${data.summary.unknown} settled payments have no matching order.`}
          </p>
          <DataTable
            caption="Reconciliation"
            rows={data.items}
            rowKey={(r) => `${r.paymentId}-${r.orderId}`}
            empty={<EmptyState title="Nothing to show" />}
            columns={[
              {
                key: 'o',
                header: 'Order',
                primary: true,
                cell: (r) =>
                  r.orderId ? (
                    <Link
                      href={`/orders/${r.orderId}`}
                      className="font-medium text-navy hover:underline"
                    >
                      {r.orderNumber}
                    </Link>
                  ) : (
                    <span className="text-slate-500">—</span>
                  ),
              },
              {
                key: 'p',
                header: 'Payment ID',
                cell: (r) => <code className="text-xs">{r.paymentId ?? '—'}</code>,
                hideOnMobile: true,
              },
              {
                key: 'e',
                header: 'Charged',
                cell: (r) => (r.expectedPaise === null ? '—' : money(r.expectedPaise)),
                align: 'end',
              },
              {
                key: 's',
                header: 'Settled',
                cell: (r) => (r.settledAmountPaise === null ? '—' : money(r.settledAmountPaise)),
                align: 'end',
              },
              {
                key: 'd',
                header: 'Difference',
                align: 'end',
                cell: (r) =>
                  r.differencePaise ? (
                    <span className="font-medium text-red-600">{money(r.differencePaise)}</span>
                  ) : (
                    '—'
                  ),
              },
              {
                key: 'f',
                header: 'Fee + tax',
                cell: (r) =>
                  r.feePaise === null ? '—' : money((r.feePaise ?? 0) + (r.taxPaise ?? 0)),
                align: 'end',
                hideOnMobile: true,
              },
              { key: 'u', header: 'UTR', cell: (r) => r.utr ?? '—', hideOnMobile: true },
              {
                key: 'st',
                header: 'Status',
                cell: (r) => (
                  <Badge tone={RECON_LABEL[r.status].tone}>{RECON_LABEL[r.status].label}</Badge>
                ),
              },
            ]}
          />
          <Pagination
            page={data.page}
            totalPages={data.totalPages}
            total={data.total}
            onPage={(page) => setFilters({ page: String(page) })}
          />
        </>
      )}
    </div>
  );
}

/* Bank statement */

interface BankLine {
  id: string;
  statementName: string | null;
  txnOn: string;
  narration: string;
  reference: string | null;
  creditPaise: number;
  debitPaise: number;
  matchKind: 'SETTLEMENT' | 'COD' | 'PAYOUT' | 'MANUAL' | 'WRITE_OFF' | null;
  matchRef: string | null;
  matchNote: string | null;
  matchedAt: string | null;
}

interface BankLines extends PageOf<BankLine> {
  summary: {
    lines: number;
    matched: number;
    unmatched: number;
    unmatchedCreditPaise: number;
    unmatchedDebitPaise: number;
    lastImport: { importedAt: string; statementName: string | null } | null;
  };
}

const MATCH_LABEL: Record<NonNullable<BankLine['matchKind']>, string> = {
  WRITE_OFF: 'Written off',
  SETTLEMENT: 'Gateway settlement',
  COD: 'COD remittance',
  PAYOUT: 'Partner payout',
  MANUAL: 'Matched by hand',
};

const splitCsv = (line: string) => {
  const out: string[] = [];
  let cur = '';
  let quoted = false;
  for (const ch of line) {
    if (ch === '"') quoted = !quoted;
    else if (ch === ',' && !quoted) {
      out.push(cur);
      cur = '';
    } else cur += ch;
  }
  out.push(cur);
  return out.map((c) => c.trim());
};

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** 2026-12-11, 11/12/2026, 11-12-2026 or 11-Dec-2026 / 11 Dec 26 → 2026-12-11. */
function toIso(when: string): string | null {
  const v = when.trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(v)) return v.slice(0, 10);
  const dmy = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/.exec(v);
  const named = /^(\d{1,2})[\s-]([A-Za-z]{3})[A-Za-z]*[\s-](\d{2,4})/.exec(v);
  const [d, m, y] = dmy
    ? [dmy[1], dmy[2], dmy[3]]
    : named
      ? [named[1], String(MONTHS.indexOf(named[2].toLowerCase()) + 1), named[3]]
      : [];
  if (!d || !m || !y || m === '0') return null;
  const year = y.length === 2 ? `20${y}` : y;
  return `${year}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
}

/**
 * Reads a bank statement exported as CSV. Works with the usual Indian bank exports: a date
 * column, a narration or description, a reference or cheque number, and either separate
 * withdrawal and deposit columns or one amount column with Dr/Cr.
 */
function parseBankCsv(text: string) {
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  const headAt = lines.findIndex((l) => /date/i.test(l) && /(narration|description|particulars|remarks)/i.test(l));
  if (headAt < 0) throw new Error('Couldn’t find the header row (Date, Narration, Deposit, Withdrawal)');
  const head = splitCsv(lines[headAt]).map((h) => h.toLowerCase().replace(/[^a-z]/g, ''));
  const col = (...names: string[]) => head.findIndex((h) => names.some((n) => h.startsWith(n)));
  const dateCol = col('txndate', 'transactiondate', 'date', 'valuedate');
  const narr = col('narration', 'description', 'particulars', 'remarks');
  const ref = col('utr', 'reference', 'refno', 'chq', 'cheque');
  const credit = col('deposit', 'credit', 'cr');
  const debit = col('withdrawal', 'debit', 'dr');
  const amount = col('amount');
  const drcr = col('drcr', 'type');
  if (dateCol < 0 || narr < 0 || (credit < 0 && debit < 0 && amount < 0))
    throw new Error('The file needs Date, Narration and Deposit/Withdrawal (or Amount) columns');
  const paise = (v: string | undefined) => {
    const n = Number((v ?? '').replace(/[₹,\s]|INR/gi, ''));
    return Number.isFinite(n) ? Math.round(Math.abs(n) * 100) : 0;
  };
  const out = [];
  for (const line of lines.slice(headAt + 1)) {
    const c = splitCsv(line);
    const txnOn = toIso(c[dateCol] ?? '');
    if (!txnOn) continue;
    let creditPaise = credit >= 0 ? paise(c[credit]) : 0;
    let debitPaise = debit >= 0 ? paise(c[debit]) : 0;
    if (credit < 0 && debit < 0 && amount >= 0) {
      const v = paise(c[amount]);
      const isDebit = drcr >= 0 ? /^d/i.test(c[drcr] ?? '') : (c[amount] ?? '').trim().startsWith('-');
      if (isDebit) debitPaise = v;
      else creditPaise = v;
    }
    if (!creditPaise && !debitPaise) continue;
    out.push({
      txnOn,
      narration: (c[narr] ?? '').slice(0, 300),
      reference: ref >= 0 && c[ref] && !/^0+$/.test(c[ref]) ? c[ref].slice(0, 60) : undefined,
      creditPaise,
      debitPaise,
    });
  }
  if (!out.length) throw new Error('The file has no transactions');
  return out;
}

function BankStatement() {
  const { can } = useAuth();
  const run = useAction();
  const [filters, setFilters] = useQueryState({ view: 'unmatched', q: '', page: '1' });
  const { data, error, loading, reload } = useApi<BankLines>(
    `/admin/finance-ops/bank-lines${qs(filters)}`,
  );
  const [importing, setImporting] = useState(false);
  const [matching, setMatching] = useState<BankLine | null>(null);
  const [writingOff, setWritingOff] = useState<BankLine | null>(null);
  const [note, setNote] = useState('');

  const upload = async (file: File) => {
    setImporting(true);
    await run(async () => {
      const lines = parseBankCsv(await file.text());
      let added = 0;
      let matched = 0;
      for (let i = 0; i < lines.length; i += 500) {
        const result = await apiFetch<{ added: number; matched: number }>(
          '/admin/finance-ops/bank-statement',
          {
            method: 'POST',
            body: { statementName: file.name.slice(0, 120), lines: lines.slice(i, i + 500) },
          },
        );
        added += result.added;
        matched += result.matched;
      }
      await reload();
      return { added, matched };
    }, 'Bank statement imported');
    setImporting(false);
  };

  return (
    <div>
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <p className="max-w-2xl text-sm text-slate-600">
          Import the brand’s bank statement (CSV). Each line is matched by UTR and amount to a
          gateway settlement, a COD remittance or a partner payout. Look into anything left
          unmatched.
        </p>
        {can('finance:edit') && (
          <span className="flex flex-wrap gap-2">
            <Btn
              size="sm"
              onClick={() =>
                run(async () => {
                  const r = await apiFetch<{ matched: number }>(
                    '/admin/finance-ops/bank-lines/auto-match',
                    { method: 'POST' },
                  );
                  await reload();
                  return r;
                }, 'Matching done')
              }
            >
              Match again
            </Btn>
            <label className="inline-flex h-9 cursor-pointer items-center rounded-lg bg-teal px-3 text-sm font-semibold text-white hover:opacity-90">
              {importing ? 'Importing…' : 'Import bank statement'}
              <input
                type="file"
                accept=".csv,text/csv"
                className="sr-only"
                disabled={importing}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file) void upload(file);
                }}
              />
            </label>
          </span>
        )}
      </div>
      <Toolbar>
        <SearchInput
          value={filters.q}
          onChange={(q) => setFilters({ q, page: '1' })}
          placeholder="Narration or reference"
        />
        <FilterSelect
          label="Show"
          value={filters.view === 'all' ? '' : (filters.view as 'matched' | 'unmatched')}
          onChange={(view) => setFilters({ view: view || 'all', page: '1' })}
          options={[
            { value: 'unmatched', label: 'Not matched' },
            { value: 'matched', label: 'Matched' },
          ]}
        />
      </Toolbar>
      {error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !data ? (
        <Loading />
      ) : (
        <div className={loading ? 'opacity-60' : undefined}>
          <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Statement lines" value={count(data.summary.lines)} />
            <Stat label="Matched" value={count(data.summary.matched)} />
            <Stat
              label="Not matched"
              value={count(data.summary.unmatched)}
              tone={data.summary.unmatched ? 'alert' : 'default'}
            />
            <Stat
              label="Unmatched money"
              value={moneyWhole(data.summary.unmatchedCreditPaise)}
              hint={`In; ${moneyWhole(data.summary.unmatchedDebitPaise)} out`}
            />
          </div>
          <p className="mb-3 text-sm text-slate-600">
            {data.summary.lastImport
              ? `Last import ${dateTime(data.summary.lastImport.importedAt)}${data.summary.lastImport.statementName ? ` (${data.summary.lastImport.statementName})` : ''}.`
              : 'No bank statement imported yet.'}
          </p>
          <DataTable
            caption="Bank statement lines"
            rows={data.items}
            rowKey={(r) => r.id}
            empty={<EmptyState title="Nothing to show" />}
            columns={[
              { key: 'd', header: 'Date', cell: (r) => date(r.txnOn) },
              {
                key: 'n',
                header: 'Narration',
                primary: true,
                cell: (r) => (
                  <span className="text-xs">
                    {r.narration}
                    {r.reference && (
                      <code className="block text-slate-500">{r.reference}</code>
                    )}
                  </span>
                ),
              },
              {
                key: 'c',
                header: 'In',
                cell: (r) => (r.creditPaise ? money(r.creditPaise) : '—'),
                align: 'end',
              },
              {
                key: 'o',
                header: 'Out',
                cell: (r) => (r.debitPaise ? money(r.debitPaise) : '—'),
                align: 'end',
              },
              {
                key: 'm',
                header: 'Matched to',
                cell: (r) =>
                  r.matchKind ? (
                    <span className="text-xs">
                      <Badge tone={r.matchKind === 'MANUAL' || r.matchKind === 'WRITE_OFF' ? 'neutral' : 'success'}>
                        {MATCH_LABEL[r.matchKind]}
                      </Badge>
                      <span className="mt-0.5 block text-slate-500">
                        {r.matchKind === 'MANUAL' || r.matchKind === 'WRITE_OFF' ? r.matchNote : r.matchRef}
                      </span>
                    </span>
                  ) : (
                    <Badge tone="warning">Not matched</Badge>
                  ),
              },
              {
                key: 'x',
                header: '',
                cell: (r) =>
                  can('finance:edit') &&
                  (r.matchKind === 'WRITE_OFF' ? null : r.matchKind ? (
                    <Btn
                      size="sm"
                      tone="ghost"
                      onClick={() =>
                        run(async () => {
                          await apiFetch(`/admin/finance-ops/bank-lines/${r.id}/match`, {
                            method: 'POST',
                            body: { action: 'CLEAR' },
                          });
                          await reload();
                        }, 'Match removed')
                      }
                    >
                      Unmatch
                    </Btn>
                  ) : (
                    <span className="flex gap-1.5">
                      <Btn
                        size="sm"
                        onClick={() => {
                          setNote('');
                          setMatching(r);
                        }}
                      >
                        Explain
                      </Btn>
                      <Btn size="sm" tone="ghost" onClick={() => setWritingOff(r)}>
                        Write off
                      </Btn>
                    </span>
                  )),
              },
            ]}
          />
          <Pagination
            page={data.page}
            totalPages={data.totalPages}
            total={data.total}
            onPage={(page) => setFilters({ page: String(page) })}
          />
        </div>
      )}
      <WriteOffDialog
        target={
          writingOff
            ? {
                kind: 'BANK_LINE',
                bankLineId: writingOff.id,
                label: `${date(writingOff.txnOn)} · ${writingOff.narration.slice(0, 60)}`,
                amountPaise: writingOff.creditPaise || writingOff.debitPaise,
              }
            : null
        }
        onClose={() => setWritingOff(null)}
        onDone={async (pending) => {
          setWritingOff(null);
          await run(async () => reload(), pending ? 'Sent for approval' : 'Written off');
        }}
      />
      <Dialog open={Boolean(matching)} title="Mark as explained" onClose={() => setMatching(null)}>
        {matching && (
          <form
            className="space-y-4"
            noValidate
            onSubmit={async (e) => {
              e.preventDefault();
              const ok = await run(
                () =>
                  apiFetch(`/admin/finance-ops/bank-lines/${matching.id}/match`, {
                    method: 'POST',
                    body: { action: 'MANUAL', note },
                  }),
                'Line marked as explained',
              );
              if (ok) {
                setMatching(null);
                await reload();
              }
            }}
          >
            <p className="text-sm text-slate-600">
              {date(matching.txnOn)} · {matching.narration} ·{' '}
              {money(matching.creditPaise || matching.debitPaise)}
            </p>
            <TextField
              label="What is this money?"
              value={note}
              maxLength={300}
              onChange={(e) => setNote(e.target.value)}
              hint="For example: bank charges, GST refund, transfer between our accounts."
            />
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Btn onClick={() => setMatching(null)}>Cancel</Btn>
              <Btn tone="primary" type="submit" disabled={note.trim().length < 3}>
                Save
              </Btn>
            </div>
          </form>
        )}
      </Dialog>
    </div>
  );
}

/** Payment reconciliation (panel design page 7): gateway settlements, and the bank statement. */
export function PaymentReconciliationPage() {
  const [tab, setTab] = useState<'gateway' | 'bank'>('gateway');
  return (
    <div>
      <PageHeader
        title="Payment reconciliation"
        description="Gateway settlements against orders, and the bank statement against settlements, COD remittances and payouts."
      />
      <Tabs
        label="Payment reconciliation"
        value={tab}
        onChange={setTab}
        tabs={[
          { key: 'gateway', label: 'Gateway settlements' },
          { key: 'bank', label: 'Bank statement' },
        ]}
      />
      {tab === 'gateway' ? <GatewayReconciliationPage embedded /> : <BankStatement />}
    </div>
  );
}
