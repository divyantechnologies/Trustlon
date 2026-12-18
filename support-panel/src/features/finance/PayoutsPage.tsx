'use client';

import { useState } from 'react';
import {
  Badge,
  type Column,
  type BadgeTone,
  Btn,
  Card,
  DataTable,
  EmptyState,
  ErrorState,
  KeyValues,
  Loading,
  PageHeader,
  Pagination,
  ReasonDialog,
  Stat,
  Tabs,
  TextArea,
  useAction,
} from '@/components/ui';
import { Dialog, TextField } from '@/design-system';
import { useAuth } from '@/features/auth/auth-provider';
import { apiFetch, qs } from '@/lib/http';
import { count, date, dateTime, money, moneyWhole, todayIst } from '@/lib/format';
import { useApi, useQueryState } from '@/lib/use-api';

interface Preview {
  cutoff: string;
  partners: Array<{
    vendorId: string;
    vendorName: string;
    subOrders: number;
    grossPaise: number;
    commissionPaise: number;
    gatewayFeePaise: number;
    gstOnFeesPaise: number;
    tcsPaise: number;
    tdsPaise: number;
    codNettedPaise: number;
    netPaise: number;
    onHold: string | null;
  }>;
  totals: { partners: number; subOrders: number; netPaise: number };
}

/**
 * The money columns of a payout, in the names finance uses: what came in from sales, the
 * partner associate commission, sales expenses (gateway fee), GST on those fees, TCS and TDS,
 * COD owed and netted, then what is paid out.
 */
function breakdownColumns<
  T extends {
    grossPaise: number;
    commissionPaise: number;
    gatewayFeePaise: number;
    gstOnFeesPaise: number;
    tcsPaise: number;
    tdsPaise: number;
    codNettedPaise: number;
  },
>(): Array<Column<T>> {
  return [
    { key: 'g', header: 'Sales inward amount', cell: (r) => money(r.grossPaise), align: 'end' },
    {
      key: 'c',
      header: 'Partner associate commission',
      cell: (r) => money(r.commissionPaise),
      align: 'end',
      hideOnMobile: true,
    },
    {
      key: 'f',
      header: 'Sales expenses',
      cell: (r) => money(r.gatewayFeePaise),
      align: 'end',
      hideOnMobile: true,
    },
    { key: 'gst', header: 'GST', cell: (r) => money(r.gstOnFeesPaise), align: 'end', hideOnMobile: true },
    {
      key: 't',
      header: 'TCS/TDS',
      cell: (r) => money(r.tcsPaise + r.tdsPaise),
      align: 'end',
      hideOnMobile: true,
    },
    {
      key: 'cod',
      header: 'COD',
      cell: (r) => (r.codNettedPaise ? money(r.codNettedPaise) : '—'),
      align: 'end',
      hideOnMobile: true,
    },
  ];
}

type RunStatus = 'PENDING_APPROVAL' | 'APPROVED' | 'PAID' | 'CANCELLED';

interface RunRow {
  id: string;
  runNumber: string;
  status: RunStatus;
  cutoffOn: string;
  partners: number;
  subOrders: number;
  grossPaise: number;
  deductionsPaise: number;
  netPaise: number;
  note: string | null;
  createdByName: string | null;
  createdAt: string;
  approvedAt: string | null;
  paidAt: string | null;
  paidLines: number;
}

interface RunDetail extends Omit<RunRow, 'paidLines'> {
  lines: Array<{
    id: string;
    vendorName: string;
    subOrders: number;
    grossPaise: number;
    commissionPaise: number;
    gatewayFeePaise: number;
    gstOnFeesPaise: number;
    tcsPaise: number;
    tdsPaise: number;
    codNettedPaise: number;
    netPaise: number;
    transferStatus: string | null;
    transferError: string | null;
    utr: string | null;
    paidAt: string | null;
  }>;
  approval: {
    status: string;
    makerName: string | null;
    checkerName: string | null;
    decisionNote: string | null;
    decidedAt: string | null;
  } | null;
}

const RUN_STATUS: Record<RunStatus, { label: string; tone: BadgeTone }> = {
  PENDING_APPROVAL: { label: 'Waiting for approval', tone: 'warning' },
  APPROVED: { label: 'Approved, paying out', tone: 'info' },
  PAID: { label: 'Paid', tone: 'success' },
  CANCELLED: { label: 'Cancelled', tone: 'neutral' },
};

/** Settlements and payouts (panel design page 7): payout runs with maker-checker approval. */
export function PayoutsPage() {
  const [filters, setFilters] = useQueryState({ tab: 'due', page: '1' });
  return (
    <div>
      <PageHeader
        title="Settlements and payouts"
        description="Partners are paid for online orders once the return window and escrow have passed. Build a run, a finance controller approves it, then record the bank UTR of each transfer."
      />
      <Tabs
        label="Payouts"
        value={filters.tab}
        onChange={(tab) => setFilters({ tab, page: '1' })}
        tabs={[
          { key: 'due', label: 'Due now' },
          { key: 'runs', label: 'Payout runs' },
        ]}
      />
      {filters.tab === 'runs' ? (
        <Runs page={filters.page} onPage={(page) => setFilters({ page: String(page) })} />
      ) : (
        <Due onCreated={() => setFilters({ tab: 'runs', page: '1' })} />
      )}
    </div>
  );
}

function Due({ onCreated }: { onCreated: () => void }) {
  const { can } = useAuth();
  const run = useAction();
  const [cutoff, setCutoff] = useState(todayIst());
  const { data, error, reload } = useApi<Preview>(
    `/admin/finance-ops/payouts/preview${qs({ cutoff })}`,
  );
  const [creating, setCreating] = useState(false);
  const [note, setNote] = useState('');
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return <Loading />;
  return (
    <div>
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="w-full sm:w-56">
          <TextField
            label="Eligible up to"
            type="date"
            value={cutoff}
            max={todayIst()}
            onChange={(e) => setCutoff(e.target.value || todayIst())}
          />
        </div>
        {can('finance:edit') && (
          <Btn tone="primary" disabled={!data.totals.partners} onClick={() => setCreating(true)}>
            Create payout run
          </Btn>
        )}
      </div>
      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Stat label="To pay" value={moneyWhole(data.totals.netPaise)} />
        <Stat label="Partners" value={count(data.totals.partners)} />
        <Stat label="Orders" value={count(data.totals.subOrders)} />
      </div>
      <DataTable
        caption="Payouts due"
        rows={data.partners}
        rowKey={(p) => p.vendorId}
        empty={
          <EmptyState
            title="Nothing is due"
            body="Orders become due once their return window and escrow days have passed."
          />
        }
        columns={[
          {
            key: 'p',
            header: 'Partner',
            primary: true,
            cell: (p) => (
              <span>
                {p.vendorName}
                {p.onHold && (
                  <span className="block text-xs text-red-600">On hold: {p.onHold}</span>
                )}
              </span>
            ),
          },
          { key: 'o', header: 'Orders', cell: (p) => count(p.subOrders), align: 'end' },
          ...breakdownColumns<Preview['partners'][number]>(),
          {
            key: 'n',
            header: 'Payout brand',
            align: 'end',
            cell: (p) =>
              p.onHold ? <Badge tone="danger">Held</Badge> : <strong>{money(p.netPaise)}</strong>,
          },
        ]}
      />
      <Dialog open={creating} title="Create payout run" onClose={() => setCreating(false)}>
        <div className="space-y-4">
          <KeyValues
            columns={1}
            items={[
              ['Eligible up to', date(data.cutoff)],
              ['Partners', count(data.totals.partners)],
              ['Orders', count(data.totals.subOrders)],
              ['Payout brand (total to transfer)', money(data.totals.netPaise)],
            ]}
          />
          <p className="text-sm text-slate-600">
            Partners with payouts on hold are left out. A finance controller approves the run before
            money moves.
          </p>
          <TextArea
            label="Note (optional)"
            value={note}
            onChange={setNote}
            maxLength={300}
            rows={2}
          />
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Btn onClick={() => setCreating(false)}>Cancel</Btn>
            <Btn
              tone="primary"
              onClick={async () => {
                const result = await run(
                  () =>
                    apiFetch<RunDetail>('/admin/finance-ops/payout-runs', {
                      method: 'POST',
                      body: { cutoff: data.cutoff, note: note || undefined },
                    }),
                  'Payout run created',
                );
                if (result) {
                  setCreating(false);
                  onCreated();
                }
              }}
            >
              Create run
            </Btn>
          </div>
        </div>
      </Dialog>
    </div>
  );
}

function Runs({ page, onPage }: { page: string; onPage: (page: number) => void }) {
  const { data, error, reload } = useApi<{
    items: RunRow[];
    page: number;
    totalPages: number;
    total: number;
  }>(`/admin/finance-ops/payout-runs${qs({ page, pageSize: 25 })}`);
  const [open, setOpen] = useState<string | null>(null);
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return <Loading />;
  return (
    <>
      <DataTable
        caption="Payout runs"
        rows={data.items}
        rowKey={(r) => r.id}
        empty={<EmptyState title="No payout runs yet" />}
        columns={[
          {
            key: 'n',
            header: 'Run',
            primary: true,
            cell: (r) => (
              <button
                type="button"
                className="font-mono text-sm font-medium text-teal-600 hover:underline"
                onClick={() => setOpen(r.id)}
              >
                {r.runNumber}
              </button>
            ),
          },
          { key: 'c', header: 'Up to', cell: (r) => date(r.cutoffOn) },
          {
            key: 'p',
            header: 'Partners',
            cell: (r) => `${count(r.paidLines)} of ${count(r.partners)} paid`,
            hideOnMobile: true,
          },
          { key: 'net', header: 'Payout brand', cell: (r) => money(r.netPaise), align: 'end' },
          {
            key: 'by',
            header: 'Made by',
            cell: (r) => `${r.createdByName ?? '—'} · ${dateTime(r.createdAt)}`,
            hideOnMobile: true,
          },
          {
            key: 's',
            header: 'Status',
            cell: (r) => (
              <Badge tone={RUN_STATUS[r.status].tone}>{RUN_STATUS[r.status].label}</Badge>
            ),
          },
        ]}
      />
      <Pagination
        page={data.page}
        totalPages={data.totalPages}
        total={data.total}
        onPage={onPage}
      />
      {open && <RunDialog id={open} onClose={() => setOpen(null)} onChanged={reload} />}
    </>
  );
}

function RunDialog({
  id,
  onClose,
  onChanged,
}: {
  id: string;
  onClose: () => void;
  onChanged: () => void;
}) {
  const { can } = useAuth();
  const run = useAction();
  const { data, setData } = useApi<RunDetail>(`/admin/finance-ops/payout-runs/${id}`);
  const [paying, setPaying] = useState<{ lineId: string; name: string; utr: string } | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const editable = can('finance:edit');
  return (
    <Dialog open title={data ? `Payout run ${data.runNumber}` : 'Payout run'} onClose={onClose}>
      {!data ? (
        <Loading />
      ) : (
        <div className="space-y-4">
          <KeyValues
            items={[
              [
                'Status',
                <Badge key="s" tone={RUN_STATUS[data.status].tone}>
                  {RUN_STATUS[data.status].label}
                </Badge>,
              ],
              ['Eligible up to', date(data.cutoffOn)],
              ['Customer paid', money(data.grossPaise)],
              ['Deductions', money(data.deductionsPaise)],
              ['To transfer', money(data.netPaise)],
              ['Made by', `${data.createdByName ?? '—'} · ${dateTime(data.createdAt)}`],
              [
                'Approval',
                data.approval
                  ? `${data.approval.status === 'PENDING' ? 'Waiting in Approvals' : data.approval.status.toLowerCase()}${
                      data.approval.checkerName ? ` by ${data.approval.checkerName}` : ''
                    }`
                  : data.approvedAt
                    ? `Approved ${dateTime(data.approvedAt)}`
                    : '—',
              ],
              ...(data.note ? ([['Note', data.note]] as Array<[string, React.ReactNode]>) : []),
            ]}
          />
          <Card title="Partners" padded={false}>
            <DataTable
              caption="Payout lines"
              rows={data.lines}
              rowKey={(l) => l.id}
              columns={[
                { key: 'v', header: 'Partner', primary: true, cell: (l) => l.vendorName },
                { key: 'o', header: 'Orders', cell: (l) => count(l.subOrders), align: 'end' },
                ...breakdownColumns<RunDetail['lines'][number]>(),
                { key: 'n', header: 'Payout brand', cell: (l) => money(l.netPaise), align: 'end' },
                {
                  key: 'u',
                  header: 'Bank UTR',
                  cell: (l) =>
                    l.utr ? (
                      <span className="font-mono text-xs">{l.utr}</span>
                    ) : l.transferStatus === 'PROCESSING' || l.transferStatus === 'QUEUED' ? (
                      <Badge tone="info">Transfer sent, waiting for UTR</Badge>
                    ) : l.transferStatus === 'FAILED' && !editable ? (
                      <Badge tone="danger">Transfer failed</Badge>
                    ) : data.status === 'APPROVED' && editable ? (
                      <span className="flex flex-col items-start gap-1">
                        {l.transferStatus === 'FAILED' && (
                          <span className="text-xs text-red-600">
                            Transfer failed: {l.transferError ?? 'unknown reason'}
                          </span>
                        )}
                      <Btn
                        size="sm"
                        onClick={() => setPaying({ lineId: l.id, name: l.vendorName, utr: '' })}
                      >
                        Record transfer
                      </Btn>
                      </span>
                    ) : (
                      '—'
                    ),
                },
              ]}
            />
          </Card>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Btn onClick={onClose}>Close</Btn>
            {editable &&
              (data.status === 'PENDING_APPROVAL' || data.status === 'APPROVED') &&
              !data.lines.some((l) => l.utr) && (
                <Btn tone="danger" onClick={() => setCancelling(true)}>
                  Cancel run
                </Btn>
              )}
          </div>
          {data.status === 'PENDING_APPROVAL' && (
            <p className="text-sm text-slate-600">
              A finance controller approves this from Super Admin › Approvals. The person who made
              the run can’t approve it.
            </p>
          )}
          <Dialog
            open={Boolean(paying)}
            title={paying ? `Transfer to ${paying.name}` : ''}
            onClose={() => setPaying(null)}
          >
            {paying && (
              <form
                className="space-y-4"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const result = await run(
                    () =>
                      apiFetch<RunDetail>(
                        `/admin/finance-ops/payout-runs/${id}/lines/${paying.lineId}/paid`,
                        {
                          method: 'POST',
                          body: { utr: paying.utr },
                        },
                      ),
                    'Transfer recorded',
                  );
                  if (result) {
                    setData(result);
                    setPaying(null);
                    onChanged();
                  }
                }}
              >
                <TextField
                  label="Bank UTR"
                  value={paying.utr}
                  maxLength={30}
                  onChange={(e) =>
                    setPaying({
                      ...paying,
                      utr: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''),
                    })
                  }
                  hint="From the bank’s transfer confirmation"
                />
                <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                  <Btn onClick={() => setPaying(null)}>Cancel</Btn>
                  <Btn tone="primary" type="submit" disabled={paying.utr.length < 8}>
                    Save
                  </Btn>
                </div>
              </form>
            )}
          </Dialog>
          <ReasonDialog
            open={cancelling}
            title={`Cancel ${data.runNumber}`}
            description="Its orders become due again and can go in the next run."
            confirmLabel="Cancel run"
            tone="danger"
            onClose={() => setCancelling(false)}
            onConfirm={async (reason) => {
              const result = await run(
                () =>
                  apiFetch<RunDetail>(`/admin/finance-ops/payout-runs/${id}/cancel`, {
                    method: 'POST',
                    body: { reason },
                  }),
                'Run cancelled',
              );
              if (result) {
                setData(result);
                setCancelling(false);
                onChanged();
              }
            }}
          />
        </div>
      )}
    </Dialog>
  );
}
