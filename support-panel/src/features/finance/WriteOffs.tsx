'use client';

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
  Pagination,
  Stat,
  TextArea,
  Toolbar,
} from '@/components/ui';
import { Dialog } from '@/design-system';
import { ApiError, apiFetch, qs } from '@/lib/http';
import { count, dateTime, money, moneyWhole } from '@/lib/format';
import { useApi, useQueryState } from '@/lib/use-api';

type Status = 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED';

interface WriteOff {
  id: string;
  kind: 'COD_BALANCE' | 'BANK_LINE';
  vendorName: string | null;
  amountPaise: number;
  reason: string;
  status: Status;
  requestedByName: string | null;
  checkerName: string | null;
  decisionNote: string | null;
  decidedAt: string | null;
  createdAt: string;
}

const STATUS: Record<Status, { label: string; tone: BadgeTone }> = {
  PENDING_APPROVAL: { label: 'Waiting for approval', tone: 'warning' },
  APPROVED: { label: 'Written off', tone: 'success' },
  REJECTED: { label: 'Rejected', tone: 'danger' },
};

/**
 * Asks to write off a partner's COD balance or a bank line. A finance controller approves it in
 * Super Admin › Approvals before anything changes.
 */
export function WriteOffDialog({
  target,
  onClose,
  onDone,
}: {
  target:
    | { kind: 'COD_BALANCE'; vendorId: string; label: string; amountPaise: number }
    | { kind: 'BANK_LINE'; bankLineId: string; label: string; amountPaise: number }
    | null;
  onClose: () => void;
  onDone: (pending: boolean) => Promise<void>;
}) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Dialog open={Boolean(target)} title="Write off" onClose={onClose}>
      {target && (
        <form
          className="space-y-4"
          noValidate
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError(null);
            try {
              const w = await apiFetch<{ status: Status }>('/admin/finance-ops/write-offs', {
                method: 'POST',
                body: {
                  kind: target.kind,
                  ...(target.kind === 'COD_BALANCE'
                    ? { vendorId: target.vendorId }
                    : { bankLineId: target.bankLineId }),
                  reason,
                },
              });
              setReason('');
              await onDone(w.status === 'PENDING_APPROVAL');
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
          <p className="text-sm text-slate-700">
            {target.label}: <strong>{money(target.amountPaise)}</strong>
          </p>
          <TextArea
            label="Why can’t this be recovered?"
            value={reason}
            onChange={setReason}
            rows={3}
            maxLength={300}
          />
          <p className="text-xs text-slate-500">
            A finance controller has to approve it (Super Admin › Approvals). Until then nothing changes.
          </p>
          {error && (
            <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
              {error}
            </p>
          )}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Btn onClick={onClose}>Cancel</Btn>
            <Btn tone="danger" type="submit" loading={busy} disabled={reason.trim().length < 5}>
              Ask to write off
            </Btn>
          </div>
        </form>
      )}
    </Dialog>
  );
}

/** Write-offs list (Journals and chargebacks › Write-offs). */
export function WriteOffs() {
  const [f, setF] = useQueryState({ tab: 'write-offs', status: '', page: '1' });
  const { data, error, loading, reload } = useApi<{
    items: WriteOff[];
    page: number;
    total: number;
    totalPages: number;
    summary: { approved: number; approvedPaise: number };
  }>(`/admin/finance-ops/write-offs${qs({ status: f.status, page: f.page })}`);
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return <Loading />;
  return (
    <div className={loading ? 'space-y-4 opacity-60' : 'space-y-4'}>
      <p className="text-sm text-slate-600">
        Ask for a write-off from COD remittance (a partner balance) or Payment reconciliation (a bank
        line). Approved write-offs post to the journal as bad debts or bank losses.
      </p>
      <div className="grid grid-cols-2 gap-3">
        <Stat label="Written off" value={count(data.summary.approved)} />
        <Stat label="Amount written off" value={moneyWhole(data.summary.approvedPaise)} />
      </div>
      <Toolbar>
        <FilterSelect
          label="Status"
          value={f.status as Status | ''}
          onChange={(status) => setF({ status, page: '1' })}
          options={(Object.keys(STATUS) as Status[]).map((value) => ({
            value,
            label: STATUS[value].label,
          }))}
        />
      </Toolbar>
      <DataTable
        caption="Write-offs"
        rows={data.items}
        rowKey={(w) => w.id}
        empty={<EmptyState title="No write-offs" />}
        columns={[
          { key: 'd', header: 'Asked', cell: (w) => dateTime(w.createdAt) },
          {
            key: 'w',
            header: 'What',
            primary: true,
            cell: (w) => (
              <span>
                {w.kind === 'COD_BALANCE' ? `COD owed by ${w.vendorName ?? 'partner'}` : 'Bank statement line'}
                <span className="block text-xs text-slate-500">{w.reason}</span>
              </span>
            ),
          },
          { key: 'a', header: 'Amount', cell: (w) => money(w.amountPaise), align: 'end' },
          {
            key: 'b',
            header: 'Asked by / decided by',
            cell: (w) => (
              <span className="text-xs">
                {w.requestedByName ?? '—'}
                <span className="block text-slate-500">
                  {w.checkerName ?? (w.status === 'PENDING_APPROVAL' ? 'Waiting' : '—')}
                  {w.decisionNote ? ` · ${w.decisionNote}` : ''}
                </span>
              </span>
            ),
            hideOnMobile: true,
          },
          {
            key: 's',
            header: 'Status',
            cell: (w) => <Badge tone={STATUS[w.status].tone}>{STATUS[w.status].label}</Badge>,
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
  );
}
