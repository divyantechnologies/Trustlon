'use client';

import { useState } from 'react';
import {
  Badge,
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
import { Dialog, ListSelect, TextField } from '@/design-system';
import { useAuth } from '@/features/auth/auth-provider';
import { ApiError, apiFetch, qs } from '@/lib/http';
import { count, date, humanize, money, moneyWhole, todayIst } from '@/lib/format';
import { useApi, useQueryState } from '@/lib/use-api';
import { CodPage } from './FinancePages';
import { WriteOffDialog } from './WriteOffs';

interface Balance {
  vendorId: string;
  vendorName: string;
  code: string;
  delivered: number;
  pending: number;
  cashCollectedPaise: number;
  owedPaise: number;
  remittedPaise: number;
  outstandingPaise: number;
  lastRemittedOn: string | null;
  owingSince: string | null;
  overdue: boolean;
  daysOverdue: number;
}

interface Balances {
  overdueDays: number;
  items: Balance[];
  totals: {
    partners: number;
    cashCollectedPaise: number;
    owedPaise: number;
    remittedPaise: number;
    outstandingPaise: number;
    overdue: number;
    overduePaise: number;
  };
}

interface Remittance {
  id: string;
  vendorId: string;
  vendorName: string;
  amountPaise: number;
  method: 'BANK_TRANSFER' | 'UPI' | 'CASH_DEPOSIT' | 'NETTED_FROM_PAYOUT' | 'WRITTEN_OFF';
  utr: string | null;
  receivedOn: string;
  note: string | null;
  recordedByName: string | null;
  createdAt: string;
}

interface PageOf<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

const METHODS = [
  { value: 'BANK_TRANSFER', label: 'Bank transfer (NEFT, RTGS, IMPS)' },
  { value: 'UPI', label: 'UPI' },
  { value: 'CASH_DEPOSIT', label: 'Cash deposit at the bank' },
];

type Tab = 'balances' | 'remittances' | 'orders';

/** COD remittance (panel design page 7, Finance): what partners owe on COD, and what they paid. */
export function CodRemittancePage() {
  const [tab, setTab] = useState<Tab>('balances');
  return (
    <div>
      <PageHeader
        title="COD remittance"
        description="Partners keep the cash they collect on delivery and owe the brand the commission and fees on it. Record what they pay; anything left is taken out of their next payout run."
      />
      <Tabs
        label="COD remittance"
        value={tab}
        onChange={setTab}
        tabs={[
          { key: 'balances', label: 'Partner balances' },
          { key: 'remittances', label: 'Remittances received' },
          { key: 'orders', label: 'COD orders by period' },
        ]}
      />
      {tab === 'balances' ? <Balances /> : tab === 'remittances' ? <Remittances /> : <CodPage embedded />}
    </div>
  );
}

function Balances() {
  const { can } = useAuth();
  const [f, setF] = useQueryState({ view: 'outstanding' });
  const { data, error, loading, reload } = useApi<Balances>(
    `/admin/finance-ops/cod/outstanding${qs(f)}`,
  );
  const [recording, setRecording] = useState<Balance | null | 'pick'>(null);
  const [writingOff, setWritingOff] = useState<Balance | null>(null);
  const notify = useAction();
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return <Loading />;
  return (
    <div className={loading ? 'space-y-4 opacity-60' : 'space-y-4'}>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Owed on COD orders" value={moneyWhole(data.totals.owedPaise)} />
        <Stat label="Received" value={moneyWhole(data.totals.remittedPaise)} />
        <Stat
          label="Still owed"
          value={moneyWhole(data.totals.outstandingPaise)}
          tone={data.totals.outstandingPaise ? 'alert' : 'default'}
        />
        <Stat
          label={`Overdue (over ${data.overdueDays} days)`}
          value={count(data.totals.overdue)}
          hint={data.totals.overdue ? moneyWhole(data.totals.overduePaise) : 'None'}
          tone={data.totals.overdue ? 'alert' : 'default'}
        />
      </div>
      <Toolbar>
        <FilterSelect
          label="Show"
          value={f.view === 'all' ? '' : (f.view as 'outstanding' | 'overdue')}
          onChange={(view) => setF({ view: view || 'all' })}
          options={[
            { value: 'outstanding', label: 'Partners who owe' },
            { value: 'overdue', label: 'Overdue only' },
          ]}
        />
        {can('finance:edit') && (
          <Btn tone="primary" size="sm" onClick={() => setRecording('pick')}>
            Record a remittance
          </Btn>
        )}
      </Toolbar>
      <DataTable
        caption="COD balances by partner"
        rows={data.items}
        rowKey={(r) => r.vendorId}
        empty={<EmptyState title="No partner owes anything on COD." />}
        columns={[
          {
            key: 'p',
            header: 'Partner',
            primary: true,
            cell: (r) => (
              <span>
                {r.vendorName}
                <span className="block font-mono text-xs text-slate-500">{r.code}</span>
              </span>
            ),
          },
          {
            key: 'd',
            header: 'Delivered',
            cell: (r) => count(r.delivered),
            align: 'end',
            hideOnMobile: true,
          },
          {
            key: 'c',
            header: 'Cash collected',
            cell: (r) => money(r.cashCollectedPaise),
            align: 'end',
            hideOnMobile: true,
          },
          { key: 'o', header: 'Owed', cell: (r) => money(r.owedPaise), align: 'end' },
          { key: 'r', header: 'Received', cell: (r) => money(r.remittedPaise), align: 'end' },
          {
            key: 'b',
            header: 'Still owed',
            align: 'end',
            cell: (r) => (
              <strong className="tabular-nums">{money(Math.max(0, r.outstandingPaise))}</strong>
            ),
          },
          {
            key: 's',
            header: 'Status',
            cell: (r) =>
              r.overdue ? (
                <Badge tone="danger">Overdue {r.daysOverdue}d</Badge>
              ) : r.outstandingPaise > 0 ? (
                <Badge tone="warning">Due</Badge>
              ) : (
                <Badge tone="success">Settled</Badge>
              ),
          },
          {
            key: 'l',
            header: 'Last received',
            cell: (r) => (r.lastRemittedOn ? date(r.lastRemittedOn) : 'Never'),
            hideOnMobile: true,
          },
          {
            key: 'x',
            header: '',
            cell: (r) =>
              can('finance:edit') &&
              r.outstandingPaise > 0 && (
                <span className="flex gap-1.5">
                  <Btn size="sm" onClick={() => setRecording(r)}>
                    Record
                  </Btn>
                  {r.overdue && (
                    <Btn size="sm" tone="ghost" onClick={() => setWritingOff(r)}>
                      Write off
                    </Btn>
                  )}
                </span>
              ),
          },
        ]}
      />
      <WriteOffDialog
        target={
          writingOff
            ? {
                kind: 'COD_BALANCE',
                vendorId: writingOff.vendorId,
                label: `COD still owed by ${writingOff.vendorName}`,
                amountPaise: writingOff.outstandingPaise,
              }
            : null
        }
        onClose={() => setWritingOff(null)}
        onDone={async (pending) => {
          setWritingOff(null);
          await notify(
            async () => reload(),
            pending ? 'Sent for approval' : 'Written off',
          );
        }}
      />
      <RecordDialog
        open={recording !== null}
        partners={data.items}
        initial={recording && recording !== 'pick' ? recording : null}
        onClose={() => setRecording(null)}
        onSaved={async () => {
          setRecording(null);
          await reload();
        }}
      />
    </div>
  );
}

function RecordDialog({
  open,
  partners,
  initial,
  onClose,
  onSaved,
}: {
  open: boolean;
  partners: Balance[];
  initial: Balance | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  return (
    <Dialog open={open} title="Record a COD remittance" onClose={onClose}>
      {open && (
        <RecordForm
          key={initial?.vendorId ?? 'pick'}
          partners={partners}
          initial={initial}
          onClose={onClose}
          onSaved={onSaved}
        />
      )}
    </Dialog>
  );
}

function RecordForm({
  partners,
  initial,
  onClose,
  onSaved,
}: {
  partners: Balance[];
  initial: Balance | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [vendorId, setVendorId] = useState(initial?.vendorId ?? '');
  const owed = partners.find((p) => p.vendorId === vendorId)?.outstandingPaise ?? 0;
  const [amount, setAmount] = useState(initial ? String(Math.max(0, owed) / 100) : '');
  const [method, setMethod] = useState('BANK_TRANSFER');
  const [utr, setUtr] = useState('');
  const [receivedOn, setReceivedOn] = useState(todayIst());
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ field?: string; message: string } | null>(null);
  const paise = Math.round(Number(amount.replace(/[₹,\s]/g, '')) * 100);
  return (
    <form
      className="space-y-4"
      noValidate
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        try {
          await apiFetch('/admin/finance-ops/cod/remittances', {
            method: 'POST',
            body: {
              vendorId,
              amountPaise: paise,
              method,
              utr: utr.trim() || undefined,
              receivedOn,
              note: note.trim() || undefined,
            },
          });
          await onSaved();
        } catch (err) {
          setError(
            err instanceof ApiError
              ? { field: err.field, message: err.message }
              : { message: 'That didn’t work. Please try again.' },
          );
        } finally {
          setBusy(false);
        }
      }}
    >
      <ListSelect
        label="Partner"
        value={vendorId}
        onChange={(v) => {
          setVendorId(v);
          const o = partners.find((p) => p.vendorId === v)?.outstandingPaise ?? 0;
          if (!amount && o > 0) setAmount(String(o / 100));
        }}
        options={partners.map((p) => ({
          value: p.vendorId,
          label: `${p.vendorName} · owes ${money(Math.max(0, p.outstandingPaise))}`,
        }))}
      />
      <TextField
        label="Amount received (₹)"
        inputMode="decimal"
        value={amount}
        onChange={(e) => setAmount(e.target.value)}
        hint={vendorId ? `Still owed: ${money(Math.max(0, owed))}` : undefined}
        error={error?.field === 'amountPaise' ? error.message : undefined}
      />
      <ListSelect label="Paid by" value={method} onChange={setMethod} options={METHODS} />
      <TextField
        label={method === 'CASH_DEPOSIT' ? 'Deposit slip number (optional)' : 'UTR or UPI reference'}
        value={utr}
        maxLength={40}
        onChange={(e) => setUtr(e.target.value)}
        hint="Used to match the bank statement automatically."
        error={error?.field === 'utr' ? error.message : undefined}
      />
      <TextField
        label="Received on"
        type="date"
        value={receivedOn}
        max={todayIst()}
        onChange={(e) => setReceivedOn(e.target.value)}
        error={error?.field === 'receivedOn' ? error.message : undefined}
      />
      <TextField
        label="Note (optional)"
        value={note}
        maxLength={300}
        onChange={(e) => setNote(e.target.value)}
      />
      {error && !['amountPaise', 'utr', 'receivedOn'].includes(error.field ?? '') && (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          {error.message}
        </p>
      )}
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Btn onClick={onClose}>Cancel</Btn>
        <Btn
          tone="primary"
          type="submit"
          loading={busy}
          disabled={!vendorId || !(paise >= 100) || (method !== 'CASH_DEPOSIT' && !utr.trim())}
        >
          Record remittance
        </Btn>
      </div>
    </form>
  );
}

function Remittances() {
  const [f, setF] = useQueryState({ q: '', page: '1' });
  const { data, error, loading, reload } = useApi<PageOf<Remittance>>(
    `/admin/finance-ops/cod/remittances${qs(f)}`,
  );
  return (
    <div>
      <Toolbar>
        <SearchInput
          value={f.q}
          onChange={(q) => setF({ q, page: '1' })}
          placeholder="Partner or UTR"
        />
      </Toolbar>
      {error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !data ? (
        <Loading />
      ) : (
        <div className={loading ? 'opacity-60' : undefined}>
          <DataTable
            caption="COD remittances"
            rows={data.items}
            rowKey={(r) => r.id}
            empty={<EmptyState title="No remittances recorded yet." />}
            columns={[
              { key: 'd', header: 'Received', cell: (r) => date(r.receivedOn) },
              { key: 'p', header: 'Partner', primary: true, cell: (r) => r.vendorName },
              { key: 'a', header: 'Amount', cell: (r) => money(r.amountPaise), align: 'end' },
              {
                key: 'm',
                header: 'How',
                cell: (r) =>
                  r.method === 'NETTED_FROM_PAYOUT' ? (
                    <Badge tone="info">Netted from payout</Badge>
                  ) : (
                    humanize(r.method)
                  ),
              },
              {
                key: 'u',
                header: 'Reference',
                cell: (r) => (r.utr ? <code className="text-xs">{r.utr}</code> : (r.note ?? '—')),
                hideOnMobile: true,
              },
              {
                key: 'b',
                header: 'Recorded by',
                cell: (r) => r.recordedByName ?? '—',
                hideOnMobile: true,
              },
            ]}
          />
          <Pagination
            page={data.page}
            totalPages={data.totalPages}
            total={data.total}
            onPage={(page) => setF({ page: String(page) })}
          />
        </div>
      )}
    </div>
  );
}
