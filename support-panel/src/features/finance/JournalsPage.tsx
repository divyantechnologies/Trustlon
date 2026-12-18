'use client';

import { useState } from 'react';
import {
  Badge,
  type BadgeTone,
  Btn,
  Card,
  DataTable,
  EmptyState,
  ErrorState,
  FilterSelect,
  Loading,
  NumberInput,
  PageHeader,
  Pagination,
  SearchInput,
  Stat,
  Tabs,
  TextArea,
  Toolbar,
  useAction,
} from '@/components/ui';
import { Dialog, ListSelect, TextField } from '@/design-system';
import { useAuth } from '@/features/auth/auth-provider';
import { apiFetch, qs } from '@/lib/http';
import { count, date, money, moneyWhole, shiftDate, todayIst } from '@/lib/format';
import { useApi, useQueryState } from '@/lib/use-api';
import { WriteOffs } from './WriteOffs';

interface PageOf<T> {
  items: T[];
  page: number;
  totalPages: number;
  total: number;
}

interface JournalEntry {
  id: string;
  type: 'SALE' | 'PAYOUT' | 'CHARGEBACK' | 'COD';
  date: string;
  reference: string;
  description: string;
  lines: Array<{ account: string; debitPaise: number; creditPaise: number }>;
  balanced: boolean;
}

interface JournalPage extends PageOf<JournalEntry> {
  unbalanced: number;
  trialBalance: Array<{ account: string; debitPaise: number; creditPaise: number }>;
}

type ChargebackStatus = 'OPEN' | 'EVIDENCE_SUBMITTED' | 'WON' | 'LOST';

interface Chargeback {
  id: string;
  paymentId: string;
  orderNumber: string | null;
  amountPaise: number;
  reason: string;
  status: ChargebackStatus;
  respondBy: string;
  evidence: string | null;
  outcomeNote: string | null;
  createdAt: string;
}

const TYPE_LABEL: Record<JournalEntry['type'], string> = {
  SALE: 'Sale',
  PAYOUT: 'Payout',
  CHARGEBACK: 'Chargeback',
  COD: 'COD remittance',
};

const CB_STATUS: Record<ChargebackStatus, { label: string; tone: BadgeTone }> = {
  OPEN: { label: 'Open', tone: 'warning' },
  EVIDENCE_SUBMITTED: { label: 'Evidence sent', tone: 'info' },
  WON: { label: 'Won', tone: 'success' },
  LOST: { label: 'Lost', tone: 'danger' },
};

/** Journals and chargebacks (panel design page 7). */
export function JournalsPage() {
  const [filters, setFilters] = useQueryState({ tab: 'journal' });
  return (
    <div>
      <PageHeader
        title="Journals and chargebacks"
        description="Double-entry journal of every sale, payout and lost chargeback. Entries are built from the records themselves, so they always balance and are never edited; a correction is a new reversing entry."
      />
      <Tabs
        label="Journals and chargebacks"
        value={filters.tab}
        onChange={(tab) => setFilters({ tab })}
        tabs={[
          { key: 'journal', label: 'Journal explorer' },
          { key: 'chargebacks', label: 'Chargebacks' },
          { key: 'write-offs', label: 'Write-offs' },
        ]}
      />
      {filters.tab === 'chargebacks' ? (
        <Chargebacks />
      ) : filters.tab === 'write-offs' ? (
        <WriteOffs />
      ) : (
        <Journal />
      )}
    </div>
  );
}

function Journal() {
  const [filters, setFilters] = useQueryState({
    from: shiftDate(todayIst(), -29),
    to: todayIst(),
    type: '',
    q: '',
    page: '1',
  });
  const { data, error, reload } = useApi<JournalPage>(
    `/admin/finance-ops/journal${qs({ ...filters, pageSize: 20 })}`,
  );
  return (
    <div>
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
          label="Type"
          value={filters.type}
          onChange={(type) => setFilters({ type, page: '1' })}
          options={[
            { value: 'SALE', label: 'Sales' },
            { value: 'PAYOUT', label: 'Payouts' },
            { value: 'CHARGEBACK', label: 'Chargebacks' },
            { value: 'COD', label: 'COD remittances' },
          ]}
        />
        <SearchInput
          label="Search entries"
          placeholder="Order, run or partner"
          value={filters.q}
          onChange={(q) => setFilters({ q, page: '1' })}
        />
      </Toolbar>
      {error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !data ? (
        <Loading />
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[2fr_1fr]">
          <div className="space-y-3">
            {data.unbalanced > 0 && (
              <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
                {count(data.unbalanced)} entries don’t balance. Tell the finance controller.
              </p>
            )}
            {data.items.length === 0 ? (
              <EmptyState title="No entries in this period" />
            ) : (
              data.items.map((e) => (
                <Card
                  key={e.id}
                  title={
                    <span className="flex flex-wrap items-center gap-2">
                      <Badge
                        tone={
                          e.type === 'SALE'
                            ? 'info'
                            : e.type === 'PAYOUT' || e.type === 'COD'
                              ? 'success'
                              : 'danger'
                        }
                      >
                        {TYPE_LABEL[e.type]}
                      </Badge>
                      <span className="font-mono text-sm">{e.reference}</span>
                      {!e.balanced && <Badge tone="danger">Doesn’t balance</Badge>}
                    </span>
                  }
                  description={`${date(e.date)} · ${e.description}`}
                  padded={false}
                >
                  <table className="w-full text-sm">
                    <caption className="sr-only">Lines of {e.reference}</caption>
                    <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                      <tr>
                        <th scope="col" className="px-4 py-2 text-start">
                          Account
                        </th>
                        <th scope="col" className="px-4 py-2 text-end">
                          Debit
                        </th>
                        <th scope="col" className="px-4 py-2 text-end">
                          Credit
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {e.lines.map((l, i) => (
                        <tr key={`${l.account}-${i}`}>
                          <td className={l.creditPaise ? 'px-4 py-1.5 ps-8' : 'px-4 py-1.5'}>
                            {l.account}
                          </td>
                          <td className="px-4 py-1.5 text-end">
                            {l.debitPaise ? money(l.debitPaise) : ''}
                          </td>
                          <td className="px-4 py-1.5 text-end">
                            {l.creditPaise ? money(l.creditPaise) : ''}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </Card>
              ))
            )}
            <Pagination
              page={data.page}
              totalPages={data.totalPages}
              total={data.total}
              onPage={(page) => setFilters({ page: String(page) })}
            />
          </div>
          <Card title="Trial balance for the period" padded={false}>
            <table className="w-full text-sm">
              <caption className="sr-only">Trial balance</caption>
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th scope="col" className="px-4 py-2 text-start">
                    Account
                  </th>
                  <th scope="col" className="px-4 py-2 text-end">
                    Debit
                  </th>
                  <th scope="col" className="px-4 py-2 text-end">
                    Credit
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.trialBalance.map((a) => (
                  <tr key={a.account}>
                    <td className="px-4 py-1.5">{a.account}</td>
                    <td className="px-4 py-1.5 text-end">
                      {a.debitPaise ? moneyWhole(a.debitPaise) : ''}
                    </td>
                    <td className="px-4 py-1.5 text-end">
                      {a.creditPaise ? moneyWhole(a.creditPaise) : ''}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="font-semibold">
                  <td className="px-4 py-2">Total</td>
                  <td className="px-4 py-2 text-end">
                    {moneyWhole(data.trialBalance.reduce((t, a) => t + a.debitPaise, 0))}
                  </td>
                  <td className="px-4 py-2 text-end">
                    {moneyWhole(data.trialBalance.reduce((t, a) => t + a.creditPaise, 0))}
                  </td>
                </tr>
              </tfoot>
            </table>
          </Card>
        </div>
      )}
    </div>
  );
}

function Chargebacks() {
  const { can } = useAuth();
  const run = useAction();
  const [filters, setFilters] = useQueryState({ status: '', q: '', page: '1' });
  const { data, error, reload } = useApi<
    PageOf<Chargeback> & { open: { count: number; amountPaise: number } }
  >(`/admin/finance-ops/chargebacks${qs({ ...filters, pageSize: 25 })}`);
  const [adding, setAdding] = useState<{
    reference: string;
    amount: number | null;
    reason: string;
    respondBy: string;
  } | null>(null);
  const [editing, setEditing] = useState<{
    row: Chargeback;
    status: ChargebackStatus;
    evidence: string;
    outcomeNote: string;
  } | null>(null);
  const editable = can('finance:edit');
  return (
    <div>
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        {data && (
          <div className="grid flex-1 grid-cols-2 gap-3 sm:max-w-md">
            <Stat
              label="Open chargebacks"
              value={count(data.open.count)}
              tone={data.open.count ? 'alert' : 'default'}
            />
            <Stat label="At risk" value={moneyWhole(data.open.amountPaise)} />
          </div>
        )}
        {editable && (
          <Btn
            tone="primary"
            onClick={() =>
              setAdding({
                reference: '',
                amount: null,
                reason: '',
                respondBy: shiftDate(todayIst(), 7),
              })
            }
          >
            Record a chargeback
          </Btn>
        )}
      </div>
      <Toolbar>
        <SearchInput
          label="Search chargebacks"
          placeholder="Payment ID, order or reason"
          value={filters.q}
          onChange={(q) => setFilters({ q, page: '1' })}
        />
        <FilterSelect
          label="Status"
          value={filters.status}
          onChange={(status) => setFilters({ status, page: '1' })}
          options={(Object.keys(CB_STATUS) as ChargebackStatus[]).map((value) => ({
            value,
            label: CB_STATUS[value].label,
          }))}
        />
      </Toolbar>
      {error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !data ? (
        <Loading />
      ) : (
        <>
          <DataTable
            caption="Chargebacks"
            rows={data.items}
            rowKey={(c) => c.id}
            empty={<EmptyState title="No chargebacks" />}
            columns={[
              {
                key: 'p',
                header: 'Payment',
                primary: true,
                cell: (c) => (
                  <span>
                    <span className="font-mono text-xs">{c.paymentId}</span>
                    {c.orderNumber && (
                      <span className="block text-xs text-slate-500">{c.orderNumber}</span>
                    )}
                  </span>
                ),
              },
              { key: 'a', header: 'Amount', cell: (c) => money(c.amountPaise), align: 'end' },
              { key: 'r', header: 'Reason', cell: (c) => c.reason, hideOnMobile: true },
              {
                key: 'd',
                header: 'Respond by',
                cell: (c) =>
                  c.status === 'OPEN' && new Date(c.respondBy) < new Date() ? (
                    <Badge tone="danger">{date(c.respondBy)}</Badge>
                  ) : (
                    date(c.respondBy)
                  ),
              },
              {
                key: 's',
                header: 'Status',
                cell: (c) => (
                  <Badge tone={CB_STATUS[c.status].tone}>{CB_STATUS[c.status].label}</Badge>
                ),
              },
              {
                key: 'x',
                header: '',
                cell: (c) =>
                  editable &&
                  (c.status === 'OPEN' || c.status === 'EVIDENCE_SUBMITTED') && (
                    <Btn
                      size="sm"
                      onClick={() =>
                        setEditing({
                          row: c,
                          status: c.status === 'OPEN' ? 'EVIDENCE_SUBMITTED' : 'WON',
                          evidence: c.evidence ?? '',
                          outcomeNote: c.outcomeNote ?? '',
                        })
                      }
                    >
                      Update
                    </Btn>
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
      <Dialog open={Boolean(adding)} title="Record a chargeback" onClose={() => setAdding(null)}>
        {adding && (
          <form
            className="space-y-4"
            noValidate
            onSubmit={async (e) => {
              e.preventDefault();
              const ok = await run(
                () =>
                  apiFetch('/admin/finance-ops/chargebacks', {
                    method: 'POST',
                    body: {
                      reference: adding.reference.trim(),
                      amountPaise: Math.round((adding.amount ?? 0) * 100),
                      reason: adding.reason.trim(),
                      respondBy: adding.respondBy,
                    },
                  }),
                'Chargeback recorded',
              );
              if (ok) {
                setAdding(null);
                await reload();
              }
            }}
          >
            <TextField
              label="Payment ID or order number"
              value={adding.reference}
              maxLength={60}
              onChange={(e) => setAdding({ ...adding, reference: e.target.value })}
              hint="From the gateway’s dispute email, e.g. pay_XXXXXXXX"
            />
            <NumberInput
              label="Amount disputed"
              unit="₹"
              min={1}
              value={adding.amount}
              onChange={(amount) => setAdding({ ...adding, amount })}
            />
            <TextField
              label="Reason given by the bank"
              value={adding.reason}
              maxLength={300}
              onChange={(e) => setAdding({ ...adding, reason: e.target.value })}
            />
            <TextField
              label="Respond by"
              type="date"
              value={adding.respondBy}
              min={todayIst()}
              onChange={(e) => setAdding({ ...adding, respondBy: e.target.value })}
            />
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Btn onClick={() => setAdding(null)}>Cancel</Btn>
              <Btn
                tone="primary"
                type="submit"
                disabled={
                  adding.reference.trim().length < 4 ||
                  !adding.amount ||
                  adding.reason.trim().length < 3
                }
              >
                Save
              </Btn>
            </div>
          </form>
        )}
      </Dialog>
      <Dialog
        open={Boolean(editing)}
        title={editing ? `Chargeback ${editing.row.orderNumber ?? editing.row.paymentId}` : ''}
        onClose={() => setEditing(null)}
      >
        {editing && (
          <div className="space-y-4">
            <ListSelect
              label="Status"
              value={editing.status}
              onChange={(status) => setEditing({ ...editing, status: status as ChargebackStatus })}
              options={[
                { value: 'EVIDENCE_SUBMITTED', label: 'Evidence sent to the gateway' },
                { value: 'WON', label: 'Won: money stays with us' },
                { value: 'LOST', label: 'Lost: money goes back to the customer' },
              ]}
            />
            <TextArea
              label="Evidence sent (invoice, delivery proof, OTP handover…)"
              value={editing.evidence}
              onChange={(evidence) => setEditing({ ...editing, evidence })}
              maxLength={1000}
            />
            {(editing.status === 'WON' || editing.status === 'LOST') && (
              <TextField
                label="Outcome note"
                value={editing.outcomeNote}
                maxLength={300}
                onChange={(e) => setEditing({ ...editing, outcomeNote: e.target.value })}
              />
            )}
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Btn onClick={() => setEditing(null)}>Cancel</Btn>
              <Btn
                tone="primary"
                onClick={async () => {
                  const ok = await run(
                    () =>
                      apiFetch(`/admin/finance-ops/chargebacks/${editing.row.id}`, {
                        method: 'PATCH',
                        body: {
                          status: editing.status,
                          evidence: editing.evidence || undefined,
                          outcomeNote: editing.outcomeNote || undefined,
                        },
                      }),
                    'Chargeback updated',
                  );
                  if (ok) {
                    setEditing(null);
                    await reload();
                  }
                }}
              >
                Save
              </Btn>
            </div>
          </div>
        )}
      </Dialog>
    </div>
  );
}
