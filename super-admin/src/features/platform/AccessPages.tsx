'use client';

import { useEffect, useState } from 'react';
import {
  Badge,
  Btn,
  Card,
  DataTable,
  EmptyState,
  ErrorState,
  Loading,
  NumberInput,
  PageHeader,
  Pagination,
  ReasonDialog,
  StatusBadge,
  Tabs,
  Toggle,
  useAction,
} from '@/components/ui';
import { Checkbox, Dialog, ListSelect, TextField } from '@/design-system';
import { cn } from '@/design-system/utils/cn';
import { useAuth } from '@/features/auth/auth-provider';
import { SettingsGroupPage } from '@/features/settings/SettingsGroupPage';
import { apiFetch, qs } from '@/lib/http';
import { date, dateTime, humanize, money } from '@/lib/format';
import { useApi, useQueryState } from '@/lib/use-api';
import type { ApprovalRow, PageOf } from './types';

/* Roles */

export interface PlatformRole {
  id: string;
  key: string;
  name: string;
  description: string | null;
  isSystem: boolean;
  permissions: string[];
  members: number;
  updatedAt: string;
}

interface RolesResponse {
  modules: Array<{ module: string; actions: string[] }>;
  actions: string[];
  roles: PlatformRole[];
}

const MODULE_NAMES: Record<string, string> = {
  dashboard: 'Overview and analytics',
  vendors: 'Organizations (brands, partners, KYC)',
  catalog: 'Catalog governance',
  products: 'Listing moderation',
  orders: 'Commerce monitor',
  customers: 'Customers',
  marketing: 'Growth and marketing',
  trust: 'Trust and authenticity',
  finance: 'Finance',
  compliance: 'Tax and compliance',
  billing: 'Plans and billing',
  logistics: 'Warehouse and logistics',
  shipments: 'Shipments and dispatch',
  couriers: 'Courier partners',
  trips: 'Rider trips',
  settings: 'Settings',
  staff: 'Staff and roles',
  audit: 'Audit log',
};

/** F = full, A = approve, E = edit, V = view (panel design page 10). */
function level(module: { module: string; actions: string[] }, perms: string[]): string {
  const has = (a: string) => perms.includes(`${module.module}:${a}`);
  if (module.actions.every(has)) return 'F';
  if (has('approve')) return 'A';
  if (has('edit') || has('create')) return 'E';
  if (has('view')) return 'V';
  return '—';
}

const LEVEL_TONE: Record<string, 'success' | 'info' | 'warning' | 'neutral'> = {
  F: 'success',
  A: 'info',
  E: 'warning',
  V: 'neutral',
};

/** Permission matrix (panel design pages 9 and 10): platform roles and what each can do. */
export function PlatformRolesPage() {
  const { can } = useAuth();
  const run = useAction();
  const { data, error, reload } = useApi<RolesResponse>('/admin/access/roles');
  const [key, setKey] = useState('platform_owner');
  const [draft, setDraft] = useState<{
    name: string;
    description: string;
    permissions: string[];
  } | null>(null);
  const [creating, setCreating] = useState(false);
  const role = data?.roles.find((r) => r.key === key) ?? data?.roles[0];

  useEffect(() => {
    if (role && !creating)
      setDraft({
        name: role.name,
        description: role.description ?? '',
        permissions: role.permissions,
      });
  }, [role, creating]);

  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data || !role || !draft) return <Loading />;

  const editable = creating || (!role.isSystem && can('staff:edit'));
  const toggle = (perm: string) =>
    setDraft(
      (d) =>
        d && {
          ...d,
          permissions: d.permissions.includes(perm)
            ? d.permissions.filter((p) => p !== perm)
            : [...d.permissions, perm],
        },
    );
  const save = async () => {
    const body = {
      name: draft.name,
      description: draft.description || undefined,
      permissions: draft.permissions,
    };
    const result = await run(
      () =>
        apiFetch<PlatformRole>(
          creating ? '/admin/access/roles' : `/admin/access/roles/${role.id}`,
          {
            method: creating ? 'POST' : 'PUT',
            body,
          },
        ),
      'Role saved',
    );
    if (result) {
      setCreating(false);
      setKey(result.key);
      await reload();
    }
  };

  return (
    <div>
      <PageHeader
        title="Permission matrix"
        description="Platform roles from the panel design: F full, A approve, E edit, V view. System roles are fixed; make a custom role when a team needs something in between. A custom role can’t hold more than you do."
        actions={
          can('staff:create') &&
          !creating && (
            <Btn
              tone="primary"
              size="sm"
              onClick={() => {
                setCreating(true);
                setDraft({ name: '', description: '', permissions: [] });
              }}
            >
              New custom role
            </Btn>
          )
        }
      />
      {creating ? (
        <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <TextField
            label="Role name"
            value={draft.name}
            maxLength={80}
            onChange={(e) => setDraft({ ...draft, name: e.target.value })}
          />
          <TextField
            label="What it’s for"
            value={draft.description}
            maxLength={300}
            onChange={(e) => setDraft({ ...draft, description: e.target.value })}
          />
        </div>
      ) : (
        <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,22rem)_1fr] sm:items-end">
          <ListSelect
            label="Role"
            value={role.key}
            onChange={setKey}
            options={data.roles.map((r) => ({
              value: r.key,
              label: r.name,
              detail: `${r.members} ${r.members === 1 ? 'person' : 'people'}`,
              group: r.isSystem ? 'System roles' : 'Custom roles',
            }))}
          />
          <div className="flex flex-wrap items-center gap-2 text-sm text-slate-600">
            {role.isSystem ? (
              <Badge tone="navy">System role</Badge>
            ) : (
              <Badge tone="info">Custom · {date(role.updatedAt)}</Badge>
            )}
            {role.description && <span>{role.description}</span>}
          </div>
        </div>
      )}
      <Card padded={false}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[40rem] text-sm">
            <caption className="sr-only">
              Permissions for {creating ? 'the new role' : role.name}
            </caption>
            <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th scope="col" className="px-4 py-3 text-start font-semibold">
                  Module
                </th>
                <th scope="col" className="px-3 py-3 text-center font-semibold">
                  Level
                </th>
                {data.actions.map((a) => (
                  <th key={a} scope="col" className="px-3 py-3 text-center font-semibold">
                    {humanize(a)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.modules.map((m) => {
                const l = level(m, draft.permissions);
                return (
                  <tr key={m.module}>
                    <th scope="row" className="px-4 py-2.5 text-start font-medium text-navy">
                      {MODULE_NAMES[m.module] ?? humanize(m.module)}
                    </th>
                    <td className="px-3 py-2.5 text-center">
                      {l === '—' ? (
                        <span className="text-slate-300">—</span>
                      ) : (
                        <Badge tone={LEVEL_TONE[l]}>{l}</Badge>
                      )}
                    </td>
                    {data.actions.map((a) => {
                      const perm = `${m.module}:${a}`;
                      if (!m.actions.includes(a))
                        return (
                          <td key={a} className="px-3 py-2.5 text-center text-slate-300">
                            —
                          </td>
                        );
                      return (
                        <td key={a} className="px-3 py-2.5 text-center">
                          <input
                            type="checkbox"
                            checked={draft.permissions.includes(perm)}
                            disabled={!editable}
                            onChange={() => toggle(perm)}
                            aria-label={`${humanize(a)} ${MODULE_NAMES[m.module] ?? m.module}`}
                            className={cn(
                              'h-4 w-4 cursor-pointer rounded border-slate-300 accent-teal disabled:cursor-not-allowed',
                            )}
                          />
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>
      <div className="mt-4 flex flex-wrap gap-2">
        {editable && (
          <Btn tone="primary" disabled={draft.name.trim().length < 2} onClick={save}>
            {creating ? 'Create role' : 'Save role'}
          </Btn>
        )}
        {creating && <Btn onClick={() => setCreating(false)}>Cancel</Btn>}
        {!creating && !role.isSystem && can('staff:delete') && (
          <Btn
            tone="ghost"
            className="text-red-600"
            disabled={role.members > 0}
            title={role.members > 0 ? 'Remove this role from its staff first' : undefined}
            onClick={() =>
              window.confirm(`Delete the role “${role.name}”?`) &&
              run(async () => {
                await apiFetch(`/admin/access/roles/${role.id}`, { method: 'DELETE' });
                setKey('platform_owner');
                await reload();
              }, 'Role deleted')
            }
          >
            Delete role
          </Btn>
        )}
        {!creating && role.isSystem && (
          <p className="text-sm text-slate-500">
            System roles come from the panel design and can’t be changed.
          </p>
        )}
      </div>
    </div>
  );
}

/* Staff › platform roles */

export interface StaffGrant {
  userId: string;
  status: string;
  roles: Array<{ key: string; name: string; expiresAt: string | null }>;
}

/** Platform roles of each staff member, for the Staff table. */
export function useStaffGrants() {
  const { can } = useAuth();
  return useApi<{ items: StaffGrant[] }>(can('staff:view') ? '/admin/access/grants' : null);
}

/** Picks the platform roles of one staff member (replaces all of them). */
export function StaffRolesDialog({
  staff,
  current,
  onClose,
  onSaved,
}: {
  staff: { id: string; fullName: string } | null;
  current: StaffGrant | undefined;
  onClose: () => void;
  onSaved: () => void;
}) {
  const run = useAction();
  const { data } = useApi<RolesResponse>(staff ? '/admin/access/roles' : null);
  const [keys, setKeys] = useState<string[]>([]);
  const [expiresOn, setExpiresOn] = useState('');
  useEffect(() => {
    setKeys(current?.roles.map((r) => r.key) ?? []);
    setExpiresOn(current?.roles.find((r) => r.expiresAt)?.expiresAt?.slice(0, 10) ?? '');
  }, [current, staff]);
  return (
    <Dialog
      open={Boolean(staff)}
      title={`Platform roles · ${staff?.fullName ?? ''}`}
      onClose={onClose}
    >
      {!data ? (
        <Loading />
      ) : (
        <div className="space-y-4">
          <p className="text-sm text-slate-600">
            Their permissions are the sum of these roles. With none, the default for their staff
            role applies.
          </p>
          <div className="max-h-80 space-y-2 overflow-y-auto">
            {data.roles.map((r) => (
              <Checkbox
                key={r.key}
                checked={keys.includes(r.key)}
                onChange={(e) =>
                  setKeys((k) => (e.target.checked ? [...k, r.key] : k.filter((x) => x !== r.key)))
                }
                label={
                  <span>
                    <span className="font-medium text-navy">{r.name}</span>
                    {r.description && (
                      <span className="block text-xs text-slate-500">{r.description}</span>
                    )}
                  </span>
                }
              />
            ))}
          </div>
          <TextField
            label="Access ends on (optional)"
            type="date"
            value={expiresOn}
            onChange={(e) => setExpiresOn(e.target.value)}
            hint="For temporary access, such as an auditor for one quarter."
          />
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Btn onClick={onClose}>Cancel</Btn>
            <Btn
              tone="primary"
              onClick={async () => {
                if (!staff) return;
                const ok = await run(
                  () =>
                    apiFetch(`/admin/access/grants/${staff.id}`, {
                      method: 'PUT',
                      body: { roleKeys: keys, expiresOn: expiresOn || undefined },
                    }),
                  'Roles saved',
                );
                if (ok) onSaved();
              }}
            >
              Save roles
            </Btn>
          </div>
        </div>
      )}
    </Dialog>
  );
}

/* Approvals */

interface ApprovalPage extends PageOf<ApprovalRow> {
  pending: number;
}

interface Policy {
  id: string;
  action: string;
  label: string;
  thresholdPaise: number | null;
  makerRoleKey: string;
  checkerRoleKey: string;
  enabled: boolean;
}

/** Approvals (panel design page 9): maker-checker requests and the policies behind them. */
export function ApprovalsPage() {
  const { can, profile } = useAuth();
  const run = useAction();
  const [filters, setFilters] = useQueryState({ tab: 'PENDING', page: '1' });
  const isPolicies = filters.tab === 'POLICIES';
  const { data, error, reload } = useApi<ApprovalPage>(
    isPolicies
      ? null
      : `/admin/approvals${qs({ status: filters.tab === 'ALL' ? undefined : filters.tab, page: filters.page })}`,
  );
  const [deciding, setDeciding] = useState<{ row: ApprovalRow; approve: boolean } | null>(null);

  return (
    <div>
      <PageHeader
        title="Approvals"
        description="Risky actions need two people: one makes the request, another with the checker role approves it. Nobody can approve their own request."
      />
      <Tabs
        label="Approvals"
        value={filters.tab}
        onChange={(tab) => setFilters({ tab, page: '1' })}
        tabs={[
          { key: 'PENDING', label: 'Waiting', count: data?.pending },
          { key: 'APPROVED', label: 'Approved' },
          { key: 'REJECTED', label: 'Rejected' },
          { key: 'ALL', label: 'All' },
          ...(can('settings:view') ? [{ key: 'POLICIES', label: 'Policies' }] : []),
        ]}
      />
      {isPolicies ? (
        <PoliciesTab />
      ) : error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !data ? (
        <Loading />
      ) : (
        <>
          <DataTable
            caption="Approval requests"
            rows={data.items}
            rowKey={(a) => a.id}
            empty={
              <EmptyState
                title={filters.tab === 'PENDING' ? 'Nothing waiting for approval' : 'No requests'}
              />
            }
            columns={[
              {
                key: 's',
                header: 'Request',
                primary: true,
                cell: (a) => (
                  <span>
                    <span className="font-medium text-navy">{a.summary}</span>
                    <span className="block text-xs text-slate-500">
                      {a.label ?? humanize(a.action)}
                    </span>
                  </span>
                ),
              },
              { key: 'p', header: 'Note', cell: (a) => a.proof ?? '—', hideOnMobile: true },
              {
                key: 'm',
                header: 'Made by',
                cell: (a) => `${a.makerName ?? '—'} · ${dateTime(a.createdAt)}`,
              },
              {
                key: 'c',
                header: 'Checker',
                cell: (a) =>
                  a.checkerName
                    ? `${a.checkerName}${a.decisionNote ? `: ${a.decisionNote}` : ''}`
                    : humanize(a.checkerRoleKey ?? ''),
                hideOnMobile: true,
              },
              { key: 'st', header: 'Status', cell: (a) => <StatusBadge value={a.status} /> },
              {
                key: 'x',
                header: '',
                cell: (a) =>
                  a.status === 'PENDING' &&
                  a.makerId !== profile?.user.id && (
                    <span className="flex gap-1.5">
                      <Btn
                        size="sm"
                        tone="primary"
                        onClick={() => setDeciding({ row: a, approve: true })}
                      >
                        Approve
                      </Btn>
                      <Btn
                        size="sm"
                        tone="ghost"
                        className="text-red-600"
                        onClick={() => setDeciding({ row: a, approve: false })}
                      >
                        Reject
                      </Btn>
                    </span>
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
      {deciding && (
        <ReasonDialog
          open
          title={deciding.approve ? 'Approve request' : 'Reject request'}
          description={deciding.row.summary}
          confirmLabel={deciding.approve ? 'Approve' : 'Reject'}
          tone={deciding.approve ? 'primary' : 'danger'}
          reasonRequired={!deciding.approve}
          reasonLabel={deciding.approve ? 'Note (optional)' : 'Why it’s rejected'}
          onClose={() => setDeciding(null)}
          onConfirm={async (note) => {
            const ok = await run(
              () =>
                apiFetch(`/admin/approvals/${deciding.row.id}/decide`, {
                  method: 'POST',
                  body: { approve: deciding.approve, note: note || undefined },
                }),
              deciding.approve ? 'Approved and carried out' : 'Rejected',
            );
            if (ok) {
              setDeciding(null);
              await reload();
            }
          }}
        />
      )}
    </div>
  );
}

function PoliciesTab() {
  const { can } = useAuth();
  const run = useAction();
  const { data, error, reload } = useApi<Policy[]>('/admin/approvals/policies');
  const { data: roles } = useApi<RolesResponse>('/admin/access/roles');
  const [editing, setEditing] = useState<{
    policy: Policy;
    threshold: number | null;
    checker: string;
    enabled: boolean;
  } | null>(null);
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return <Loading />;
  const roleName = (key: string) => roles?.roles.find((r) => r.key === key)?.name ?? humanize(key);
  return (
    <>
      <DataTable
        caption="Approval policies"
        rows={data}
        rowKey={(p) => p.id}
        columns={[
          { key: 'l', header: 'Action', primary: true, cell: (p) => p.label },
          { key: 'm', header: 'Maker', cell: (p) => roleName(p.makerRoleKey) },
          { key: 'c', header: 'Checker', cell: (p) => roleName(p.checkerRoleKey) },
          {
            key: 't',
            header: 'Above',
            cell: (p) => (p.thresholdPaise === null ? 'Always' : money(p.thresholdPaise)),
          },
          {
            key: 'e',
            header: 'Status',
            cell: (p) => (p.enabled ? <Badge tone="success">On</Badge> : <Badge>Off</Badge>),
          },
          {
            key: 'x',
            header: '',
            cell: (p) =>
              can('settings:edit') && (
                <Btn
                  size="sm"
                  onClick={() =>
                    setEditing({
                      policy: p,
                      threshold: p.thresholdPaise === null ? null : p.thresholdPaise / 100,
                      checker: p.checkerRoleKey,
                      enabled: p.enabled,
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
        open={Boolean(editing)}
        title={editing?.policy.label ?? ''}
        onClose={() => setEditing(null)}
      >
        {editing && (
          <div className="space-y-4">
            <Toggle
              label="Needs a second person"
              checked={editing.enabled}
              onChange={(enabled) => setEditing({ ...editing, enabled })}
            />
            <ListSelect
              label="Checker role"
              value={editing.checker}
              onChange={(checker) => setEditing({ ...editing, checker })}
              options={(roles?.roles ?? []).map((r) => ({ value: r.key, label: r.name }))}
            />
            {editing.policy.thresholdPaise !== null && (
              <NumberInput
                label="Only above this amount"
                unit="₹"
                min={0}
                value={editing.threshold}
                onChange={(threshold) => setEditing({ ...editing, threshold })}
              />
            )}
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Btn onClick={() => setEditing(null)}>Cancel</Btn>
              <Btn
                tone="primary"
                onClick={async () => {
                  const ok = await run(
                    () =>
                      apiFetch(`/admin/approvals/policies/${editing.policy.id}`, {
                        method: 'PATCH',
                        body: {
                          enabled: editing.enabled,
                          checkerRoleKey: editing.checker,
                          ...(editing.policy.thresholdPaise !== null
                            ? { thresholdPaise: Math.round((editing.threshold ?? 0) * 100) }
                            : {}),
                        },
                      }),
                    'Policy saved',
                  );
                  if (ok) {
                    setEditing(null);
                    await reload();
                  }
                }}
              >
                Save policy
              </Btn>
            </div>
          </div>
        )}
      </Dialog>
    </>
  );
}

/* MFA and IP allowlist */

interface Security {
  ipAllowlistEnabled: boolean;
  ipAllowlist: string[];
}

/** MFA and IP allowlist (panel design page 3, Settings). */
export function SecuritySettings() {
  const { data: me } = useApi<{ ip: string }>('/admin/access/my-ip');
  const [entry, setEntry] = useState('');
  return (
    <SettingsGroupPage<Security>
      group="security"
      title="MFA and IP allowlist"
      description="Two-step sign-in is always on for every staff member. The allowlist limits which networks can use the admin panel."
      superAdminOnly
      validate={(d) =>
        d.ipAllowlistEnabled && d.ipAllowlist.length === 0
          ? 'Add at least one address before turning the allowlist on'
          : d.ipAllowlistEnabled &&
              me &&
              !me.ip.startsWith('127.') &&
              me.ip !== '::1' &&
              !d.ipAllowlist.some((x) => x === me.ip || x.includes('/'))
            ? `Your address ${me.ip} isn’t on the list, so you would lock yourself out`
            : null
      }
    >
      {(d, set) => (
        <>
          <Card title="Two-step sign-in" className="mb-4">
            <p className="text-sm text-slate-600">
              Required for all staff, with an authenticator app and recovery codes. Reset a person’s
              two-step sign-in from Staff.
            </p>
          </Card>
          <Card title="IP allowlist">
            <Toggle
              label="Only allow these networks"
              description="Sign-ins and requests from any other address are refused. The server itself is always allowed."
              checked={d.ipAllowlistEnabled}
              onChange={(ipAllowlistEnabled) => set((x) => ({ ...x, ipAllowlistEnabled }))}
            />
            {me && (
              <p className="mt-2 text-sm text-slate-600">
                Your address right now: <code>{me.ip}</code>
              </p>
            )}
            <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-end">
              <div className="flex-1">
                <TextField
                  label="Address or range"
                  value={entry}
                  placeholder="203.0.113.10 or 203.0.113.0/24"
                  onChange={(e) => setEntry(e.target.value.trim())}
                />
              </div>
              <Btn
                disabled={!entry}
                onClick={() => {
                  set((x) => ({ ...x, ipAllowlist: [...new Set([...x.ipAllowlist, entry])] }));
                  setEntry('');
                }}
              >
                Add
              </Btn>
              {me && !d.ipAllowlist.includes(me.ip) && (
                <Btn onClick={() => set((x) => ({ ...x, ipAllowlist: [...x.ipAllowlist, me.ip] }))}>
                  Add my address
                </Btn>
              )}
            </div>
            <ul className="mt-3 divide-y divide-slate-100 rounded-lg border border-slate-200">
              {d.ipAllowlist.length === 0 && (
                <li className="px-3 py-2 text-sm text-slate-500">No addresses yet</li>
              )}
              {d.ipAllowlist.map((ip) => (
                <li key={ip} className="flex items-center justify-between px-3 py-2 text-sm">
                  <code>{ip}</code>
                  <Btn
                    size="sm"
                    tone="ghost"
                    onClick={() =>
                      set((x) => ({ ...x, ipAllowlist: x.ipAllowlist.filter((i) => i !== ip) }))
                    }
                  >
                    Remove
                  </Btn>
                </li>
              ))}
            </ul>
          </Card>
        </>
      )}
    </SettingsGroupPage>
  );
}
