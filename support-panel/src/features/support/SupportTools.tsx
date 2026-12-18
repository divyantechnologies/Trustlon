'use client';

import { useState } from 'react';
import {
  Badge,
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
  StatusBadge,
  Tabs,
  TextArea,
  Toolbar,
  useAction,
} from '@/components/ui';
import { Dialog, ListSelect, TextField } from '@/design-system';
import { useAuth } from '@/features/auth/auth-provider';
import { ApiError, apiFetch, qs } from '@/lib/http';
import { count, date, dateTime, humanize } from '@/lib/format';
import { useApi, useQueryState } from '@/lib/use-api';

export interface CannedReply {
  id: string;
  title: string;
  body: string;
  category: string | null;
  uses: number;
  updatedAt: string;
}

interface LookupResult {
  customers: Array<{
    id: string;
    name: string;
    email: string | null;
    mobile: string | null;
    kind: string;
    status: string;
    orders: number;
    openTickets: number;
    joinedAt: string;
  }>;
  partners: Array<{
    id: string;
    trustlonId: string;
    name: string;
    orgType: string;
    partnerType: string | null;
    status: string;
    city: string | null;
    contactName: string | null;
    contactEmail: string | null;
    contactMobile: string | null;
  }>;
}

export const TICKET_TOPICS = [
  'ORDER',
  'DELIVERY',
  'RETURN_REFUND',
  'PAYMENT',
  'PRODUCT',
  'ACCOUNT',
  'OTHER',
].map((value) => ({ value, label: humanize(value) }));

/** Support tools (panel design page 7): lookup, saved replies, call-masking log and CSAT surveys. */
export function SupportTools() {
  const [filters, setFilters] = useQueryState({ tab: 'lookup' });
  return (
    <div>
      <PageHeader
        title="Support tools"
        description="Find a customer or partner without seeing their full contact details, keep the replies the team sends most, log masked calls and read customer ratings."
      />
      <Tabs
        label="Support tools"
        value={filters.tab}
        onChange={(tab) => setFilters({ tab })}
        tabs={[
          { key: 'lookup', label: 'Customer and partner lookup' },
          { key: 'replies', label: 'Saved replies' },
          { key: 'calls', label: 'Call-masking log' },
          { key: 'csat', label: 'CSAT surveys' },
        ]}
      />
      {filters.tab === 'replies' ? (
        <SavedReplies />
      ) : filters.tab === 'calls' ? (
        <CallLog />
      ) : filters.tab === 'csat' ? (
        <CsatSurveys />
      ) : (
        <Lookup />
      )}
    </div>
  );
}

function Lookup() {
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<LookupResult | null>(null);
  return (
    <div className="space-y-4">
      <form
        className="flex flex-col gap-2 sm:flex-row sm:items-end"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          try {
            setResult(await apiFetch<LookupResult>(`/admin/support/lookup${qs({ q })}`));
          } catch (err) {
            setError(
              err instanceof ApiError && err.message
                ? err.message
                : 'That didn’t work. Please try again.',
            );
          } finally {
            setBusy(false);
          }
        }}
      >
        <div className="flex-1">
          <TextField
            label="Name, order number, email, mobile or Trustlon ID"
            value={q}
            maxLength={120}
            onChange={(e) => setQ(e.target.value)}
            hint="Each search is written to the audit log."
          />
        </div>
        <Btn tone="primary" type="submit" loading={busy} disabled={q.trim().length < 3}>
          Search
        </Btn>
      </form>
      {error && (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </p>
      )}
      {result && (
        <>
          <Card title={`Customers (${result.customers.length})`} padded={false}>
            <DataTable
              caption="Customers"
              rows={result.customers}
              rowKey={(c) => c.id}
              empty={<EmptyState title="No customers match" />}
              columns={[
                { key: 'n', header: 'Name', primary: true, cell: (c) => c.name },
                { key: 'k', header: 'Account', cell: (c) => c.kind },
                {
                  key: 'c',
                  header: 'Contact (masked)',
                  cell: (c) => (
                    <span className="text-xs">
                      {c.mobile}
                      <span className="block text-slate-500">{c.email}</span>
                    </span>
                  ),
                },
                { key: 'o', header: 'Orders', cell: (c) => count(c.orders), align: 'end' },
                {
                  key: 't',
                  header: 'Open tickets',
                  align: 'end',
                  cell: (c) =>
                    c.openTickets ? <Badge tone="warning">{c.openTickets}</Badge> : '0',
                },
                { key: 'j', header: 'Joined', cell: (c) => date(c.joinedAt), hideOnMobile: true },
                { key: 's', header: 'Status', cell: (c) => <StatusBadge value={c.status} /> },
              ]}
            />
          </Card>
          <Card title={`Brands and partners (${result.partners.length})`} padded={false}>
            <DataTable
              caption="Brands and partners"
              rows={result.partners}
              rowKey={(p) => p.id}
              empty={<EmptyState title="No brands or partners match" />}
              columns={[
                {
                  key: 'n',
                  header: 'Name',
                  primary: true,
                  cell: (p) => (
                    <span>
                      {p.name}
                      <span className="block font-mono text-xs text-slate-500">{p.trustlonId}</span>
                    </span>
                  ),
                },
                { key: 't', header: 'Type', cell: (p) => humanize(p.partnerType ?? p.orgType) },
                { key: 'city', header: 'City', cell: (p) => p.city ?? '—', hideOnMobile: true },
                {
                  key: 'c',
                  header: 'Contact (masked)',
                  cell: (p) => (
                    <span className="text-xs">
                      {p.contactName}
                      <span className="block text-slate-500">
                        {[p.contactMobile, p.contactEmail].filter(Boolean).join(' · ')}
                      </span>
                    </span>
                  ),
                },
                { key: 's', header: 'Status', cell: (p) => <StatusBadge value={p.status} /> },
              ]}
            />
          </Card>
        </>
      )}
    </div>
  );
}

function SavedReplies() {
  const { can } = useAuth();
  const run = useAction();
  const { data, error, reload } = useApi<CannedReply[]>('/admin/support/canned-replies');
  const [form, setForm] = useState<{
    id: string | null;
    title: string;
    body: string;
    category: string;
  } | null>(null);
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return <Loading />;
  const editable = can('customers:edit');
  return (
    <div>
      {editable && (
        <div className="mb-3 flex justify-end">
          <Btn
            tone="primary"
            size="sm"
            onClick={() => setForm({ id: null, title: '', body: '', category: '' })}
          >
            New saved reply
          </Btn>
        </div>
      )}
      <DataTable
        caption="Saved replies"
        rows={data}
        rowKey={(r) => r.id}
        empty={<EmptyState title="No saved replies yet" />}
        columns={[
          {
            key: 't',
            header: 'Reply',
            primary: true,
            cell: (r) => (
              <span>
                <span className="font-medium text-navy">{r.title}</span>
                <span className="block max-w-xl text-xs text-slate-500">{r.body}</span>
              </span>
            ),
          },
          { key: 'c', header: 'Topic', cell: (r) => (r.category ? humanize(r.category) : 'Any') },
          { key: 'u', header: 'Used', cell: (r) => count(r.uses), align: 'end' },
          {
            key: 'x',
            header: '',
            cell: (r) =>
              editable && (
                <span className="flex gap-1.5">
                  <Btn
                    size="sm"
                    onClick={() =>
                      setForm({
                        id: r.id,
                        title: r.title,
                        body: r.body,
                        category: r.category ?? '',
                      })
                    }
                  >
                    Edit
                  </Btn>
                  <Btn
                    size="sm"
                    tone="ghost"
                    onClick={() =>
                      window.confirm(`Delete “${r.title}”?`) &&
                      run(async () => {
                        await apiFetch(`/admin/support/canned-replies/${r.id}`, {
                          method: 'DELETE',
                        });
                        await reload();
                      }, 'Saved reply deleted')
                    }
                  >
                    Delete
                  </Btn>
                </span>
              ),
          },
        ]}
      />
      <Dialog
        open={Boolean(form)}
        title={form?.id ? 'Edit saved reply' : 'New saved reply'}
        onClose={() => setForm(null)}
      >
        {form && (
          <form
            className="space-y-4"
            noValidate
            onSubmit={async (e) => {
              e.preventDefault();
              const ok = await run(
                () =>
                  apiFetch(
                    form.id
                      ? `/admin/support/canned-replies/${form.id}`
                      : '/admin/support/canned-replies',
                    {
                      method: form.id ? 'PUT' : 'POST',
                      body: {
                        title: form.title,
                        body: form.body,
                        category: form.category || undefined,
                      },
                    },
                  ),
                'Saved reply saved',
              );
              if (ok) {
                setForm(null);
                await reload();
              }
            }}
          >
            <TextField
              label="Title"
              value={form.title}
              maxLength={80}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
            />
            <ListSelect
              label="Topic"
              value={form.category || 'ANY'}
              onChange={(category) =>
                setForm({ ...form, category: category === 'ANY' ? '' : category })
              }
              options={[{ value: 'ANY', label: 'Any topic' }, ...TICKET_TOPICS]}
            />
            <TextArea
              label="Reply"
              value={form.body}
              onChange={(body) => setForm({ ...form, body })}
              rows={5}
              maxLength={2000}
            />
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Btn onClick={() => setForm(null)}>Cancel</Btn>
              <Btn
                tone="primary"
                type="submit"
                disabled={form.title.trim().length < 2 || form.body.trim().length < 5}
              >
                Save
              </Btn>
            </div>
          </form>
        )}
      </Dialog>
    </div>
  );
}

/* Call-masking log */

type CallStatus = 'CONNECTED' | 'NO_ANSWER' | 'BUSY' | 'FAILED';

export interface MaskedCall {
  id: string;
  reference: string;
  party: 'CUSTOMER' | 'PARTNER';
  partyName: string;
  maskedTo: string;
  provider: string;
  status: CallStatus;
  durationSec: number;
  outcome: string;
  agentName: string | null;
  createdAt: string;
}

const CALL_STATUS: Record<CallStatus, { label: string; tone: 'success' | 'warning' | 'danger' }> = {
  CONNECTED: { label: 'Connected', tone: 'success' },
  NO_ANSWER: { label: 'No answer', tone: 'warning' },
  BUSY: { label: 'Busy', tone: 'warning' },
  FAILED: { label: 'Failed', tone: 'danger' },
};

export const callDuration = (sec: number) =>
  sec ? `${Math.floor(sec / 60)}m ${String(sec % 60).padStart(2, '0')}s` : '—';

function CallLog() {
  const { can } = useAuth();
  const [f, setF] = useQueryState({ tab: 'calls', q: '', status: '', page: '1' });
  const { data, error, loading, reload } = useApi<{
    items: MaskedCall[];
    page: number;
    total: number;
    totalPages: number;
    provider: string | null;
  }>(`/admin/support/calls${qs({ q: f.q, status: f.status, page: f.page })}`);
  const [logging, setLogging] = useState(false);
  return (
    <div className="space-y-4">
      {data && (
        <p
          className={
            data.provider
              ? 'rounded-lg bg-teal-50 px-3 py-2 text-sm text-navy'
              : 'rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800'
          }
        >
          {data.provider
            ? `Calls go through ${humanize(data.provider)}. Dial the masked number from your phone system, then log what happened here.`
            : 'No call-masking provider is switched on (Super Admin › Settings › API integrations). Calls are logged by hand until one is.'}
        </p>
      )}
      <Toolbar>
        <SearchInput
          value={f.q}
          onChange={(q) => setF({ q, page: '1' })}
          placeholder="Ticket, order, name or agent"
        />
        <FilterSelect
          label="Result"
          value={f.status as CallStatus | ''}
          onChange={(status) => setF({ status, page: '1' })}
          options={(Object.keys(CALL_STATUS) as CallStatus[]).map((value) => ({
            value,
            label: CALL_STATUS[value].label,
          }))}
        />
        {can('customers:edit') && (
          <Btn tone="primary" size="sm" onClick={() => setLogging(true)}>
            Log a call
          </Btn>
        )}
      </Toolbar>
      {error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !data ? (
        <Loading />
      ) : (
        <div className={loading ? 'opacity-60' : undefined}>
          <CallTable calls={data.items} />
          <Pagination
            page={data.page}
            totalPages={data.totalPages}
            total={data.total}
            onPage={(page) => setF({ page: String(page) })}
          />
        </div>
      )}
      <LogCallDialog
        open={logging}
        onClose={() => setLogging(false)}
        onSaved={async () => {
          setLogging(false);
          await reload();
        }}
      />
    </div>
  );
}

export function CallTable({ calls }: { calls: MaskedCall[] }) {
  return (
    <DataTable
      caption="Calls"
      rows={calls}
      rowKey={(c) => c.id}
      empty={<EmptyState title="No calls logged yet" />}
      columns={[
        { key: 'w', header: 'When', cell: (c) => dateTime(c.createdAt) },
        {
          key: 'p',
          header: 'Called',
          primary: true,
          cell: (c) => (
            <span>
              {c.partyName}
              <span className="block text-xs text-slate-500">
                {c.party === 'CUSTOMER' ? 'Customer' : 'Partner'} · {c.maskedTo}
              </span>
            </span>
          ),
        },
        { key: 'r', header: 'About', cell: (c) => <code className="text-xs">{c.reference}</code> },
        {
          key: 's',
          header: 'Result',
          cell: (c) => (
            <Badge tone={CALL_STATUS[c.status].tone}>{CALL_STATUS[c.status].label}</Badge>
          ),
        },
        {
          key: 'd',
          header: 'Length',
          cell: (c) => callDuration(c.durationSec),
          align: 'end',
          hideOnMobile: true,
        },
        {
          key: 'o',
          header: 'Outcome',
          cell: (c) => <span className="block max-w-sm text-xs">{c.outcome}</span>,
          hideOnMobile: true,
        },
        { key: 'a', header: 'Agent', cell: (c) => c.agentName ?? '—', hideOnMobile: true },
      ]}
    />
  );
}

export function LogCallDialog({
  open,
  reference: fixedReference,
  onClose,
  onSaved,
}: {
  open: boolean;
  reference?: string;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [reference, setReference] = useState(fixedReference ?? '');
  const [party, setParty] = useState<'CUSTOMER' | 'PARTNER'>('CUSTOMER');
  const [status, setStatus] = useState<CallStatus>('CONNECTED');
  const [minutes, setMinutes] = useState<number | null>(null);
  const [outcome, setOutcome] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Dialog open={open} title="Log a masked call" onClose={onClose}>
      {open && (
        <form
          className="space-y-4"
          noValidate
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError(null);
            try {
              await apiFetch('/admin/support/calls', {
                method: 'POST',
                body: {
                  reference: fixedReference ?? reference,
                  party,
                  status,
                  durationSec: Math.round((minutes ?? 0) * 60),
                  outcome,
                },
              });
              setOutcome('');
              setMinutes(null);
              await onSaved();
            } catch (err) {
              setError(
                err instanceof ApiError && err.message
                  ? err.message
                  : 'That didn’t work. Please try again.',
              );
            } finally {
              setBusy(false);
            }
          }}
        >
          {!fixedReference && (
            <TextField
              label="Ticket or order number"
              value={reference}
              maxLength={24}
              onChange={(e) => setReference(e.target.value)}
            />
          )}
          <ListSelect
            label="Who did you call?"
            value={party}
            onChange={(v) => setParty(v as 'CUSTOMER' | 'PARTNER')}
            options={[
              { value: 'CUSTOMER', label: 'Customer' },
              { value: 'PARTNER', label: 'Partner (dealer) on the order' },
            ]}
          />
          <ListSelect
            label="Result"
            value={status}
            onChange={(v) => setStatus(v as CallStatus)}
            options={(Object.keys(CALL_STATUS) as CallStatus[]).map((value) => ({
              value,
              label: CALL_STATUS[value].label,
            }))}
          />
          {status === 'CONNECTED' && (
            <NumberInput
              label="Length"
              unit="minutes"
              value={minutes}
              min={0}
              max={240}
              step={0.5}
              onChange={setMinutes}
            />
          )}
          <TextArea
            label="What was said or agreed"
            value={outcome}
            onChange={setOutcome}
            rows={3}
            maxLength={500}
          />
          {error && (
            <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
              {error}
            </p>
          )}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Btn onClick={onClose}>Cancel</Btn>
            <Btn
              tone="primary"
              type="submit"
              loading={busy}
              disabled={
                outcome.trim().length < 3 || (!fixedReference && reference.trim().length < 4)
              }
            >
              Save call
            </Btn>
          </div>
        </form>
      )}
    </Dialog>
  );
}

/* CSAT surveys */

interface CsatRow {
  id: string;
  ticketId: string;
  ticketNumber: string | null;
  subject: string | null;
  category: string | null;
  customer: string | null;
  rating: number | null;
  comment: string | null;
  sentAt: string;
  answeredAt: string | null;
}

export const stars = (rating: number) => '★'.repeat(rating) + '☆'.repeat(5 - rating);

function CsatSurveys() {
  const [f, setF] = useQueryState({ tab: 'csat', view: '', page: '1' });
  const { data, error, loading, reload } = useApi<{
    items: CsatRow[];
    page: number;
    total: number;
    totalPages: number;
    summary: {
      sent: number;
      answered: number;
      responseRate: number | null;
      average: number | null;
      satisfied: number | null;
    };
  }>(`/admin/support/csat${qs({ view: f.view, page: f.page })}`);
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return <Loading />;
  const s = data.summary;
  return (
    <div className={loading ? 'space-y-4 opacity-60' : 'space-y-4'}>
      <p className="text-sm text-slate-600">
        A one-tap survey goes to the customer in their ticket when it’s marked resolved.
        Figures are for the last 30 days.
      </p>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Surveys sent" value={count(s.sent)} />
        <Stat
          label="Answered"
          value={count(s.answered)}
          hint={s.responseRate === null ? undefined : `${s.responseRate}% response rate`}
        />
        <Stat label="Average rating" value={s.average === null ? '—' : `${s.average} / 5`} />
        <Stat
          label="Satisfied (4 or 5)"
          value={s.satisfied === null ? '—' : `${s.satisfied}%`}
          tone={s.satisfied !== null && s.satisfied < 70 ? 'alert' : 'default'}
        />
      </div>
      <Toolbar>
        <FilterSelect
          label="Show"
          value={f.view as 'answered' | 'waiting' | 'unhappy' | ''}
          onChange={(view) => setF({ view, page: '1' })}
          options={[
            { value: 'answered', label: 'Answered' },
            { value: 'unhappy', label: 'Unhappy (1 or 2)' },
            { value: 'waiting', label: 'Not answered yet' },
          ]}
        />
      </Toolbar>
      <DataTable
        caption="CSAT surveys"
        rows={data.items}
        rowKey={(r) => r.id}
        rowHref={(r) => `/disputes-tickets/${r.ticketId}`}
        empty={<EmptyState title="No surveys yet" body="They start once tickets are resolved." />}
        columns={[
          {
            key: 't',
            header: 'Ticket',
            primary: true,
            cell: (r) => (
              <span>
                <code className="text-xs">{r.ticketNumber}</code>
                <span className="block text-xs text-slate-500">{r.subject}</span>
              </span>
            ),
          },
          { key: 'c', header: 'Customer', cell: (r) => r.customer ?? '—', hideOnMobile: true },
          {
            key: 'r',
            header: 'Rating',
            cell: (r) =>
              r.rating === null ? (
                <span className="text-xs text-slate-500">Waiting</span>
              ) : (
                <span
                  className={r.rating <= 2 ? 'text-red-600' : 'text-amber-600'}
                  aria-label={`${r.rating} out of 5`}
                >
                  {stars(r.rating)}
                </span>
              ),
          },
          {
            key: 'm',
            header: 'Comment',
            cell: (r) => <span className="block max-w-sm text-xs">{r.comment ?? '—'}</span>,
            hideOnMobile: true,
          },
          { key: 's', header: 'Sent', cell: (r) => date(r.sentAt), hideOnMobile: true },
        ]}
      />
      <Pagination
        page={data.page}
        totalPages={data.totalPages}
        total={data.total}
        onPage={(page) => setF({ page: String(page) })}
      />
    </div>
  );
}
