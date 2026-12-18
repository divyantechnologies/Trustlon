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
  Loading,
  NumberInput,
  PageHeader,
  Pagination,
  SearchInput,
  Stat,
  StatusBadge,
  TextArea,
  Toggle,
  Toolbar,
  useAction,
} from '@/components/ui';
import { Checkbox, Dialog, ListSelect, TextField } from '@/design-system';
import { useAuth } from '@/features/auth/auth-provider';
import { apiDownload, apiFetch, qs } from '@/lib/http';
import {
  count,
  date,
  dateTime,
  humanize,
  money,
  moneyWhole,
  shiftDate,
  todayIst,
} from '@/lib/format';
import { useApi, useQueryState } from '@/lib/use-api';
import type { PageOf, PlanRow } from './types';
import { orgTypeLabel } from './types';

function Actions({ children }: { children: React.ReactNode }) {
  return <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">{children}</div>;
}

/* Category compliance */

const REQUIREMENTS = [
  { value: 'FSSAI', label: 'FSSAI licence' },
  { value: 'BIS', label: 'BIS certification' },
  { value: 'DRUG_LICENCE', label: 'Drug licence' },
  { value: 'LEGAL_METROLOGY', label: 'Legal Metrology declarations' },
  { value: 'OTHER', label: 'Other' },
];

interface Rule {
  id: string;
  requirement: string;
  declarations: string[];
  holdListings: boolean;
  category: { id: string; name: string };
}

/** Category compliance (panel design page 3): licences and declarations each category needs. */
export function ComplianceRulesPage() {
  const { can } = useAuth();
  const run = useAction();
  const { data, error, reload } = useApi<{ items: Rule[] }>('/admin/governance/compliance-rules');
  const { data: cats } = useApi<{ items: Array<{ id: string; name: string; depth: number }> }>(
    '/admin/categories',
  );
  const [form, setForm] = useState<{
    categoryId: string;
    requirement: string;
    declarations: string;
    holdListings: boolean;
  } | null>(null);
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return <Loading />;
  const editable = can('catalog:edit');
  return (
    <div>
      <PageHeader
        title="Category compliance"
        description="What a listing in each category must carry before it goes live. Listings missing a licence are held for moderation when “Hold listings” is on."
        actions={
          editable && (
            <Btn
              tone="primary"
              size="sm"
              onClick={() =>
                setForm({
                  categoryId: '',
                  requirement: 'FSSAI',
                  declarations: '',
                  holdListings: true,
                })
              }
            >
              Add rule
            </Btn>
          )
        }
      />
      <DataTable
        caption="Compliance rules"
        rows={data.items}
        rowKey={(r) => r.id}
        empty={
          <EmptyState
            title="No rules yet"
            body="Add one for categories like food, cosmetics or electronics."
          />
        }
        columns={[
          { key: 'cat', header: 'Category', primary: true, cell: (r) => r.category.name },
          {
            key: 'req',
            header: 'Requirement',
            cell: (r) =>
              REQUIREMENTS.find((x) => x.value === r.requirement)?.label ?? r.requirement,
          },
          {
            key: 'decl',
            header: 'Declarations',
            cell: (r) => r.declarations.join(', ') || '—',
            hideOnMobile: true,
          },
          {
            key: 'hold',
            header: 'Hold listings',
            cell: (r) => (r.holdListings ? <Badge tone="warning">Yes</Badge> : 'No'),
          },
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
                        categoryId: r.category.id,
                        requirement: r.requirement,
                        declarations: r.declarations.join('\n'),
                        holdListings: r.holdListings,
                      })
                    }
                  >
                    Edit
                  </Btn>
                  {can('catalog:delete') && (
                    <Btn
                      size="sm"
                      tone="ghost"
                      onClick={() =>
                        window.confirm('Delete this rule?') &&
                        run(async () => {
                          await apiFetch(`/admin/governance/compliance-rules/${r.id}`, {
                            method: 'DELETE',
                          });
                          await reload();
                        }, 'Rule deleted')
                      }
                    >
                      Delete
                    </Btn>
                  )}
                </span>
              ),
          },
        ]}
      />
      <Dialog open={Boolean(form)} title="Compliance rule" onClose={() => setForm(null)}>
        {form && (
          <form
            className="space-y-4"
            noValidate
            onSubmit={async (e) => {
              e.preventDefault();
              const ok = await run(
                () =>
                  apiFetch('/admin/governance/compliance-rules', {
                    method: 'POST',
                    body: {
                      categoryId: form.categoryId,
                      requirement: form.requirement,
                      declarations: form.declarations
                        .split('\n')
                        .map((d) => d.trim())
                        .filter(Boolean),
                      holdListings: form.holdListings,
                    },
                  }),
                'Rule saved',
              );
              if (ok !== undefined) {
                setForm(null);
                await reload();
              }
            }}
          >
            <ListSelect
              label="Category"
              searchable
              value={form.categoryId}
              onChange={(categoryId) => setForm({ ...form, categoryId })}
              placeholder="Choose a category"
              options={(cats?.items ?? []).map((c) => ({
                value: c.id,
                label: `${'— '.repeat(c.depth)}${c.name}`,
              }))}
            />
            <ListSelect
              label="Requirement"
              value={form.requirement}
              onChange={(requirement) => setForm({ ...form, requirement })}
              options={REQUIREMENTS}
            />
            <TextArea
              label="Declarations the listing must show (one per line)"
              value={form.declarations}
              onChange={(declarations) => setForm({ ...form, declarations })}
              rows={4}
              placeholder={'Net quantity\nBest before date\nManufacturer address'}
            />
            <Toggle
              label="Hold listings without it"
              description="New and edited listings in this category wait for moderation."
              checked={form.holdListings}
              onChange={(holdListings) => setForm({ ...form, holdListings })}
            />
            <Actions>
              <Btn onClick={() => setForm(null)}>Cancel</Btn>
              <Btn tone="primary" type="submit" disabled={!form.categoryId}>
                Save rule
              </Btn>
            </Actions>
          </form>
        )}
      </Dialog>
    </div>
  );
}

/* SLA breaches */

interface SlaRow {
  vendorId: string;
  organizationId: string | null;
  name: string;
  orgType: string;
  partnerType: string | null;
  orders: number;
  lateAcceptance: number;
  lateDelivery: number;
  waitingNow: number;
  breaches: number;
  breachRatePercent: number;
}

/** SLA breaches (panel design page 3, Commerce monitor): late acceptance and late delivery. */
export function SlaPage() {
  const [range, setRange] = useQueryState({ from: shiftDate(todayIst(), -29), to: todayIst() });
  const { data, error, reload } = useApi<{ acceptMinutes: number; items: SlaRow[] }>(
    `/admin/governance/sla${qs(range)}`,
  );
  return (
    <div>
      <PageHeader
        title="SLA breaches"
        description="Orders accepted later than the acceptance time, delivered after the promised date, or still waiting. Worst first."
      />
      <Toolbar>
        <TextField
          label="From"
          type="date"
          value={range.from}
          max={range.to}
          onChange={(e) => setRange({ from: e.target.value })}
        />
        <TextField
          label="To"
          type="date"
          value={range.to}
          min={range.from}
          max={todayIst()}
          onChange={(e) => setRange({ to: e.target.value })}
        />
      </Toolbar>
      {error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !data ? (
        <Loading />
      ) : (
        <>
          <p className="mb-3 text-sm text-slate-600">
            Acceptance time: {data.acceptMinutes} minutes (change it in Hyperlocal and routing
            rules).
          </p>
          <DataTable
            caption="SLA by organization"
            rows={data.items}
            rowKey={(r) => r.vendorId}
            rowHref={(r) =>
              r.organizationId ? `/organizations/${r.organizationId}` : `/vendors/${r.vendorId}`
            }
            empty={<EmptyState title="No orders in this period" />}
            columns={[
              { key: 'name', header: 'Organization', primary: true, cell: (r) => r.name },
              { key: 'type', header: 'Type', cell: (r) => orgTypeLabel(r), hideOnMobile: true },
              { key: 'orders', header: 'Orders', cell: (r) => count(r.orders), align: 'end' },
              {
                key: 'la',
                header: 'Late acceptance',
                cell: (r) => count(r.lateAcceptance),
                align: 'end',
              },
              {
                key: 'ld',
                header: 'Late delivery',
                cell: (r) => count(r.lateDelivery),
                align: 'end',
              },
              { key: 'w', header: 'Waiting now', cell: (r) => count(r.waitingNow), align: 'end' },
              {
                key: 'rate',
                header: 'Breach rate',
                align: 'end',
                cell: (r) => (
                  <Badge
                    tone={
                      r.breachRatePercent >= 10
                        ? 'danger'
                        : r.breachRatePercent >= 5
                          ? 'warning'
                          : 'success'
                    }
                  >
                    {r.breachRatePercent}%
                  </Badge>
                ),
              },
            ]}
          />
        </>
      )}
    </div>
  );
}

/* Grievance officer desk */

interface Grievance {
  id: string;
  ticketNumber: string;
  subject: string;
  category: string;
  status: string;
  customer: { id: string; fullName: string } | null;
  createdAt: string;
  acknowledgedAt: string | null;
  ackDue: string;
  resolveDue: string;
  ackBreached: boolean;
  resolveBreached: boolean;
  hoursToAck: number | null;
}

/** Grievance officer desk (Consumer Protection (E-Commerce) Rules: acknowledge in 48 hours, resolve in 30 days). */
export function GrievancesPage() {
  const { can } = useAuth();
  const run = useAction();
  const [filters, setFilters] = useQueryState({ q: '', breachedOnly: '', page: '1' });
  const { data, error, reload } = useApi<
    PageOf<Grievance> & { totals: { open: number; notAcknowledged: number; breached: number } }
  >(`/admin/governance/grievances${qs({ ...filters, pageSize: 25 })}`);
  const [ack, setAck] = useState<{ row: Grievance; message: string } | null>(null);
  return (
    <div>
      <PageHeader
        title="Grievance officer desk"
        description="Open customer complaints with the legal timers: acknowledge within 48 hours, resolve within 30 days."
      />
      {data && (
        <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Stat label="Open" value={count(data.totals.open)} />
          <Stat
            label="Not acknowledged"
            value={count(data.totals.notAcknowledged)}
            tone={data.totals.notAcknowledged ? 'alert' : 'default'}
          />
          <Stat
            label="Past a deadline"
            value={count(data.totals.breached)}
            tone={data.totals.breached ? 'alert' : 'default'}
          />
        </div>
      )}
      <Toolbar>
        <SearchInput
          label="Search grievances"
          placeholder="Ticket, subject or customer"
          value={filters.q}
          onChange={(q) => setFilters({ q, page: '1' })}
        />
        <FilterSelect
          label="Show"
          value={filters.breachedOnly}
          onChange={(breachedOnly) => setFilters({ breachedOnly, page: '1' })}
          options={[{ value: 'true', label: 'Past a deadline' }]}
        />
      </Toolbar>
      {error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !data ? (
        <Loading />
      ) : (
        <>
          <DataTable
            caption="Grievances"
            rows={data.items}
            rowKey={(g) => g.id}
            empty={<EmptyState title="No open grievances" />}
            columns={[
              {
                key: 't',
                header: 'Ticket',
                primary: true,
                cell: (g) => (
                  <span>
                    <span className="font-medium text-navy">{g.ticketNumber}</span>
                    <span className="block text-xs text-slate-500">{g.subject}</span>
                  </span>
                ),
              },
              {
                key: 'c',
                header: 'Customer',
                cell: (g) => g.customer?.fullName ?? '—',
                hideOnMobile: true,
              },
              { key: 'opened', header: 'Opened', cell: (g) => dateTime(g.createdAt) },
              {
                key: 'ack',
                header: 'Acknowledged',
                cell: (g) =>
                  g.acknowledgedAt ? (
                    <Badge tone={g.ackBreached ? 'warning' : 'success'}>
                      {dateTime(g.acknowledgedAt)}
                    </Badge>
                  ) : g.ackBreached ? (
                    <Badge tone="danger">Overdue</Badge>
                  ) : (
                    <Badge tone="warning">{g.hoursToAck} h left</Badge>
                  ),
              },
              {
                key: 'res',
                header: 'Resolve by',
                cell: (g) => (
                  <Badge tone={g.resolveBreached ? 'danger' : 'neutral'}>
                    {date(g.resolveDue)}
                  </Badge>
                ),
              },
              {
                key: 'x',
                header: '',
                cell: (g) =>
                  !g.acknowledgedAt &&
                  can('compliance:edit') && (
                    <Btn
                      size="sm"
                      onClick={() =>
                        setAck({
                          row: g,
                          message: `We have received your complaint ${g.ticketNumber} and are looking into it. We will update you within 30 days at the latest.`,
                        })
                      }
                    >
                      Acknowledge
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
      <Dialog open={Boolean(ack)} title="Acknowledge grievance" onClose={() => setAck(null)}>
        {ack && (
          <div className="space-y-4">
            <TextArea
              label="Message to the customer"
              value={ack.message}
              onChange={(message) => setAck({ ...ack, message })}
              rows={5}
              maxLength={2000}
            />
            <Actions>
              <Btn onClick={() => setAck(null)}>Cancel</Btn>
              <Btn
                tone="primary"
                onClick={async () => {
                  const ok = await run(
                    () =>
                      apiFetch(`/admin/governance/grievances/${ack.row.id}/acknowledge`, {
                        method: 'POST',
                        body: { message: ack.message },
                      }),
                    'Acknowledged; the customer can see your reply',
                  );
                  if (ok) {
                    setAck(null);
                    await reload();
                  }
                }}
              >
                Send acknowledgement
              </Btn>
            </Actions>
          </div>
        )}
      </Dialog>
    </div>
  );
}

/* DPDP requests */

interface DataRequestRow {
  id: string;
  type: 'ACCESS' | 'CORRECTION' | 'ERASURE';
  status: 'OPEN' | 'DONE' | 'REJECTED';
  details: string | null;
  dueAt: string;
  resolution: string | null;
  resolvedAt: string | null;
  createdAt: string;
  overdue: boolean;
  customer: { id: string; fullName: string; email: string | null; mobile: string | null } | null;
}

const REQUEST_TYPES = [
  { value: 'ACCESS', label: 'Access: a copy of their data' },
  { value: 'CORRECTION', label: 'Correction' },
  { value: 'ERASURE', label: 'Erasure' },
];

/** DPDP requests (Digital Personal Data Protection Act): access, correction and erasure. */
export function DataRequestsPage() {
  const { can } = useAuth();
  const run = useAction();
  const [filters, setFilters] = useQueryState({ status: 'OPEN', page: '1' });
  const { data, error, reload } = useApi<PageOf<DataRequestRow> & { selfServiceErasures: number }>(
    `/admin/governance/data-requests${qs({ ...filters, pageSize: 25 })}`,
  );
  const [adding, setAdding] = useState<{ customer: string; type: string; details: string } | null>(
    null,
  );
  const [resolving, setResolving] = useState<{
    row: DataRequestRow;
    status: 'DONE' | 'REJECTED';
    resolution: string;
  } | null>(null);
  const editable = can('compliance:edit');
  return (
    <div>
      <PageHeader
        title="DPDP requests"
        description="Customers’ requests to see, correct or erase their personal data. Each one is due 30 days after it came in."
        actions={
          editable && (
            <Btn
              tone="primary"
              size="sm"
              onClick={() => setAdding({ customer: '', type: 'ACCESS', details: '' })}
            >
              Log a request
            </Btn>
          )
        }
      />
      {data && (
        <p className="mb-3 text-sm text-slate-600">
          {count(data.selfServiceErasures)} customers deleted their accounts themselves from account
          settings; those don’t need an entry here.
        </p>
      )}
      <Toolbar>
        <FilterSelect
          label="Status"
          value={filters.status}
          onChange={(status) => setFilters({ status, page: '1' })}
          options={[
            { value: 'OPEN', label: 'Open' },
            { value: 'DONE', label: 'Done' },
            { value: 'REJECTED', label: 'Rejected' },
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
            caption="DPDP requests"
            rows={data.items}
            rowKey={(r) => r.id}
            empty={<EmptyState title="No requests" />}
            columns={[
              {
                key: 'c',
                header: 'Customer',
                primary: true,
                cell: (r) =>
                  r.customer ? (
                    <Link
                      href={`/customers/${r.customer.id}`}
                      className="font-medium text-navy hover:underline"
                    >
                      {r.customer.fullName}
                    </Link>
                  ) : (
                    'Deleted account'
                  ),
              },
              { key: 't', header: 'Request', cell: (r) => humanize(r.type) },
              { key: 'd', header: 'Details', cell: (r) => r.details ?? '—', hideOnMobile: true },
              {
                key: 'due',
                header: 'Due',
                cell: (r) =>
                  r.status === 'OPEN' ? (
                    <Badge tone={r.overdue ? 'danger' : 'neutral'}>{date(r.dueAt)}</Badge>
                  ) : (
                    '—'
                  ),
              },
              { key: 's', header: 'Status', cell: (r) => <StatusBadge value={r.status} /> },
              {
                key: 'x',
                header: '',
                cell: (r) =>
                  r.status === 'OPEN' && editable ? (
                    <span className="flex gap-1.5">
                      <Btn
                        size="sm"
                        onClick={() => setResolving({ row: r, status: 'DONE', resolution: '' })}
                      >
                        Done
                      </Btn>
                      <Btn
                        size="sm"
                        tone="ghost"
                        onClick={() => setResolving({ row: r, status: 'REJECTED', resolution: '' })}
                      >
                        Reject
                      </Btn>
                    </span>
                  ) : (
                    (r.resolution ?? '')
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
      <Dialog open={Boolean(adding)} title="Log a DPDP request" onClose={() => setAdding(null)}>
        {adding && (
          <form
            className="space-y-4"
            noValidate
            onSubmit={async (e) => {
              e.preventDefault();
              const ok = await run(
                () =>
                  apiFetch('/admin/governance/data-requests', {
                    method: 'POST',
                    body: {
                      customer: adding.customer.trim(),
                      type: adding.type,
                      details: adding.details || undefined,
                    },
                  }),
                'Request logged; due in 30 days',
              );
              if (ok) {
                setAdding(null);
                await reload();
              }
            }}
          >
            <TextField
              label="Customer email or mobile"
              value={adding.customer}
              maxLength={254}
              onChange={(e) => setAdding({ ...adding, customer: e.target.value })}
            />
            <ListSelect
              label="Request"
              value={adding.type}
              onChange={(type) => setAdding({ ...adding, type })}
              options={REQUEST_TYPES}
            />
            <TextArea
              label="Details"
              value={adding.details}
              onChange={(details) => setAdding({ ...adding, details })}
              maxLength={500}
            />
            <Actions>
              <Btn onClick={() => setAdding(null)}>Cancel</Btn>
              <Btn tone="primary" type="submit" disabled={adding.customer.trim().length < 5}>
                Log request
              </Btn>
            </Actions>
          </form>
        )}
      </Dialog>
      <Dialog
        open={Boolean(resolving)}
        title={resolving?.status === 'DONE' ? 'Mark as done' : 'Reject request'}
        onClose={() => setResolving(null)}
      >
        {resolving && (
          <div className="space-y-4">
            <TextArea
              label="What was done (saved in the audit log)"
              value={resolving.resolution}
              onChange={(resolution) => setResolving({ ...resolving, resolution })}
              maxLength={500}
              placeholder={
                resolving.status === 'DONE'
                  ? 'Data export emailed on…'
                  : 'Why the request can’t be met'
              }
            />
            <Actions>
              <Btn onClick={() => setResolving(null)}>Cancel</Btn>
              <Btn
                tone={resolving.status === 'DONE' ? 'primary' : 'danger'}
                disabled={resolving.resolution.trim().length < 3}
                onClick={async () => {
                  const ok = await run(
                    () =>
                      apiFetch(`/admin/governance/data-requests/${resolving.row.id}/resolve`, {
                        method: 'POST',
                        body: { status: resolving.status, resolution: resolving.resolution },
                      }),
                    'Request closed',
                  );
                  if (ok) {
                    setResolving(null);
                    await reload();
                  }
                }}
              >
                Save
              </Btn>
            </Actions>
          </div>
        )}
      </Dialog>
    </div>
  );
}

/* Plans and subscriptions */

interface PlansResponse {
  plans: PlanRow[];
  subscriptions: Array<{
    id: string;
    name: string;
    orgType: string;
    status: string;
    planRenewsAt: string | null;
    plan: { id: string; name: string; monthlyPaise: number } | null;
  }>;
  monthlyRecurringPaise: number;
}

type PlanForm = {
  id: string | null;
  code: string;
  name: string;
  monthly: number | null;
  units: number | null;
  api: number | null;
  active: boolean;
};

/** Plans and subscriptions (panel design page 3): what brands pay for the platform. */
export function PlansPage() {
  const { can } = useAuth();
  const run = useAction();
  const { data, error, reload } = useApi<PlansResponse>('/admin/governance/plans');
  const [form, setForm] = useState<PlanForm | null>(null);
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return <Loading />;
  return (
    <div>
      <PageHeader
        title="Plans and subscriptions"
        description="Platform plans for brands and partners. Assign a plan from the organization’s profile."
        actions={
          can('billing:create') && (
            <Btn
              tone="primary"
              size="sm"
              onClick={() =>
                setForm({
                  id: null,
                  code: '',
                  name: '',
                  monthly: 0,
                  units: 0,
                  api: 0,
                  active: true,
                })
              }
            >
              New plan
            </Btn>
          )
        }
      />
      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Stat label="Monthly recurring revenue" value={moneyWhole(data.monthlyRecurringPaise)} />
        <Stat label="Subscriptions" value={count(data.subscriptions.length)} />
        <Stat label="Active plans" value={count(data.plans.filter((p) => p.active).length)} />
      </div>
      <Card title="Plans" padded={false} className="mb-4">
        <DataTable
          caption="Plans"
          rows={data.plans}
          rowKey={(p) => p.id}
          empty={<EmptyState title="No plans yet" />}
          columns={[
            { key: 'n', header: 'Plan', primary: true, cell: (p) => `${p.name} (${p.code})` },
            { key: 'm', header: 'Per month', cell: (p) => money(p.monthlyPaise), align: 'end' },
            {
              key: 'u',
              header: 'Serialized units',
              cell: (p) => count(p.serializedUnitsIncluded),
              align: 'end',
              hideOnMobile: true,
            },
            {
              key: 'a',
              header: 'API calls',
              cell: (p) => count(p.apiCallsIncluded),
              align: 'end',
              hideOnMobile: true,
            },
            { key: 's', header: 'Subscribers', cell: (p) => count(p.subscribers), align: 'end' },
            {
              key: 'st',
              header: 'Status',
              cell: (p) =>
                p.active ? <Badge tone="success">Active</Badge> : <Badge>Retired</Badge>,
            },
            {
              key: 'x',
              header: '',
              cell: (p) =>
                can('billing:edit') && (
                  <Btn
                    size="sm"
                    onClick={() =>
                      setForm({
                        id: p.id,
                        code: p.code,
                        name: p.name,
                        monthly: p.monthlyPaise / 100,
                        units: p.serializedUnitsIncluded,
                        api: p.apiCallsIncluded,
                        active: p.active,
                      })
                    }
                  >
                    Edit
                  </Btn>
                ),
            },
          ]}
        />
      </Card>
      <Card title="Subscriptions" padded={false}>
        <DataTable
          caption="Subscriptions"
          rows={data.subscriptions}
          rowKey={(s) => s.id}
          rowHref={(s) => `/organizations/${s.id}`}
          empty={<EmptyState title="No one is on a plan yet" />}
          columns={[
            { key: 'n', header: 'Organization', primary: true, cell: (s) => s.name },
            { key: 't', header: 'Type', cell: (s) => humanize(s.orgType) },
            { key: 'p', header: 'Plan', cell: (s) => s.plan?.name ?? '—' },
            {
              key: 'r',
              header: 'Renews',
              cell: (s) => (s.planRenewsAt ? date(s.planRenewsAt) : '—'),
            },
            { key: 's', header: 'Status', cell: (s) => <StatusBadge value={s.status} /> },
          ]}
        />
      </Card>
      <Dialog
        open={Boolean(form)}
        title={form?.id ? 'Edit plan' : 'New plan'}
        onClose={() => setForm(null)}
      >
        {form && (
          <form
            className="space-y-4"
            noValidate
            onSubmit={async (e) => {
              e.preventDefault();
              const body = {
                code: form.code,
                name: form.name,
                monthlyPaise: Math.round((form.monthly ?? 0) * 100),
                serializedUnitsIncluded: form.units ?? 0,
                apiCallsIncluded: form.api ?? 0,
                active: form.active,
              };
              const ok = await run(
                () =>
                  apiFetch(
                    form.id ? `/admin/governance/plans/${form.id}` : '/admin/governance/plans',
                    {
                      method: form.id ? 'PUT' : 'POST',
                      body,
                    },
                  ),
                'Plan saved',
              );
              if (ok) {
                setForm(null);
                await reload();
              }
            }}
          >
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <TextField
                label="Code"
                value={form.code}
                maxLength={30}
                onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })}
                hint="e.g. GROWTH"
              />
              <TextField
                label="Name"
                value={form.name}
                maxLength={80}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
              <NumberInput
                label="Price per month"
                unit="₹"
                value={form.monthly}
                min={0}
                onChange={(monthly) => setForm({ ...form, monthly })}
              />
              <NumberInput
                label="Serialized units included"
                value={form.units}
                min={0}
                onChange={(units) => setForm({ ...form, units })}
              />
              <NumberInput
                label="API calls included"
                value={form.api}
                min={0}
                onChange={(api) => setForm({ ...form, api })}
              />
            </div>
            <Toggle
              label="Active"
              description="Retired plans keep their subscribers but can’t be chosen."
              checked={form.active}
              onChange={(active) => setForm({ ...form, active })}
            />
            <Actions>
              <Btn onClick={() => setForm(null)}>Cancel</Btn>
              <Btn
                tone="primary"
                type="submit"
                disabled={!form.code || form.name.trim().length < 2}
              >
                Save plan
              </Btn>
            </Actions>
          </form>
        )}
      </Dialog>
    </div>
  );
}

/* Label vendors */

interface LabelVendor {
  id: string;
  name: string;
  gstin: string | null;
  contact: string | null;
  active: boolean;
}

/** Label vendors (panel design page 3, Trust): printers approved to print serialized labels. */
export function LabelVendorsPage() {
  const { can } = useAuth();
  const run = useAction();
  const { data, error, reload } = useApi<LabelVendor[]>('/admin/governance/label-vendors');
  const [form, setForm] = useState<{
    id: string | null;
    name: string;
    gstin: string;
    contact: string;
    active: boolean;
  } | null>(null);
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return <Loading />;
  return (
    <div>
      <PageHeader
        title="Label vendors"
        description="Printers approved to print serialized authenticity labels for brands."
        actions={
          can('trust:edit') && (
            <Btn
              tone="primary"
              size="sm"
              onClick={() => setForm({ id: null, name: '', gstin: '', contact: '', active: true })}
            >
              Add vendor
            </Btn>
          )
        }
      />
      <DataTable
        caption="Label vendors"
        rows={data}
        rowKey={(v) => v.id}
        empty={<EmptyState title="No label vendors yet" />}
        columns={[
          { key: 'n', header: 'Vendor', primary: true, cell: (v) => v.name },
          { key: 'g', header: 'GSTIN', cell: (v) => v.gstin ?? '—' },
          { key: 'c', header: 'Contact', cell: (v) => v.contact ?? '—', hideOnMobile: true },
          {
            key: 's',
            header: 'Status',
            cell: (v) =>
              v.active ? <Badge tone="success">Approved</Badge> : <Badge>Not active</Badge>,
          },
          {
            key: 'x',
            header: '',
            cell: (v) =>
              can('trust:edit') && (
                <Btn
                  size="sm"
                  onClick={() =>
                    setForm({
                      id: v.id,
                      name: v.name,
                      gstin: v.gstin ?? '',
                      contact: v.contact ?? '',
                      active: v.active,
                    })
                  }
                >
                  Edit
                </Btn>
              ),
          },
        ]}
      />
      <Dialog
        open={Boolean(form)}
        title={form?.id ? 'Edit label vendor' : 'Add label vendor'}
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
                      ? `/admin/governance/label-vendors/${form.id}`
                      : '/admin/governance/label-vendors',
                    {
                      method: form.id ? 'PUT' : 'POST',
                      body: {
                        name: form.name,
                        gstin: form.gstin || undefined,
                        contact: form.contact || undefined,
                        active: form.active,
                      },
                    },
                  ),
                'Label vendor saved',
              );
              if (ok) {
                setForm(null);
                await reload();
              }
            }}
          >
            <TextField
              label="Name"
              value={form.name}
              maxLength={120}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
            />
            <TextField
              label="GSTIN"
              value={form.gstin}
              maxLength={15}
              onChange={(e) => setForm({ ...form, gstin: e.target.value.toUpperCase() })}
            />
            <TextField
              label="Contact"
              value={form.contact}
              maxLength={160}
              onChange={(e) => setForm({ ...form, contact: e.target.value })}
              hint="Name, phone or email"
            />
            <Checkbox
              checked={form.active}
              onChange={(e) => setForm({ ...form, active: e.target.checked })}
              label="Approved to print labels"
            />
            <Actions>
              <Btn onClick={() => setForm(null)}>Cancel</Btn>
              <Btn tone="primary" type="submit" disabled={form.name.trim().length < 2}>
                Save
              </Btn>
            </Actions>
          </form>
        )}
      </Dialog>
    </div>
  );
}

/* Brand signing keys */

interface KeyBrand {
  id: string;
  name: string;
  status: string;
  signingKeys: Array<{
    id: string;
    fingerprint: string;
    status: string;
    createdAt: string;
    rotatedAt: string | null;
    revokedAt: string | null;
  }>;
}

/** Brand signing keys (panel design page 3, Trust): which key each brand signs product codes with. */
export function SigningKeysPage() {
  const { data, error, reload } = useApi<{ items: KeyBrand[] }>(
    '/admin/organizations/signing-keys',
  );
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return <Loading />;
  return (
    <div>
      <PageHeader
        title="Brand signing keys"
        description="The active key of each brand. Rotate or revoke a key from the brand’s profile; revoking needs a second person."
      />
      <DataTable
        caption="Signing keys"
        rows={data.items}
        rowKey={(b) => b.id}
        rowHref={(b) => `/organizations/${b.id}`}
        empty={<EmptyState title="No brands yet" />}
        columns={[
          { key: 'b', header: 'Brand', primary: true, cell: (b) => b.name },
          {
            key: 'k',
            header: 'Active key',
            cell: (b) => {
              const active = b.signingKeys.find((k) => k.status === 'ACTIVE');
              return active ? (
                <code className="text-xs">{active.fingerprint.slice(0, 16)}…</code>
              ) : (
                <Badge tone="warning">No key</Badge>
              );
            },
          },
          {
            key: 'since',
            header: 'Since',
            cell: (b) => {
              const active = b.signingKeys.find((k) => k.status === 'ACTIVE');
              return active ? date(active.createdAt) : '—';
            },
          },
          {
            key: 'r',
            header: 'Revoked',
            cell: (b) => count(b.signingKeys.filter((k) => k.status === 'REVOKED').length),
            align: 'end',
          },
          { key: 's', header: 'Brand status', cell: (b) => <StatusBadge value={b.status} /> },
        ]}
      />
    </div>
  );
}

/* Analytics */

interface AnalyticsResponse {
  series: Array<{
    month: string;
    orders: number;
    gmvPaise: number;
    commissionPaise: number;
    takeRatePercent: number;
  }>;
  funnel: Array<{ step: string; count: number }>;
}

const MONTH = new Intl.DateTimeFormat('en-IN', {
  month: 'short',
  year: '2-digit',
  timeZone: 'UTC',
});

/** Analytics (panel design page 3): GMV, take rate and the onboarding funnel. */
export function AnalyticsPage() {
  const { can } = useAuth();
  const run = useAction();
  const [months, setMonths] = useState('12');
  const { data, error, reload } = useApi<AnalyticsResponse>(
    `/admin/governance/analytics?months=${months}`,
  );
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return <Loading />;
  const max = Math.max(1, ...data.series.map((s) => s.gmvPaise));
  const totalGmv = data.series.reduce((t, s) => t + s.gmvPaise, 0);
  const totalCommission = data.series.reduce((t, s) => t + s.commissionPaise, 0);
  const firstStep = Math.max(1, data.funnel[0]?.count ?? 1);
  return (
    <div>
      <PageHeader
        title="Analytics"
        description="Marketplace GMV, commission and take rate by month, and how many applicants make it to their first sale."
        actions={
          can('finance:export') && (
            <Btn
              size="sm"
              onClick={() =>
                run(() =>
                  apiDownload(
                    `/admin/governance/analytics?months=${months}&format=csv`,
                    'gmv-and-take-rate.csv',
                  ),
                )
              }
            >
              Download CSV
            </Btn>
          )
        }
      />
      <Toolbar>
        <FilterSelect
          label="Period"
          value={months}
          onChange={(v) => setMonths(v || '12')}
          options={[
            { value: '3', label: 'Last 3 months' },
            { value: '6', label: 'Last 6 months' },
            { value: '12', label: 'Last 12 months' },
            { value: '24', label: 'Last 24 months' },
          ]}
        />
      </Toolbar>
      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Stat label="GMV" value={moneyWhole(totalGmv)} />
        <Stat label="Commission" value={moneyWhole(totalCommission)} />
        <Stat label="Orders" value={count(data.series.reduce((t, s) => t + s.orders, 0))} />
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[2fr_1fr]">
        <Card
          title="GMV by month"
          description="Bars show GMV; the figure under each is the take rate on partner sales."
        >
          {data.series.length === 0 ? (
            <EmptyState title="No sales in this period" />
          ) : (
            <div
              className="flex h-56 items-end gap-2 overflow-x-auto"
              role="img"
              aria-label="GMV by month"
            >
              {data.series.map((s) => (
                <div
                  key={s.month}
                  className="flex min-w-[2.5rem] flex-1 flex-col items-center gap-1"
                >
                  <span className="text-[11px] text-slate-500">
                    {moneyWhole(s.gmvPaise).replace('.00', '')}
                  </span>
                  <div
                    className="w-full rounded-t bg-teal"
                    style={{ height: `${Math.max(2, (s.gmvPaise / max) * 150)}px` }}
                    title={`${s.month}: ${moneyWhole(s.gmvPaise)}`}
                  />
                  <span className="text-[11px] font-medium text-navy">
                    {MONTH.format(new Date(`${s.month}-01T00:00:00Z`))}
                  </span>
                  <span className="text-[11px] text-slate-500">{s.takeRatePercent}%</span>
                </div>
              ))}
            </div>
          )}
        </Card>
        <Card title="Onboarding funnel">
          <ol className="space-y-3">
            {data.funnel.map((f) => (
              <li key={f.step}>
                <div className="mb-1 flex justify-between text-sm">
                  <span className="text-navy">{f.step}</span>
                  <span className="font-medium">{count(f.count)}</span>
                </div>
                <div className="h-2 rounded bg-slate-100">
                  <div
                    className="h-2 rounded bg-navy"
                    style={{ width: `${(f.count / firstStep) * 100}%` }}
                  />
                </div>
              </li>
            ))}
          </ol>
        </Card>
      </div>
    </div>
  );
}
