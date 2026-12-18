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
  ReasonDialog,
  SearchInput,
  StatusBadge,
  Toggle,
  Toolbar,
  useAction,
  useToast,
} from '@/components/ui';
import { Dialog, ListSelect, TextField } from '@/design-system';
import { useAuth } from '@/features/auth/auth-provider';
import { ApiError, apiFetch, qs } from '@/lib/http';
import { date, dateTime, humanize } from '@/lib/format';
import { useApi, useQueryState } from '@/lib/use-api';
import type { OrgRow, OrgDetail, PageOf, PlanRow } from './types';
import { TrustlonId } from './TrustlonId';
import { PARTNER_TYPES, orgTypeLabel } from './types';

const OPEN = ['SUBMITTED', 'UNDER_REVIEW', 'MORE_INFO_REQUIRED'];

/* Brand applications */

const EMPTY_FORM = {
  orgType: 'BRAND',
  partnerType: 'DEALER',
  name: '',
  legalName: '',
  gstin: '',
  pan: '',
  contactName: '',
  contactEmail: '',
  contactMobile: '',
  city: '',
  state: '',
};

/** Brand applications (panel design page 3): new brands and partners waiting for a decision. */
export function ApplicationsPage() {
  const { can } = useAuth();
  const [filters, setFilters] = useQueryState({
    q: '',
    orgType: '',
    applicationStatus: '',
    page: '1',
  });
  const query = qs({
    ...filters,
    application: filters.applicationStatus ? undefined : 'open',
    pageSize: 25,
  });
  const { data, error, loading, reload } = useApi<PageOf<OrgRow>>(`/admin/organizations${query}`);
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [formError, setFormError] = useState<{ field?: string; message: string } | null>(null);
  const [saving, setSaving] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (form.name.trim().length < 2)
      return setFormError({ field: 'name', message: 'Enter the name' });
    setSaving(true);
    setFormError(null);
    try {
      const body = Object.fromEntries(
        Object.entries({
          ...form,
          partnerType: form.orgType === 'PARTNER' ? form.partnerType : undefined,
        }).filter(([, v]) => v !== '' && v !== undefined),
      );
      await apiFetch('/admin/organizations', { method: 'POST', body });
      setAdding(false);
      setForm(EMPTY_FORM);
      await reload();
    } catch (err) {
      setFormError({
        field: err instanceof ApiError ? err.field : undefined,
        message:
          err instanceof Error && err.message ? err.message : 'That didn’t work. Please try again.',
      });
    } finally {
      setSaving(false);
    }
  };

  const field = (
    key: keyof typeof EMPTY_FORM,
    label: string,
    props: Record<string, unknown> = {},
  ) => (
    <TextField
      label={label}
      value={form[key]}
      onChange={(e) => setForm({ ...form, [key]: e.target.value })}
      error={formError?.field === key ? formError.message : undefined}
      {...props}
    />
  );

  return (
    <div>
      <PageHeader
        title="Brand applications"
        description="Brands and partners that applied to sell. Approving one needs a second person when the approval policy says so (KYC ops makes it, Trust and safety approves)."
        actions={
          can('vendors:create') && (
            <Btn tone="primary" size="sm" onClick={() => setAdding(true)}>
              New application
            </Btn>
          )
        }
      />
      <Toolbar>
        <SearchInput
          label="Search applications"
          placeholder="Name, GSTIN or email"
          value={filters.q}
          onChange={(q) => setFilters({ q, page: '1' })}
        />
        <FilterSelect
          label="Type"
          value={filters.orgType}
          onChange={(orgType) => setFilters({ orgType, page: '1' })}
          options={[
            { value: 'BRAND', label: 'Brands' },
            { value: 'PARTNER', label: 'Partners' },
          ]}
        />
        <FilterSelect
          label="Stage"
          value={filters.applicationStatus}
          onChange={(applicationStatus) => setFilters({ applicationStatus, page: '1' })}
          options={[
            { value: 'SUBMITTED', label: 'Submitted' },
            { value: 'UNDER_REVIEW', label: 'Under review' },
            { value: 'MORE_INFO_REQUIRED', label: 'More information needed' },
            { value: 'APPROVED', label: 'Approved' },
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
            caption="Applications"
            rows={data.items}
            rowKey={(o) => o.id}
            rowHref={(o) => `/organizations/${o.id}`}
            empty={<EmptyState title={loading ? 'Loading…' : 'No applications waiting'} />}
            columns={[
              {
                key: 'name',
                header: 'Applicant',
                primary: true,
                cell: (o) => (
                  <span>
                    <span className="font-medium text-navy">{o.name}</span>
                    <span className="block text-xs text-slate-500">
                      <span className="font-mono">{o.trustlonId}</span> ·{' '}
                      {o.gstin ?? 'GSTIN not given'}
                    </span>
                  </span>
                ),
              },
              { key: 'type', header: 'Type', cell: (o) => orgTypeLabel(o) },
              {
                key: 'city',
                header: 'City',
                cell: (o) => [o.city, o.state].filter(Boolean).join(', ') || '—',
                hideOnMobile: true,
              },
              { key: 'docs', header: 'Documents', cell: (o) => o.documents, hideOnMobile: true },
              {
                key: 'stage',
                header: 'Stage',
                cell: (o) => <StatusBadge value={o.applicationStatus} />,
              },
              { key: 'applied', header: 'Applied', cell: (o) => date(o.createdAt) },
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

      <Dialog open={adding} title="New application" onClose={() => !saving && setAdding(false)}>
        <form className="space-y-4" onSubmit={submit} noValidate>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <ListSelect
              label="Organization type"
              value={form.orgType}
              onChange={(orgType) => setForm({ ...form, orgType })}
              options={[
                { value: 'BRAND', label: 'Brand' },
                { value: 'PARTNER', label: 'Partner' },
              ]}
            />
            {form.orgType === 'PARTNER' && (
              <ListSelect
                label="Partner type"
                value={form.partnerType}
                onChange={(partnerType) => setForm({ ...form, partnerType })}
                options={PARTNER_TYPES}
              />
            )}
          </div>
          {field('name', 'Name', { maxLength: 160 })}
          {field('legalName', 'Legal name (as on GST)', { maxLength: 200 })}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {field('gstin', 'GSTIN', { maxLength: 15 })}
            {field('pan', 'PAN', { maxLength: 10 })}
            {field('contactName', 'Contact person', { maxLength: 120 })}
            {field('contactEmail', 'Contact email', { type: 'email', maxLength: 254 })}
            {field('contactMobile', 'Contact mobile', { inputMode: 'tel', maxLength: 16 })}
            {field('city', 'City', { maxLength: 80 })}
            {field('state', 'State', { maxLength: 60 })}
          </div>
          {formError && !formError.field && (
            <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
              {formError.message}
            </p>
          )}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Btn onClick={() => setAdding(false)} disabled={saving}>
              Cancel
            </Btn>
            <Btn tone="primary" type="submit" loading={saving}>
              Save application
            </Btn>
          </div>
        </form>
      </Dialog>
    </div>
  );
}

/* One organization */

type Decision = 'APPROVE' | 'REJECT' | 'MORE_INFO' | 'UNDER_REVIEW';

const DECISIONS: Record<Decision, { label: string; title: string; tone: 'primary' | 'danger' }> = {
  APPROVE: { label: 'Approve', title: 'Approve this application', tone: 'primary' },
  UNDER_REVIEW: { label: 'Start review', title: 'Mark as under review', tone: 'primary' },
  MORE_INFO: { label: 'Ask for more', title: 'Ask for more information', tone: 'primary' },
  REJECT: { label: 'Reject', title: 'Reject this application', tone: 'danger' },
};

/** Organization profile (panel design page 3): application, status, documents, people, plan, keys. */
export function OrganizationDetailPage({ id }: { id: string }) {
  const { can } = useAuth();
  const run = useAction();
  const notify = useToast();
  const { data, error, reload, setData } = useApi<OrgDetail>(`/admin/organizations/${id}`);
  const { data: plans } = useApi<{ plans: PlanRow[] }>(
    can('billing:view') ? '/admin/governance/plans' : null,
  );
  const [decision, setDecision] = useState<Decision | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [doc, setDoc] = useState<{ kind: string; number: string; expiresAt: string } | null>(null);
  const [revoke, setRevoke] = useState<string | null>(null);

  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return <Loading />;

  const open = OPEN.includes(data.applicationStatus);
  const save = (body: object, message: string) =>
    run(async () => {
      await apiFetch(`/admin/organizations/${id}`, { method: 'PATCH', body });
      await reload();
    }, message);
  const pendingNote = (result: unknown, done: string) =>
    result && typeof result === 'object' && 'pending' in result
      ? 'Sent for approval: a second person has to approve it'
      : done;

  return (
    <div>
      <PageHeader
        back={{
          href: data.orgType === 'BRAND' ? '/organizations/brands' : '/organizations/partners',
          label: data.orgType === 'BRAND' ? 'All brands' : 'All partners',
        }}
        title={data.name}
        description={data.legalName ?? undefined}
        meta={
          <span className="flex flex-wrap items-center gap-1.5">
            <TrustlonId value={data.trustlonId} />
            <Badge tone="navy">{orgTypeLabel(data)}</Badge>
            <StatusBadge value={data.status} />
            <StatusBadge value={data.applicationStatus} />
            {data.featured && <Badge tone="info">Featured</Badge>}
          </span>
        }
        actions={
          data.vendor && (
            <Link
              href={`/vendors/${data.vendor.id}`}
              className="text-sm font-medium text-teal-600 hover:underline"
            >
              Selling profile, KYC and payouts →
            </Link>
          )
        }
      />

      {open && can('vendors:approve') && (
        <Card
          title="Application"
          description="Every decision is written to the audit log with your note."
          className="mb-4"
        >
          <div className="flex flex-wrap gap-2">
            {(Object.keys(DECISIONS) as Decision[])
              .filter((d) => !(d === 'UNDER_REVIEW' && data.applicationStatus === 'UNDER_REVIEW'))
              .map((d) => (
                <Btn
                  key={d}
                  size="sm"
                  tone={d === 'APPROVE' ? 'primary' : d === 'REJECT' ? 'danger' : 'secondary'}
                  onClick={() => setDecision(d)}
                >
                  {DECISIONS[d].label}
                </Btn>
              ))}
          </div>
          {data.applicationNote && (
            <p className="mt-3 text-sm text-slate-600">Last note: {data.applicationNote}</p>
          )}
        </Card>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card
          title="Profile"
          actions={
            can('vendors:edit') && (
              <span className="flex flex-wrap gap-1.5">
                {data.status !== 'LIVE' && (
                  <Btn size="sm" onClick={() => setStatus('LIVE')}>
                    Make live
                  </Btn>
                )}
                {data.status === 'LIVE' && (
                  <Btn size="sm" onClick={() => setStatus('PAUSED')}>
                    Pause
                  </Btn>
                )}
                {data.status !== 'SUSPENDED' && (
                  <Btn size="sm" tone="danger" onClick={() => setStatus('SUSPENDED')}>
                    Suspend
                  </Btn>
                )}
              </span>
            )
          }
        >
          <KeyValues
            items={[
              ['GSTIN', data.gstin ?? '—'],
              ['PAN', data.pan ?? '—'],
              [
                'Contact',
                [data.contactName, data.contactEmail, data.contactMobile]
                  .filter(Boolean)
                  .join(' · ') || '—',
              ],
              ['City', [data.city, data.state].filter(Boolean).join(', ') || '—'],
              ['Status reason', data.statusReason ?? '—'],
              ['Joined', date(data.createdAt)],
            ]}
          />
        </Card>

        <Card title="Plan and placement">
          <div className="space-y-4">
            {plans && can('billing:edit') ? (
              <ListSelect
                label="Plan"
                value={data.planId ?? 'NONE'}
                onChange={(planId) =>
                  save({ planId: planId === 'NONE' ? null : planId }, 'Plan saved')
                }
                options={[
                  { value: 'NONE', label: 'No plan' },
                  ...plans.plans
                    .filter((p) => p.active)
                    .map((p) => ({ value: p.id, label: p.name })),
                ]}
                hint={data.planRenewsAt ? `Renews ${date(data.planRenewsAt)}` : undefined}
              />
            ) : (
              <KeyValues items={[['Plan', data.plan?.name ?? 'No plan']]} />
            )}
            {data.orgType === 'BRAND' && can('marketing:edit') && (
              <Toggle
                label="Featured brand"
                description="Shown in the featured brands strip on the storefront."
                checked={data.featured}
                onChange={(featured) =>
                  save({ featured }, featured ? 'Brand featured' : 'Brand removed from featured')
                }
              />
            )}
            {data.orgType === 'PARTNER' && can('vendors:edit') && (
              <ListSelect
                label="Partner type"
                value={data.partnerType ?? 'DEALER'}
                onChange={(partnerType) => save({ partnerType }, 'Partner type saved')}
                options={PARTNER_TYPES}
              />
            )}
          </div>
        </Card>

        <Card
          title="Documents"
          description="Licences and certificates with their expiry. Expiring ones show under Re-verification due."
          actions={
            can('vendors:edit') && (
              <Btn size="sm" onClick={() => setDoc({ kind: '', number: '', expiresAt: '' })}>
                Add document
              </Btn>
            )
          }
          padded={false}
        >
          <DataTable
            caption="Documents"
            rows={data.documents}
            rowKey={(d) => d.id}
            empty={<EmptyState title="No documents yet" />}
            columns={[
              { key: 'kind', header: 'Document', primary: true, cell: (d) => humanize(d.kind) },
              { key: 'number', header: 'Number', cell: (d) => d.number ?? '—' },
              {
                key: 'expires',
                header: 'Expires',
                cell: (d) => (d.expiresAt ? date(d.expiresAt) : 'No expiry'),
              },
              {
                key: 'verified',
                header: 'Verified',
                cell: (d) =>
                  d.verifiedAt ? (
                    <Badge tone="success">Verified</Badge>
                  ) : (
                    <Badge tone="warning">Not yet</Badge>
                  ),
              },
              {
                key: 'x',
                header: '',
                cell: (d) =>
                  can('vendors:edit') && (
                    <Btn
                      size="sm"
                      tone="ghost"
                      onClick={() =>
                        window.confirm(`Remove ${humanize(d.kind)}?`) &&
                        run(async () => {
                          await apiFetch(`/admin/organizations/${id}/documents/${d.id}`, {
                            method: 'DELETE',
                          });
                          await reload();
                        }, 'Document removed')
                      }
                    >
                      Remove
                    </Btn>
                  ),
              },
            ]}
          />
        </Card>

        <Card
          title="People"
          description="Members of this organization and their roles."
          padded={false}
        >
          <DataTable
            caption="Members"
            rows={data.members}
            rowKey={(m) => m.id}
            empty={<EmptyState title="No members yet" />}
            columns={[
              {
                key: 'name',
                header: 'Name',
                primary: true,
                cell: (m) => (
                  <span>
                    <span className="font-medium text-navy">{m.user.fullName}</span>
                    <span className="block text-xs text-slate-500">
                      {m.user.email ?? m.user.mobile}
                    </span>
                  </span>
                ),
              },
              { key: 'roles', header: 'Roles', cell: (m) => m.roles.join(', ') || 'Owner' },
              { key: 'status', header: 'Status', cell: (m) => <StatusBadge value={m.status} /> },
            ]}
          />
        </Card>

        {data.orgType === 'BRAND' && (
          <Card
            title="Signing keys"
            description="Public fingerprints of the keys this brand signs product codes with. Revoking needs a second person."
            actions={
              can('trust:edit') && (
                <Btn
                  size="sm"
                  onClick={() =>
                    run(async () => {
                      await apiFetch(`/admin/organizations/${id}/signing-keys`, { method: 'POST' });
                      await reload();
                    }, 'New key issued; the old one is rotated out')
                  }
                >
                  Rotate key
                </Btn>
              )
            }
            padded={false}
          >
            <DataTable
              caption="Signing keys"
              rows={data.signingKeys}
              rowKey={(k) => k.id}
              empty={<EmptyState title="No signing key yet" />}
              columns={[
                {
                  key: 'fp',
                  header: 'Fingerprint',
                  primary: true,
                  cell: (k) => <code className="text-xs">{k.fingerprint}</code>,
                },
                { key: 'status', header: 'Status', cell: (k) => <StatusBadge value={k.status} /> },
                { key: 'created', header: 'Issued', cell: (k) => date(k.createdAt) },
                {
                  key: 'x',
                  header: '',
                  cell: (k) =>
                    k.status !== 'REVOKED' &&
                    can('trust:edit') && (
                      <Btn
                        size="sm"
                        tone="ghost"
                        className="text-red-600"
                        onClick={() => setRevoke(k.id)}
                      >
                        Revoke
                      </Btn>
                    ),
                },
              ]}
            />
          </Card>
        )}

        <Card
          title="Approvals"
          description="Maker-checker requests for this organization."
          padded={false}
        >
          <DataTable
            caption="Approvals"
            rows={data.approvals}
            rowKey={(a) => a.id}
            empty={<EmptyState title="No approval requests" />}
            columns={[
              { key: 'summary', header: 'Request', primary: true, cell: (a) => a.summary },
              { key: 'maker', header: 'Made by', cell: (a) => a.makerName ?? '—' },
              { key: 'status', header: 'Status', cell: (a) => <StatusBadge value={a.status} /> },
              { key: 'when', header: 'When', cell: (a) => dateTime(a.createdAt) },
            ]}
          />
        </Card>
      </div>

      {decision && (
        <ReasonDialog
          open
          title={DECISIONS[decision].title}
          confirmLabel={DECISIONS[decision].label}
          tone={DECISIONS[decision].tone}
          reasonLabel={
            decision === 'APPROVE'
              ? 'Note (optional, saved in the audit log)'
              : 'Note to the applicant (saved in the audit log)'
          }
          reasonRequired={decision !== 'APPROVE' && decision !== 'UNDER_REVIEW'}
          onClose={() => setDecision(null)}
          onConfirm={async (note) => {
            const result = await run(() =>
              apiFetch<unknown>(`/admin/organizations/${id}/application`, {
                method: 'POST',
                body: { decision, note: note || undefined },
              }),
            );
            if (result) {
              setDecision(null);
              await reload();
              notify(pendingNote(result, 'Decision saved'));
            }
          }}
        />
      )}
      {status && (
        <ReasonDialog
          open
          title={`${status === 'LIVE' ? 'Make live' : status === 'PAUSED' ? 'Pause' : 'Suspend'} ${data.name}`}
          description={
            status === 'SUSPENDED'
              ? 'Their products disappear from the store at once and payouts are held.'
              : status === 'PAUSED'
                ? 'Their products are hidden until you make them live again.'
                : undefined
          }
          confirmLabel={humanize(status === 'LIVE' ? 'Make live' : status)}
          tone={status === 'SUSPENDED' ? 'danger' : 'primary'}
          onClose={() => setStatus(null)}
          onConfirm={async (reason) => {
            const result = await run(
              () =>
                apiFetch<OrgDetail>(`/admin/organizations/${id}/status`, {
                  method: 'POST',
                  body: { status, reason },
                }),
              'Status changed',
            );
            if (result) {
              setStatus(null);
              await reload();
            }
          }}
        />
      )}
      {revoke && (
        <ReasonDialog
          open
          title="Revoke signing key"
          description="Codes signed with this key will fail verification once it is revoked."
          confirmLabel="Revoke key"
          tone="danger"
          onClose={() => setRevoke(null)}
          onConfirm={async (reason) => {
            const result = await run(() =>
              apiFetch<unknown>(`/admin/organizations/${id}/signing-keys/${revoke}/revoke`, {
                method: 'POST',
                body: { reason },
              }),
            );
            if (result) {
              setRevoke(null);
              await reload();
              notify(pendingNote(result, 'Key revoked'));
            }
          }}
        />
      )}
      <Dialog open={Boolean(doc)} title="Add document" onClose={() => setDoc(null)}>
        {doc && (
          <form
            className="space-y-4"
            noValidate
            onSubmit={async (e) => {
              e.preventDefault();
              const result = await run(
                () =>
                  apiFetch(`/admin/organizations/${id}/documents`, {
                    method: 'POST',
                    body: {
                      kind: doc.kind,
                      number: doc.number || undefined,
                      expiresAt: doc.expiresAt || undefined,
                      verified: true,
                    },
                  }),
                'Document added',
              );
              if (result !== undefined) {
                setDoc(null);
                setData(await apiFetch<OrgDetail>(`/admin/organizations/${id}`));
              }
            }}
          >
            <ListSelect
              label="Document"
              value={doc.kind}
              onChange={(kind) => setDoc({ ...doc, kind })}
              options={DOCUMENT_KINDS}
              placeholder="Choose"
            />
            <TextField
              label="Number"
              value={doc.number}
              maxLength={60}
              onChange={(e) => setDoc({ ...doc, number: e.target.value })}
            />
            <TextField
              label="Expires on"
              type="date"
              value={doc.expiresAt}
              onChange={(e) => setDoc({ ...doc, expiresAt: e.target.value })}
              hint="Leave empty if it doesn’t expire"
            />
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Btn onClick={() => setDoc(null)}>Cancel</Btn>
              <Btn tone="primary" type="submit" disabled={!doc.kind}>
                Add document
              </Btn>
            </div>
          </form>
        )}
      </Dialog>
    </div>
  );
}

const DOCUMENT_KINDS = [
  { value: 'GST_CERTIFICATE', label: 'GST certificate' },
  { value: 'TRADEMARK', label: 'Trademark registration' },
  { value: 'BRAND_AUTHORISATION', label: 'Brand authorisation letter' },
  { value: 'FSSAI', label: 'FSSAI licence' },
  { value: 'BIS', label: 'BIS certificate' },
  { value: 'DRUG_LICENCE', label: 'Drug licence' },
  { value: 'SHOP_ESTABLISHMENT', label: 'Shop and establishment' },
  { value: 'OTHER', label: 'Other' },
];

/* Re-verification due */

interface DueDoc {
  id: string;
  kind: string;
  number: string | null;
  expiresAt: string;
  expired: boolean;
  daysLeft: number;
  organization: {
    id: string;
    trustlonId: string;
    name: string;
    orgType: string;
    partnerType: string | null;
    status: string;
  };
}

/** Re-verification due (panel design page 3): licences that expired or expire soon. */
export function ReverificationPage() {
  const [days, setDays] = useState('30');
  const { data, error, reload } = useApi<{ items: DueDoc[] }>(
    `/admin/organizations/reverification?days=${days}`,
  );
  return (
    <div>
      <PageHeader
        title="Re-verification due"
        description="Documents that expired or expire soon. Ask the organization for the renewed copy, then add it on their profile."
      />
      <Toolbar>
        <FilterSelect
          label="Window"
          value={days}
          onChange={(v) => setDays(v || '30')}
          options={[
            { value: '7', label: 'Next 7 days' },
            { value: '30', label: 'Next 30 days' },
            { value: '90', label: 'Next 90 days' },
          ]}
        />
      </Toolbar>
      {error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !data ? (
        <Loading />
      ) : (
        <DataTable
          caption="Documents due"
          rows={data.items}
          rowKey={(d) => d.id}
          rowHref={(d) => `/organizations/${d.organization.id}`}
          empty={<EmptyState title="Nothing due in this window" />}
          columns={[
            {
              key: 'org',
              header: 'Organization',
              primary: true,
              cell: (d) => (
                <span>
                  {d.organization.name}
                  <span className="block font-mono text-xs text-slate-500">
                    {d.organization.trustlonId}
                  </span>
                </span>
              ),
            },
            { key: 'type', header: 'Type', cell: (d) => orgTypeLabel(d.organization) },
            { key: 'kind', header: 'Document', cell: (d) => humanize(d.kind) },
            { key: 'number', header: 'Number', cell: (d) => d.number ?? '—', hideOnMobile: true },
            { key: 'expires', header: 'Expires', cell: (d) => date(d.expiresAt) },
            {
              key: 'left',
              header: 'Status',
              cell: (d) =>
                d.expired ? (
                  <Badge tone="danger">Expired</Badge>
                ) : (
                  <Badge tone={d.daysLeft <= 7 ? 'warning' : 'neutral'}>
                    {d.daysLeft} days left
                  </Badge>
                ),
            },
          ]}
        />
      )}
    </div>
  );
}

/* Featured brands */

/** Featured brands (panel design page 3, Growth): the brands highlighted on the storefront. */
export function FeaturedBrandsPage() {
  const { can } = useAuth();
  const run = useAction();
  const { data, error, reload } = useApi<PageOf<OrgRow>>(
    `/admin/organizations${qs({ orgType: 'BRAND', status: 'LIVE', sort: 'featured', pageSize: 100 })}`,
  );
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return <Loading />;
  const update = (o: OrgRow, body: object, message: string) =>
    run(async () => {
      await apiFetch(`/admin/organizations/${o.id}`, { method: 'PATCH', body });
      await reload();
    }, message);
  const editable = can('marketing:edit');
  return (
    <div>
      <PageHeader
        title="Featured brands"
        description="Live brands, featured ones first. Featured brands show in the storefront’s brand strip in this order."
      />
      <DataTable
        caption="Brands"
        rows={data.items}
        rowKey={(o) => o.id}
        empty={<EmptyState title="No live brands yet" />}
        columns={[
          {
            key: 'name',
            header: 'Brand',
            primary: true,
            cell: (o) => (
              <Link
                href={`/organizations/${o.id}`}
                className="font-medium text-navy hover:underline"
              >
                {o.name}
                <span className="block font-mono text-xs font-normal text-slate-500">
                  {o.trustlonId}
                </span>
              </Link>
            ),
          },
          { key: 'plan', header: 'Plan', cell: (o) => o.plan ?? '—', hideOnMobile: true },
          {
            key: 'featured',
            header: 'Featured',
            cell: (o) =>
              editable ? (
                <Btn
                  size="sm"
                  tone={o.featured ? 'secondary' : 'primary'}
                  onClick={() =>
                    update(
                      o,
                      { featured: !o.featured },
                      o.featured ? 'Brand removed from featured' : 'Brand featured',
                    )
                  }
                >
                  {o.featured ? 'Remove' : 'Feature'}
                </Btn>
              ) : o.featured ? (
                <Badge tone="info">Featured</Badge>
              ) : (
                '—'
              ),
          },
          {
            key: 'order',
            header: 'Order',
            cell: (o) =>
              o.featured && editable ? (
                <span className="flex gap-1">
                  <Btn
                    size="sm"
                    tone="ghost"
                    aria-label={`Move ${o.name} up`}
                    onClick={() =>
                      update(o, { featuredOrder: Math.max(0, o.featuredOrder - 1) }, 'Order saved')
                    }
                  >
                    ↑
                  </Btn>
                  <span className="px-1 py-1 text-sm">{o.featuredOrder}</span>
                  <Btn
                    size="sm"
                    tone="ghost"
                    aria-label={`Move ${o.name} down`}
                    onClick={() => update(o, { featuredOrder: o.featuredOrder + 1 }, 'Order saved')}
                  >
                    ↓
                  </Btn>
                </span>
              ) : (
                '—'
              ),
          },
        ]}
      />
    </div>
  );
}
