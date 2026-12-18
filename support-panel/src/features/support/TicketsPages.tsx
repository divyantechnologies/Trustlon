'use client';

import Link from 'next/link';
import { useState } from 'react';
import {
  Badge,
  Btn,
  Card,
  DataTable,
  EmptyState,
  ErrorState,
  FilterSelect,
  KeyValues,
  Loading,
  PageHeader,
  Pagination,
  SearchInput,
  Stat,
  StatusBadge,
  TextArea,
  Toolbar,
  useAction,
} from '@/components/ui';
import { Dialog, ListSelect, TextField } from '@/design-system';
import { useAuth } from '@/features/auth/auth-provider';
import { ApiError, apiFetch, qs } from '@/lib/http';
import { count, dateTime, humanize, money } from '@/lib/format';
import { useApi, useQueryState } from '@/lib/use-api';
import { useRouter } from 'next/navigation';
import {
  type CannedReply,
  TICKET_TOPICS,
  callDuration,
  LogCallDialog,
  type MaskedCall,
  stars,
} from './SupportTools';

interface PageOf<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

/* Support tickets */

type Channel = 'APP' | 'WHATSAPP' | 'EMAIL' | 'PHONE';

const CHANNELS: Array<{ value: Channel; label: string }> = [
  { value: 'APP', label: 'App or website' },
  { value: 'WHATSAPP', label: 'WhatsApp' },
  { value: 'EMAIL', label: 'Email' },
  { value: 'PHONE', label: 'Phone' },
];

const channelLabel = (c: Channel) => CHANNELS.find((x) => x.value === c)?.label ?? c;

interface TicketRow {
  id: string;
  ticketNumber: string;
  subject: string;
  category: string;
  status: string;
  channel: Channel;
  assigneeName: string | null;
  escalatedTo: 'BRAND' | 'PLATFORM' | null;
  customer: { id: string; fullName: string; email: string | null; mobile: string | null };
  order: { id: string; orderNumber: string } | null;
  messages: number;
  lastFrom: 'CUSTOMER' | 'AGENT' | 'SYSTEM' | null;
  lastMessageAt: string;
  createdAt: string;
  acknowledgedAt: string | null;
  ackDue: string;
  resolveDue: string;
}

/** The legal timer that matters now: the 48-hour acknowledgement, then the one-month resolution. */
function LegalTimer({ t }: { t: TicketRow }) {
  const now = Date.now();
  if (t.status === 'RESOLVED' || t.status === 'CLOSED')
    return <span className="text-slate-400">—</span>;
  if (!t.acknowledgedAt) {
    const hours = Math.round((new Date(t.ackDue).getTime() - now) / 3_600_000);
    return hours < 0 ? (
      <Badge tone="danger">Reply {Math.abs(hours)} h late</Badge>
    ) : (
      <Badge tone={hours <= 12 ? 'warning' : 'neutral'}>Reply within {hours} h</Badge>
    );
  }
  const days = Math.ceil((new Date(t.resolveDue).getTime() - now) / 86_400_000);
  return days < 0 ? (
    <Badge tone="danger">Resolve {Math.abs(days)} d late</Badge>
  ) : (
    <Badge tone={days <= 5 ? 'warning' : 'neutral'}>Resolve in {days} d</Badge>
  );
}

/** "+919876543210" → "+91 98••••••10": agents see enough to tell numbers apart, not the number. */
function maskMobile(mobile: string | null): string {
  if (!mobile) return '—';
  const digits = mobile.replace(/\D/g, '');
  const local = mobile.startsWith('+91') ? digits.slice(2) : digits;
  return `${mobile.startsWith('+91') ? '+91 ' : ''}${local.slice(0, 2)}${'•'.repeat(Math.max(2, local.length - 4))}${local.slice(-2)}`;
}

interface TicketDetail {
  id: string;
  ticketNumber: string;
  subject: string;
  category: string;
  status: string;
  createdAt: string;
  channel: Channel;
  assigneeId: string | null;
  assigneeName: string | null;
  escalatedTo: 'BRAND' | 'PLATFORM' | null;
  escalationNote: string | null;
  escalatedAt: string | null;
  user: { id: string; fullName: string; email: string | null; mobile: string | null };
  order: { id: string; orderNumber: string; totalPaise: number; placedAt: string } | null;
  messages: Array<{
    id: string;
    authorType: 'CUSTOMER' | 'AGENT' | 'SYSTEM';
    authorName: string;
    body: string;
    createdAt: string;
    attachments: Array<{ id: string; fileName: string }>;
  }>;
  csat: {
    rating: number | null;
    comment: string | null;
    sentAt: string;
    answeredAt: string | null;
  } | null;
  calls: MaskedCall[];
}

const TICKET_STATUSES = [
  { value: 'OPEN', label: 'Open' },
  { value: 'IN_PROGRESS', label: 'In progress' },
  { value: 'AWAITING_CUSTOMER', label: 'Waiting for customer' },
  { value: 'RESOLVED', label: 'Resolved' },
  { value: 'CLOSED', label: 'Closed' },
];

const CATEGORIES = [
  'ORDER',
  'DELIVERY',
  'RETURN_REFUND',
  'PAYMENT',
  'PRODUCT',
  'ACCOUNT',
  'OTHER',
].map((value) => ({
  value,
  label: humanize(value),
}));

/** Tickets and disputes (panel design page 7; SRS support-panel/disputes-tickets). */
export function TicketsPage() {
  const [filters, setFilters] = useQueryState({
    q: '',
    status: '',
    category: '',
    channel: '',
    mine: '',
    state: 'open',
    page: '1',
  });
  const { can } = useAuth();
  const router = useRouter();
  const [creating, setCreating] = useState(false);
  const { data, error, reload } = useApi<
    PageOf<TicketRow> & {
      totals: Record<string, number>;
      byChannel: Partial<Record<Channel, number>>;
      mine: number;
    }
  >(
    `/admin/tickets${qs({
      q: filters.q,
      status: filters.status,
      category: filters.category,
      channel: filters.channel,
      assignee: filters.mine === 'me' || filters.mine === 'none' ? filters.mine : undefined,
      flag: filters.mine === 'escalated' ? 'escalated' : undefined,
      page: filters.page,
      state: !filters.status && filters.state === 'open' ? 'open' : undefined,
      pageSize: 25,
    })}`,
  );
  return (
    <div>
      <PageHeader
        title="Tickets and disputes"
        description="Every customer ticket with the legal timers: acknowledge within 48 hours, resolve within a month. Open one to read the conversation and reply."
        actions={
          can('customers:edit') && (
            <Btn tone="primary" size="sm" onClick={() => setCreating(true)}>
              Log a WhatsApp, email or phone request
            </Btn>
          )
        }
      />
      {data && (
        <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat
            label="Open"
            value={count(data.totals.OPEN)}
            tone={data.totals.OPEN ? 'alert' : 'default'}
          />
          <Stat label="In progress" value={count(data.totals.IN_PROGRESS)} />
          <Stat label="Waiting for customer" value={count(data.totals.AWAITING_CUSTOMER)} />
          <Stat label="Resolved" value={count(data.totals.RESOLVED)} />
        </div>
      )}
      {data && (
        <p className="mb-3 flex flex-wrap gap-2 text-xs text-slate-600">
          <span className="font-medium text-navy">Open by channel:</span>
          {CHANNELS.map((c) => (
            <button
              key={c.value}
              type="button"
              onClick={() => setFilters({ channel: filters.channel === c.value ? '' : c.value, page: '1' })}
              className={
                filters.channel === c.value
                  ? 'rounded-full bg-navy px-2.5 py-0.5 text-white'
                  : 'rounded-full bg-slate-100 px-2.5 py-0.5 hover:bg-slate-200'
              }
            >
              {c.label} {count(data.byChannel[c.value] ?? 0)}
            </button>
          ))}
          <span className="ms-auto">Assigned to you: {count(data.mine)}</span>
        </p>
      )}
      <Toolbar>
        <SearchInput
          label="Search tickets"
          placeholder="Ticket, subject, customer or order"
          value={filters.q}
          onChange={(q) => setFilters({ q, page: '1' })}
        />
        <FilterSelect
          label="Status"
          value={filters.status || (filters.state === 'open' ? 'OPEN_ALL' : '')}
          onChange={(v) =>
            v === 'OPEN_ALL'
              ? setFilters({ status: '', state: 'open', page: '1' })
              : setFilters({ status: v, state: v ? '' : 'all', page: '1' })
          }
          options={[{ value: 'OPEN_ALL', label: 'Not resolved yet' }, ...TICKET_STATUSES]}
        />
        <FilterSelect
          label="Topic"
          value={filters.category}
          onChange={(category) => setFilters({ category, page: '1' })}
          options={CATEGORIES}
        />
        <FilterSelect
          label="Owner"
          value={filters.mine as 'me' | 'none' | 'escalated' | ''}
          onChange={(mine) => setFilters({ mine, page: '1' })}
          options={[
            { value: 'me', label: 'Assigned to me' },
            { value: 'none', label: 'Not assigned' },
            { value: 'escalated', label: 'Escalated' },
          ]}
        />
      </Toolbar>
      {error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !data ? (
        <Loading />
      ) : (
        <>
          <DataTable
            caption="Tickets"
            rows={data.items}
            rowKey={(t) => t.id}
            rowHref={(t) => `/disputes-tickets/${t.id}`}
            empty={<EmptyState title="No tickets" />}
            columns={[
              {
                key: 't',
                header: 'Ticket',
                primary: true,
                cell: (t) => (
                  <span>
                    <span className="font-medium text-navy">{t.subject}</span>
                    <span className="block text-xs text-slate-500">
                      {t.ticketNumber} · {humanize(t.category)} · {channelLabel(t.channel)}
                    </span>
                    {t.escalatedTo && (
                      <Badge tone="danger" className="mt-1">
                        Escalated to {t.escalatedTo === 'BRAND' ? 'brand' : 'platform'}
                      </Badge>
                    )}
                  </span>
                ),
              },
              { key: 'c', header: 'Customer', cell: (t) => t.customer.fullName },
              {
                key: 'a',
                header: 'Owner',
                cell: (t) => t.assigneeName ?? <span className="text-slate-400">Nobody</span>,
                hideOnMobile: true,
              },
              {
                key: 'o',
                header: 'Order',
                cell: (t) => t.order?.orderNumber ?? '—',
                hideOnMobile: true,
              },
              {
                key: 'l',
                header: 'Last message',
                cell: (t) => (
                  <span>
                    {dateTime(t.lastMessageAt)}
                    {t.lastFrom === 'CUSTOMER' && (
                      <Badge tone="warning" className="ms-1.5">
                        Customer replied
                      </Badge>
                    )}
                  </span>
                ),
              },
              { key: 'timer', header: 'Legal timer', cell: (t) => <LegalTimer t={t} /> },
              { key: 's', header: 'Status', cell: (t) => <StatusBadge value={t.status} /> },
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
      <NewTicketDialog
        open={creating}
        onClose={() => setCreating(false)}
        onCreated={(id) => router.push(`/disputes-tickets/${id}`)}
      />
    </div>
  );
}

function NewTicketDialog({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const [f, setF] = useState({
    customer: '',
    channel: 'WHATSAPP',
    category: 'ORDER',
    subject: '',
    message: '',
    orderNumber: '',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ field?: string; message: string } | null>(null);
  return (
    <Dialog open={open} title="Log a request" onClose={onClose}>
      {open && (
        <form
          className="space-y-4"
          noValidate
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError(null);
            try {
              const t = await apiFetch<{ id: string }>('/admin/tickets', {
                method: 'POST',
                body: { ...f, orderNumber: f.orderNumber.trim() || undefined },
              });
              onCreated(t.id);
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
            label="Came in on"
            value={f.channel}
            onChange={(channel) => setF({ ...f, channel })}
            options={CHANNELS.filter((c) => c.value !== 'APP')}
          />
          <TextField
            label="Customer’s mobile number or email"
            value={f.customer}
            maxLength={120}
            onChange={(e) => setF({ ...f, customer: e.target.value })}
            error={error?.field === 'customer' ? error.message : undefined}
          />
          <TextField
            label="Order number (optional)"
            value={f.orderNumber}
            maxLength={20}
            onChange={(e) => setF({ ...f, orderNumber: e.target.value })}
            error={error?.field === 'orderNumber' ? error.message : undefined}
          />
          <ListSelect
            label="Topic"
            value={f.category}
            onChange={(category) => setF({ ...f, category })}
            options={TICKET_TOPICS}
          />
          <TextField
            label="Subject"
            value={f.subject}
            maxLength={120}
            onChange={(e) => setF({ ...f, subject: e.target.value })}
          />
          <TextArea
            label="What the customer said"
            value={f.message}
            onChange={(message) => setF({ ...f, message })}
            rows={4}
            maxLength={4000}
          />
          {error && !['customer', 'orderNumber'].includes(error.field ?? '') && (
            <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
              {error.message}
            </p>
          )}
          <p className="text-xs text-slate-500">The ticket is assigned to you.</p>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Btn onClick={onClose}>Cancel</Btn>
            <Btn
              tone="primary"
              type="submit"
              loading={busy}
              disabled={
                f.customer.trim().length < 5 ||
                f.subject.trim().length < 3 ||
                f.message.trim().length < 5
              }
            >
              Create ticket
            </Btn>
          </div>
        </form>
      )}
    </Dialog>
  );
}

/** One ticket: the conversation, a reply box and the status. */
export function TicketDetailPage({ id }: { id: string }) {
  const { can } = useAuth();
  const run = useAction();
  const { data, error, reload, setData } = useApi<TicketDetail>(`/admin/tickets/${id}`);
  const [reply, setReply] = useState('');
  const [after, setAfter] = useState('AWAITING_CUSTOMER');
  const { data: saved } = useApi<CannedReply[]>('/admin/support/canned-replies');
  const [calling, setCalling] = useState(false);
  const [escalating, setEscalating] = useState(false);
  const { profile } = useAuth();
  const me = profile?.user;
  const { data: agents } = useApi<Array<{ id: string; fullName: string }>>(
    can('customers:edit') ? '/admin/tickets/agents' : null,
  );
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return <Loading />;
  const editable = can('customers:edit');
  return (
    <div>
      <PageHeader
        back={{ href: '/disputes-tickets', label: 'Tickets and disputes' }}
        title={data.subject}
        description={`${data.ticketNumber} · ${humanize(data.category)} · came in on ${channelLabel(data.channel)} · opened ${dateTime(data.createdAt)}`}
        meta={<StatusBadge value={data.status} />}
      />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[2fr_1fr]">
        <Card title="Conversation">
          <ol className="space-y-3">
            {data.messages.map((m) => (
              <li
                key={m.id}
                className={
                  m.authorType === 'CUSTOMER'
                    ? 'me-8 rounded-lg bg-slate-50 p-3'
                    : m.authorType === 'AGENT'
                      ? 'ms-8 rounded-lg bg-teal-50 p-3'
                      : 'rounded-lg border border-dashed border-slate-200 p-3 text-slate-600'
                }
              >
                <p className="mb-1 text-xs font-medium text-slate-500">
                  {m.authorName} · {dateTime(m.createdAt)}
                </p>
                <p className="whitespace-pre-wrap text-sm text-navy">{m.body}</p>
                {m.attachments.length > 0 && (
                  <p className="mt-1 text-xs text-slate-500">
                    Attached: {m.attachments.map((a) => a.fileName).join(', ')}
                  </p>
                )}
              </li>
            ))}
          </ol>
          {editable && data.status !== 'CLOSED' && (
            <form
              className="mt-4 space-y-3 border-t border-slate-100 pt-4"
              onSubmit={async (e) => {
                e.preventDefault();
                const result = await run(
                  () =>
                    apiFetch<TicketDetail>(`/admin/tickets/${id}/reply`, {
                      method: 'POST',
                      body: { message: reply, status: after },
                    }),
                  'Reply sent',
                );
                if (result) {
                  setData(result);
                  setReply('');
                }
              }}
            >
              {saved && saved.length > 0 && (
                <ListSelect
                  label="Insert a saved reply"
                  searchable
                  value=""
                  placeholder="Choose a saved reply"
                  onChange={(replyId) => {
                    const picked = saved.find((r) => r.id === replyId);
                    if (!picked) return;
                    setReply((text) =>
                      text.trim() ? `${text.trim()}\n\n${picked.body}` : picked.body,
                    );
                    void apiFetch(`/admin/support/canned-replies/${picked.id}/use`, {
                      method: 'POST',
                    }).catch(() => undefined);
                  }}
                  options={saved
                    .filter((r) => !r.category || r.category === data.category)
                    .map((r) => ({ value: r.id, label: r.title }))}
                />
              )}
              <TextArea
                label="Reply to the customer"
                value={reply}
                onChange={setReply}
                rows={4}
                maxLength={4000}
              />
              <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
                <ListSelect
                  label="Then"
                  value={after}
                  onChange={setAfter}
                  options={[
                    { value: 'AWAITING_CUSTOMER', label: 'Wait for the customer' },
                    { value: 'IN_PROGRESS', label: 'Keep in progress' },
                    { value: 'RESOLVED', label: 'Mark resolved' },
                  ]}
                />
                <Btn tone="primary" type="submit" disabled={reply.trim().length < 2}>
                  Send reply
                </Btn>
              </div>
            </form>
          )}
        </Card>
        <div className="space-y-4">
          <Card title="Customer">
            <KeyValues
              columns={1}
              items={[
                ['Name', <span key="n">{data.user.fullName}</span>],

                ['Mobile', maskMobile(data.user.mobile)],
                [
                  'Order',
                  data.order ? (
                    <Link
                      key="o"
                      href={`/orders/${data.order.id}`}
                      className="text-teal-600 hover:underline"
                    >
                      {data.order.orderNumber} · {money(data.order.totalPaise)}
                    </Link>
                  ) : (
                    '—'
                  ),
                ],
              ]}
            />
          </Card>
          {editable && (
            <Card title="Status">
              <ListSelect
                label="Ticket status"
                value={data.status}
                onChange={(status) =>
                  run(
                    async () =>
                      setData(
                        await apiFetch<TicketDetail>(`/admin/tickets/${id}/status`, {
                          method: 'POST',
                          body: { status },
                        }),
                      ),
                    'Status changed',
                  )
                }
                options={TICKET_STATUSES}
              />
            </Card>
          )}
          <Card title="Owner and escalation">
            <div className="space-y-3 text-sm">
              {editable ? (
                <ListSelect
                  label="Assigned to"
                  value={data.assigneeId ?? 'NONE'}
                  onChange={(assigneeId) =>
                    run(
                      async () =>
                        setData(
                          await apiFetch<TicketDetail>(`/admin/tickets/${id}/assign`, {
                            method: 'POST',
                            body: { assigneeId: assigneeId === 'NONE' ? undefined : assigneeId },
                          }),
                        ),
                      'Ticket assigned',
                    )
                  }
                  options={[
                    { value: 'NONE', label: 'Nobody' },
                    ...(agents ?? []).map((a) => ({
                      value: a.id,
                      label: a.id === me?.id ? `${a.fullName} (you)` : a.fullName,
                    })),
                  ]}
                />
              ) : (
                <p>Assigned to {data.assigneeName ?? 'nobody'}</p>
              )}
              {data.escalatedTo ? (
                <div className="rounded-lg bg-red-50 p-3 text-red-800">
                  <p className="font-semibold">
                    Escalated to {data.escalatedTo === 'BRAND' ? 'the brand' : 'the platform team'}
                  </p>
                  <p className="mt-1 text-xs">{data.escalationNote}</p>
                  <p className="mt-1 text-xs opacity-75">{dateTime(data.escalatedAt)}</p>
                </div>
              ) : (
                editable &&
                data.status !== 'CLOSED' && (
                  <Btn size="sm" onClick={() => setEscalating(true)}>
                    Escalate
                  </Btn>
                )
              )}
            </div>
          </Card>
          <Card
            title="Calls"
            actions={
              editable && (
                <Btn size="sm" onClick={() => setCalling(true)}>
                  Log a call
                </Btn>
              )
            }
          >
            {data.calls.length ? (
              <ul className="space-y-3 text-sm">
                {data.calls.map((c) => (
                  <li key={c.id}>
                    <span className="font-medium text-navy">
                      {c.party === 'CUSTOMER' ? 'Customer' : c.partyName}
                    </span>{' '}
                    <span className="text-xs text-slate-500">
                      · {humanize(c.status)} · {callDuration(c.durationSec)} ·{' '}
                      {dateTime(c.createdAt)}
                    </span>
                    <p className="text-xs text-slate-600">{c.outcome}</p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-slate-500">
                No calls yet. Calls use the masked number, never the customer’s own.
              </p>
            )}
          </Card>
          <Card title="Customer rating">
            {!data.csat ? (
              <p className="text-sm text-slate-500">
                A survey goes to the customer when the ticket is marked resolved.
              </p>
            ) : data.csat.rating === null ? (
              <p className="text-sm text-slate-500">
                Survey sent {dateTime(data.csat.sentAt)}, not answered yet.
              </p>
            ) : (
              <div className="text-sm">
                <p
                  className={data.csat.rating <= 2 ? 'text-lg text-red-600' : 'text-lg text-amber-600'}
                  aria-label={`${data.csat.rating} out of 5`}
                >
                  {stars(data.csat.rating)}
                </p>
                {data.csat.comment && <p className="mt-1 text-slate-600">“{data.csat.comment}”</p>}
                <p className="mt-1 text-xs text-slate-500">{dateTime(data.csat.answeredAt)}</p>
              </div>
            )}
          </Card>
        </div>
      </div>
      <EscalateDialog
        open={escalating}
        onClose={() => setEscalating(false)}
        onDone={async (to, note) => {
          const updated = await run(
            () =>
              apiFetch<TicketDetail>(`/admin/tickets/${id}/escalate`, {
                method: 'POST',
                body: { to, note },
              }),
            'Ticket escalated',
          );
          if (updated) {
            setData(updated);
            setEscalating(false);
          }
        }}
      />
      <LogCallDialog
        open={calling}
        reference={data.ticketNumber}
        onClose={() => setCalling(false)}
        onSaved={async () => {
          setCalling(false);
          await reload();
        }}
      />
    </div>
  );
}

function EscalateDialog({
  open,
  onClose,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  onDone: (to: 'BRAND' | 'PLATFORM', note: string) => Promise<void>;
}) {
  const [to, setTo] = useState<'BRAND' | 'PLATFORM'>('BRAND');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open={open} title="Escalate this ticket" onClose={onClose}>
      {open && (
        <form
          className="space-y-4"
          noValidate
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            await onDone(to, note);
            setBusy(false);
          }}
        >
          <ListSelect
            label="Escalate to"
            value={to}
            onChange={(v) => setTo(v as 'BRAND' | 'PLATFORM')}
            options={[
              { value: 'BRAND', label: 'The brand’s team (product, warranty, authenticity)' },
              { value: 'PLATFORM', label: 'Trustlon platform team (payments, policy, legal)' },
            ]}
          />
          <TextArea
            label="What they need to look at"
            value={note}
            onChange={setNote}
            rows={3}
            maxLength={500}
          />
          <p className="text-xs text-slate-500">
            The customer sees a short note that their request was passed on.
          </p>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Btn onClick={onClose}>Cancel</Btn>
            <Btn tone="primary" type="submit" loading={busy} disabled={note.trim().length < 3}>
              Escalate
            </Btn>
          </div>
        </form>
      )}
    </Dialog>
  );
}
