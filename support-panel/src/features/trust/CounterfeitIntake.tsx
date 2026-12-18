'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import {
  Badge,
  type BadgeTone,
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
  TextArea,
  Toolbar,
  useAction,
} from '@/components/ui';
import { Checkbox, Dialog, ListSelect, TextField } from '@/design-system';
import { useAuth } from '@/features/auth/auth-provider';
import { ApiError, apiBlob, apiFetch, apiUpload, qs } from '@/lib/http';
import { count, date, dateTime, humanize } from '@/lib/format';
import { useApi, useQueryState } from '@/lib/use-api';

type CaseStatus = 'NEW' | 'INVESTIGATING' | 'WITH_BRAND' | 'DECIDED';
type CaseSource = 'VERIFY_PAGE' | 'SCAN_ALERT' | 'REPORT' | 'STAFF';
type Decision = 'COUNTERFEIT' | 'GENUINE' | 'INCONCLUSIVE';

interface CaseRow {
  id: string;
  caseNumber: string;
  source: CaseSource;
  status: CaseStatus;
  code: string | null;
  brandName: string | null;
  productName: string | null;
  vendorName: string | null;
  description: string;
  reporterName: string | null;
  reporterContact: string | null;
  decision: Decision | null;
  photos: number;
  createdAt: string;
}

interface CaseDetail extends Omit<CaseRow, 'photos'> {
  organizationId: string | null;
  productId: string | null;
  vendorId: string | null;
  purchasedFrom: string | null;
  assigneeName: string | null;
  routedAt: string | null;
  routeNote: string | null;
  decisionNote: string | null;
  decidedByName: string | null;
  decidedAt: string | null;
  evidence: Array<{
    id: string;
    kind: 'NOTE' | 'PHOTO';
    body: string | null;
    addedBy: 'CUSTOMER' | 'STAFF';
    authorName: string | null;
    createdAt: string;
  }>;
  unit: { batch: string | null; issuedAt: string; firstScannedAt: string | null } | null;
  scans: Array<{
    id: string;
    result: string;
    city: string | null;
    state: string | null;
    pincode: string | null;
    device: string | null;
    scannedAt: string;
  }>;
  scanSummary: { total: number; devices: number; cities: string[] };
  otherCases: Array<{ id: string; caseNumber: string; status: CaseStatus; decision: Decision | null }>;
}

const STATUS: Record<CaseStatus, { label: string; tone: BadgeTone }> = {
  NEW: { label: 'New', tone: 'warning' },
  INVESTIGATING: { label: 'Investigating', tone: 'info' },
  WITH_BRAND: { label: 'With brand protection', tone: 'navy' },
  DECIDED: { label: 'Decided', tone: 'neutral' },
};

const SOURCE: Record<CaseSource, string> = {
  VERIFY_PAGE: 'Verify page',
  SCAN_ALERT: 'Scan alert',
  REPORT: 'Listing report',
  STAFF: 'Logged by staff',
};

const DECISION: Record<Decision, { label: string; tone: BadgeTone }> = {
  COUNTERFEIT: { label: 'Counterfeit', tone: 'danger' },
  GENUINE: { label: 'Genuine', tone: 'success' },
  INCONCLUSIVE: { label: 'Inconclusive', tone: 'neutral' },
};

interface PageOf<T> {
  items: T[];
  page: number;
  total: number;
  totalPages: number;
}

/** Counterfeit intake (panel design page 7): suspected fakes from the verify page, scan alerts and reports. */
export function CounterfeitIntake() {
  const { can } = useAuth();
  const router = useRouter();
  const [f, setF] = useQueryState({ q: '', status: '', source: '', page: '1' });
  const { data, error, loading, reload } = useApi<
    PageOf<CaseRow> & { totals: Partial<Record<CaseStatus, number>> }
  >(`/admin/counterfeit${qs(f)}`);
  const [creating, setCreating] = useState(false);
  return (
    <div>
      <PageHeader
        title="Counterfeit intake"
        description="Products customers think are fake, codes scanned in suspicious ways, and listings reported as counterfeit. Collect the evidence, send the case to the brand’s protection team and record the decision."
        actions={
          can('trust:edit') && (
            <Btn tone="primary" size="sm" onClick={() => setCreating(true)}>
              Open a case
            </Btn>
          )
        }
      />
      {data && (
        <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="New" value={count(data.totals.NEW)} tone={data.totals.NEW ? 'alert' : 'default'} />
          <Stat label="Investigating" value={count(data.totals.INVESTIGATING)} />
          <Stat label="With brand protection" value={count(data.totals.WITH_BRAND)} />
          <Stat label="Decided" value={count(data.totals.DECIDED)} />
        </div>
      )}
      <Toolbar>
        <SearchInput
          value={f.q}
          onChange={(q) => setF({ q, page: '1' })}
          placeholder="Case, code, brand, product or partner"
        />
        <FilterSelect
          label="Status"
          value={f.status as CaseStatus | ''}
          onChange={(status) => setF({ status, page: '1' })}
          options={(Object.keys(STATUS) as CaseStatus[]).map((value) => ({
            value,
            label: STATUS[value].label,
          }))}
        />
        <FilterSelect
          label="Source"
          value={f.source as CaseSource | ''}
          onChange={(source) => setF({ source, page: '1' })}
          options={(Object.keys(SOURCE) as CaseSource[]).map((value) => ({ value, label: SOURCE[value] }))}
        />
      </Toolbar>
      {error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !data ? (
        <Loading />
      ) : (
        <div className={loading ? 'opacity-60' : undefined}>
          <DataTable
            caption="Counterfeit cases"
            rows={data.items}
            rowKey={(r) => r.id}
            rowHref={(r) => `/counterfeit-intake/${r.id}`}
            empty={<EmptyState title="No cases" body="Reports from the verify page and scan alerts appear here." />}
            columns={[
              {
                key: 'c',
                header: 'Case',
                primary: true,
                cell: (r) => (
                  <span>
                    <span className="font-medium text-navy">{r.caseNumber}</span>
                    <span className="block max-w-md truncate text-xs text-slate-500">{r.description}</span>
                  </span>
                ),
              },
              {
                key: 'p',
                header: 'Product',
                cell: (r) => (
                  <span className="text-xs">
                    {r.productName ?? '—'}
                    <span className="block text-slate-500">{r.brandName ?? 'Brand unknown'}</span>
                  </span>
                ),
              },
              { key: 'v', header: 'Partner', cell: (r) => r.vendorName ?? '—', hideOnMobile: true },
              { key: 's', header: 'From', cell: (r) => SOURCE[r.source], hideOnMobile: true },
              {
                key: 'e',
                header: 'Photos',
                cell: (r) => count(r.photos),
                align: 'end',
                hideOnMobile: true,
              },
              { key: 'd', header: 'Opened', cell: (r) => date(r.createdAt), hideOnMobile: true },
              {
                key: 'st',
                header: 'Status',
                cell: (r) =>
                  r.decision ? (
                    <Badge tone={DECISION[r.decision].tone}>{DECISION[r.decision].label}</Badge>
                  ) : (
                    <Badge tone={STATUS[r.status].tone}>{STATUS[r.status].label}</Badge>
                  ),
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
      <NewCaseDialog
        open={creating}
        onClose={() => setCreating(false)}
        onCreated={(id) => router.push(`/counterfeit-intake/${id}`)}
      />
    </div>
  );
}

function NewCaseDialog({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const [f, setF] = useState({ code: '', orderNumber: '', purchasedFrom: '', description: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ field?: string; message: string } | null>(null);
  return (
    <Dialog open={open} title="Open a counterfeit case" onClose={onClose}>
      {open && (
        <form
          className="space-y-4"
          noValidate
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError(null);
            try {
              const c = await apiFetch<{ id: string }>('/admin/counterfeit', {
                method: 'POST',
                body: {
                  code: f.code || undefined,
                  orderNumber: f.orderNumber || undefined,
                  purchasedFrom: f.purchasedFrom || undefined,
                  description: f.description,
                },
              });
              onCreated(c.id);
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
          <TextField
            label="Code printed on the product (optional)"
            value={f.code}
            maxLength={64}
            onChange={(e) => setF({ ...f, code: e.target.value })}
            hint="Links the case to the brand and shows the scan history."
          />
          <TextField
            label="Order number (optional)"
            value={f.orderNumber}
            maxLength={20}
            onChange={(e) => setF({ ...f, orderNumber: e.target.value })}
            error={error?.field === 'orderNumber' ? error.message : undefined}
          />
          <TextField
            label="Bought from (optional)"
            value={f.purchasedFrom}
            maxLength={200}
            onChange={(e) => setF({ ...f, purchasedFrom: e.target.value })}
          />
          <TextArea
            label="What looks fake"
            value={f.description}
            onChange={(description) => setF({ ...f, description })}
            rows={4}
            maxLength={1000}
          />
          {error && error.field !== 'orderNumber' && (
            <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
              {error.message}
            </p>
          )}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Btn onClick={onClose}>Cancel</Btn>
            <Btn tone="primary" type="submit" loading={busy} disabled={f.description.trim().length < 10}>
              Open case
            </Btn>
          </div>
        </form>
      )}
    </Dialog>
  );
}

/** A case photo, fetched with the staff session. */
function Photo({ caseId, evidenceId }: { caseId: string; evidenceId: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let objectUrl: string | null = null;
    apiBlob(`/admin/counterfeit/${caseId}/photos/${evidenceId}`)
      .then((blob) => {
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      })
      .catch(() => setFailed(true));
    return () => {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [caseId, evidenceId]);
  if (failed)
    return (
      <div className="flex aspect-square items-center justify-center rounded-lg bg-slate-100 text-xs text-slate-500">
        Couldn’t load
      </div>
    );
  if (!url) return <div className="aspect-square animate-pulse rounded-lg bg-slate-100" />;
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" className="block">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={url} alt="Evidence photo" className="aspect-square w-full rounded-lg border border-slate-200 object-cover" />
    </a>
  );
}

export function CounterfeitCasePage({ id }: { id: string }) {
  const { can } = useAuth();
  const run = useAction();
  const { data, error, reload, setData } = useApi<CaseDetail>(`/admin/counterfeit/${id}`);
  const [note, setNote] = useState('');
  const [uploading, setUploading] = useState(false);
  const [routing, setRouting] = useState(false);
  const [deciding, setDeciding] = useState(false);
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return <Loading />;
  const editable = can('trust:edit') && data.status !== 'DECIDED';
  const photos = data.evidence.filter((e) => e.kind === 'PHOTO');
  const notes = data.evidence.filter((e) => e.kind === 'NOTE');
  return (
    <div>
      <PageHeader
        back={{ href: '/counterfeit-intake', label: 'Counterfeit intake' }}
        title={`Case ${data.caseNumber}`}
        description={`${SOURCE[data.source]} · opened ${dateTime(data.createdAt)}`}
        meta={
          data.decision ? (
            <Badge tone={DECISION[data.decision].tone}>{DECISION[data.decision].label}</Badge>
          ) : (
            <Badge tone={STATUS[data.status].tone}>{STATUS[data.status].label}</Badge>
          )
        }
        actions={
          editable && (
            <span className="flex flex-wrap gap-2">
              {data.status !== 'WITH_BRAND' && (
                <Btn size="sm" onClick={() => setRouting(true)} disabled={!data.organizationId}>
                  Send to brand protection
                </Btn>
              )}
              {can('trust:approve') && (
                <Btn size="sm" tone="primary" onClick={() => setDeciding(true)}>
                  Record decision
                </Btn>
              )}
            </span>
          )
        }
      />
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card title="What was reported">
            <p className="whitespace-pre-line text-sm text-slate-700">{data.description}</p>
            <div className="mt-4">
              <KeyValues
                items={[
                  ['Printed code', data.code ? <code key="c" className="text-xs">{data.code}</code> : '—'],
                  ['Brand', data.brandName ?? 'Not known (code not ours)'],
                  ['Product', data.productName ?? '—'],
                  ['Batch', data.unit?.batch ?? '—'],
                  ['Partner', data.vendorName ?? '—'],
                  ['Bought from', data.purchasedFrom ?? '—'],
                  ['Reported by', [data.reporterName, data.reporterContact].filter(Boolean).join(' · ') || '—'],
                  ['Handled by', data.assigneeName ?? '—'],
                ]}
              />
            </div>
            {!data.organizationId && data.status !== 'DECIDED' && (
              <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
                The code isn’t one a brand issued through Trustlon, so there is no brand to send this to.
                An unknown code is itself a strong sign of a fake.
              </p>
            )}
          </Card>
          <Card title={`Scan history (${count(data.scanSummary.total)})`} padded={false}>
            {data.scans.length === 0 ? (
              <p className="p-4 text-sm text-slate-500">
                {data.code ? 'This code has never been scanned.' : 'No code on this case.'}
              </p>
            ) : (
              <>
                <p className="px-4 pt-4 text-sm text-slate-600">
                  {count(data.scanSummary.devices)} devices in {count(data.scanSummary.cities.length)} cities
                  {data.scanSummary.cities.length ? `: ${data.scanSummary.cities.slice(0, 8).join(', ')}` : ''}.
                  {data.unit?.firstScannedAt && ` First scanned ${dateTime(data.unit.firstScannedAt)}.`}
                </p>
                <DataTable
                  caption="Scans"
                  rows={data.scans}
                  rowKey={(s) => s.id}
                  columns={[
                    { key: 'w', header: 'When', cell: (s) => dateTime(s.scannedAt) },
                    {
                      key: 'p',
                      header: 'Where',
                      cell: (s) => [s.city, s.state, s.pincode].filter(Boolean).join(', ') || '—',
                    },
                    { key: 'd', header: 'Device', cell: (s) => (s.device ? <code className="text-xs">{s.device}</code> : '—') },
                    { key: 'r', header: 'Result', cell: (s) => humanize(s.result) },
                  ]}
                />
              </>
            )}
          </Card>
          <Card
            title={`Photos (${photos.length})`}
            actions={
              editable && (
                <label className="inline-flex h-8 cursor-pointer items-center rounded-lg border border-slate-300 px-3 text-xs font-semibold text-navy hover:bg-slate-50">
                  {uploading ? 'Uploading…' : 'Add photos'}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    multiple
                    className="sr-only"
                    disabled={uploading}
                    onChange={async (e) => {
                      const files = [...(e.target.files ?? [])].slice(0, 5);
                      e.target.value = '';
                      if (!files.length) return;
                      setUploading(true);
                      const form = new FormData();
                      for (const file of files) form.append('photos', file);
                      const updated = await run(
                        () => apiUpload<CaseDetail>(`/admin/counterfeit/${id}/photos`, form),
                        'Photos added',
                      );
                      if (updated) setData(updated);
                      setUploading(false);
                    }}
                  />
                </label>
              )
            }
          >
            {photos.length === 0 ? (
              <p className="text-sm text-slate-500">No photos yet.</p>
            ) : (
              <div className="grid grid-cols-3 gap-3 sm:grid-cols-4">
                {photos.map((p) => (
                  <figure key={p.id}>
                    <Photo caseId={id} evidenceId={p.id} />
                    <figcaption className="mt-1 text-[11px] text-slate-500">
                      {p.addedBy === 'CUSTOMER' ? 'Customer' : (p.authorName ?? 'Staff')}
                    </figcaption>
                  </figure>
                ))}
              </div>
            )}
          </Card>
        </div>
        <div className="space-y-4">
          {data.status === 'DECIDED' && (
            <Card title="Decision">
              <p className="text-sm">
                <Badge tone={DECISION[data.decision!].tone}>{DECISION[data.decision!].label}</Badge>
              </p>
              <p className="mt-2 whitespace-pre-line text-sm text-slate-700">{data.decisionNote}</p>
              <p className="mt-2 text-xs text-slate-500">
                {data.decidedByName} · {dateTime(data.decidedAt)}
              </p>
            </Card>
          )}
          {data.routedAt && (
            <Card title="Brand protection">
              <p className="text-sm text-slate-700">{data.routeNote}</p>
              <p className="mt-1 text-xs text-slate-500">
                Sent to {data.brandName} on {dateTime(data.routedAt)}
              </p>
            </Card>
          )}
          <Card title="Investigation notes">
            {notes.length === 0 ? (
              <p className="text-sm text-slate-500">No notes yet.</p>
            ) : (
              <ul className="space-y-3 text-sm">
                {notes.map((n) => (
                  <li key={n.id}>
                    <p className="whitespace-pre-line text-slate-700">{n.body}</p>
                    <p className="text-xs text-slate-500">
                      {n.authorName ?? 'Staff'} · {dateTime(n.createdAt)}
                    </p>
                  </li>
                ))}
              </ul>
            )}
            {can('trust:edit') && (
              <form
                className="mt-4 space-y-2"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const updated = await run(
                    () => apiFetch<CaseDetail>(`/admin/counterfeit/${id}/notes`, { method: 'POST', body: { body: note } }),
                    'Note added',
                  );
                  if (updated) {
                    setData(updated);
                    setNote('');
                  }
                }}
              >
                <TextArea label="Add a note" value={note} onChange={setNote} rows={3} maxLength={1000} />
                <Btn size="sm" type="submit" disabled={note.trim().length < 2}>
                  Add note
                </Btn>
              </form>
            )}
          </Card>
          {data.otherCases.length > 0 && (
            <Card title="Other cases for this code">
              <ul className="space-y-1 text-sm">
                {data.otherCases.map((o) => (
                  <li key={o.id}>
                    <a href={`/counterfeit-intake/${o.id}`} className="text-teal-600 hover:underline">
                      {o.caseNumber}
                    </a>{' '}
                    · {o.decision ? DECISION[o.decision].label : STATUS[o.status].label}
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      </div>
      <RouteDialog
        open={routing}
        brand={data.brandName}
        onClose={() => setRouting(false)}
        onSave={async (routeNote) => {
          const updated = await run(
            () => apiFetch<CaseDetail>(`/admin/counterfeit/${id}/route`, { method: 'POST', body: { note: routeNote } }),
            'Sent to brand protection',
          );
          if (updated) {
            setData(updated);
            setRouting(false);
          }
        }}
      />
      <DecideDialog
        open={deciding}
        hasProduct={Boolean(data.productId)}
        hasVendor={Boolean(data.vendorId)}
        onClose={() => setDeciding(false)}
        onSave={async (body) => {
          const updated = await run(
            () => apiFetch<CaseDetail>(`/admin/counterfeit/${id}/decide`, { method: 'POST', body }),
            'Decision recorded',
          );
          if (updated) {
            setData(updated);
            setDeciding(false);
          }
        }}
      />
    </div>
  );
}

function RouteDialog({
  open,
  brand,
  onClose,
  onSave,
}: {
  open: boolean;
  brand: string | null;
  onClose: () => void;
  onSave: (note: string) => Promise<void>;
}) {
  const [note, setNote] = useState('');
  return (
    <Dialog open={open} title={`Send to ${brand ?? 'the brand'}’s protection team`} onClose={onClose}>
      {open && (
        <form
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            await onSave(note);
          }}
        >
          <TextArea
            label="What should the brand check?"
            value={note}
            onChange={setNote}
            rows={4}
            maxLength={500}
          />
          <p className="text-xs text-slate-500">
            The brand sees the case, the photos and the scan history. You still record the final
            decision here.
          </p>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Btn onClick={onClose}>Cancel</Btn>
            <Btn tone="primary" type="submit" disabled={note.trim().length < 3}>
              Send
            </Btn>
          </div>
        </form>
      )}
    </Dialog>
  );
}

function DecideDialog({
  open,
  hasProduct,
  hasVendor,
  onClose,
  onSave,
}: {
  open: boolean;
  hasProduct: boolean;
  hasVendor: boolean;
  onClose: () => void;
  onSave: (body: {
    decision: Decision;
    note: string;
    delistProduct: boolean;
    holdPayouts: boolean;
  }) => Promise<void>;
}) {
  const [decision, setDecision] = useState<Decision>('COUNTERFEIT');
  const [note, setNote] = useState('');
  const [delist, setDelist] = useState(true);
  const [hold, setHold] = useState(true);
  return (
    <Dialog open={open} title="Record the decision" onClose={onClose}>
      {open && (
        <form
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            await onSave({
              decision,
              note,
              delistProduct: decision === 'COUNTERFEIT' && hasProduct && hasVendor && delist,
              holdPayouts: decision === 'COUNTERFEIT' && hasVendor && hold,
            });
          }}
        >
          <ListSelect
            label="Decision"
            value={decision}
            onChange={(v) => setDecision(v as Decision)}
            options={[
              { value: 'COUNTERFEIT', label: 'Counterfeit: the product is fake' },
              { value: 'GENUINE', label: 'Genuine: nothing wrong' },
              { value: 'INCONCLUSIVE', label: 'Inconclusive: not enough evidence' },
            ]}
          />
          <TextArea label="Reason" value={note} onChange={setNote} rows={4} maxLength={1000} />
          {decision === 'COUNTERFEIT' && hasVendor && (
            <div className="space-y-2 rounded-lg bg-slate-50 p-3">
              {hasProduct && (
                <Checkbox
                  label="Take the partner’s listing off the store"
                  checked={delist}
                  onChange={(e) => setDelist(e.target.checked)}
                />
              )}
              <Checkbox
                label="Hold the partner’s payouts"
                checked={hold}
                onChange={(e) => setHold(e.target.checked)}
              />
            </div>
          )}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Btn onClick={onClose}>Cancel</Btn>
            <Btn tone="primary" type="submit" disabled={note.trim().length < 5}>
              Save decision
            </Btn>
          </div>
        </form>
      )}
    </Dialog>
  );
}
