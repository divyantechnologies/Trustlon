'use client';

import {
  Badge,
  type BadgeTone,
  Btn,
  Card,
  DataTable,
  EmptyState,
  ErrorState,
  Loading,
  PageHeader,
  Toggle,
  useAction,
} from '@/components/ui';
import { ListSelect } from '@/design-system';
import { useAuth } from '@/features/auth/auth-provider';
import { apiFetch } from '@/lib/http';
import { dateTime } from '@/lib/format';
import { useApi } from '@/lib/use-api';

type Job = 'settlements' | 'bank' | 'payout-run' | 'payouts-send';

interface Run {
  id: string;
  job: string;
  trigger: string;
  status: 'RUNNING' | 'OK' | 'FAILED' | 'SKIPPED';
  summary: string | null;
  startedAt: string;
  finishedAt: string | null;
}

interface Settings {
  settlementSync: boolean;
  bankSync: boolean;
  codIdMatch: boolean;
  autoPayoutRun: boolean;
  payoutWeekday: number;
  autoSendPayouts: boolean;
}

interface Status {
  mode: 'live' | 'test';
  scheduler: 'on' | 'off';
  provider: { razorpayKeys: boolean; webhookSecret: boolean; payoutAccount: boolean };
  settings: Settings;
  last: Record<Job, Run | null>;
  recent: Run[];
  schedule: { syncEveryHours: number; payoutRunHourIst: number };
}

const JOBS: Array<{ job: Job; name: string; what: string; setting?: keyof Settings }> = [
  {
    job: 'settlements',
    name: 'Gateway settlements',
    what: 'Pulls Razorpay’s settlement report and fills Payment reconciliation.',
    setting: 'settlementSync',
  },
  {
    job: 'bank',
    name: 'Bank statement',
    what: 'Pulls the RazorpayX account statement and matches each line by UTR.',
    setting: 'bankSync',
  },
  {
    job: 'payout-run',
    name: 'Payout run',
    what: 'Prepares the partner payout run on the payout day. A finance controller still approves it.',
    setting: 'autoPayoutRun',
  },
  {
    job: 'payouts-send',
    name: 'Send transfers',
    what: 'Sends each approved partner payout through RazorpayX; the bank UTR comes back by webhook.',
    setting: 'autoSendPayouts',
  },
];

const STATUS: Record<Run['status'], { label: string; tone: BadgeTone }> = {
  RUNNING: { label: 'Running', tone: 'info' },
  OK: { label: 'Done', tone: 'success' },
  FAILED: { label: 'Failed', tone: 'danger' },
  SKIPPED: { label: 'Nothing to do', tone: 'neutral' },
};

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

const JOB_NAME: Record<string, string> = {
  settlements: 'Gateway settlements',
  bank: 'Bank statement',
  'payout-run': 'Payout run',
  'payouts-send': 'Send transfers',
  webhook: 'Razorpay webhook',
};

/** Finance automation (Support and Finance Ops › Automation): what runs by itself, and when it last ran. */
export function AutomationPage() {
  const { can } = useAuth();
  const run = useAction();
  const { data, error, reload, setData } = useApi<Status>('/admin/finance-ops/automation');
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return <Loading />;
  const canApprove = can('finance:approve');
  const save = (patch: Partial<Settings>) =>
    run(async () => {
      setData(
        await apiFetch<Status>('/admin/finance-ops/automation', { method: 'PATCH', body: patch }),
      );
    }, 'Saved');
  const ready = data.mode === 'test' || (data.provider.razorpayKeys && data.provider.webhookSecret);
  return (
    <div>
      <PageHeader
        title="Automation"
        description="Settlements, the bank statement, COD payments, payout runs, transfers and chargebacks come in by themselves. Finance only approves and looks into what doesn’t match."
      />
      <div
        className={
          data.mode === 'live'
            ? ready
              ? 'mb-4 rounded-lg bg-teal-50 px-4 py-3 text-sm text-navy'
              : 'mb-4 rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-800'
            : 'mb-4 rounded-lg bg-slate-100 px-4 py-3 text-sm text-slate-700'
        }
      >
        {data.mode === 'test' ? (
          <>
            <strong>Test mode.</strong> Jobs run on simulated Razorpay and bank data, so you can see the
            whole flow without real money. Set <code>PAYMENT_MODE=razorpay</code> in the API settings to go
            live.
          </>
        ) : (
          <>
            <strong>Live mode.</strong> Razorpay keys {data.provider.razorpayKeys ? 'added' : 'missing'} ·
            webhook secret {data.provider.webhookSecret ? 'added' : 'missing'} · RazorpayX account{' '}
            {data.provider.payoutAccount ? 'added' : 'missing'}.
          </>
        )}
        {data.scheduler === 'off' && (
          <span className="mt-1 block">
            The scheduler is off (<code>FINANCE_AUTOMATION=off</code>); jobs run only with “Run now”.
          </span>
        )}
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        {JOBS.map((j) => {
          const last = data.last[j.job];
          return (
            <Card
              key={j.job}
              title={j.name}
              actions={
                can('finance:edit') && (
                  <Btn
                    size="sm"
                    onClick={() =>
                      run(async () => {
                        await apiFetch(`/admin/finance-ops/automation/${j.job}/run`, {
                          method: 'POST',
                        });
                        await reload();
                      }, 'Done')
                    }
                  >
                    Run now
                  </Btn>
                )
              }
            >
              <p className="text-sm text-slate-600">{j.what}</p>
              {j.setting && (
                <div className="mt-3">
                  <Toggle
                    label={
                      j.job === 'payout-run'
                        ? 'Prepare a run every week'
                        : j.job === 'payouts-send'
                          ? 'Send transfers when a run is approved'
                          : `Every ${data.schedule.syncEveryHours} hours`
                    }
                    checked={Boolean(data.settings[j.setting])}
                    disabled={!canApprove}
                    onChange={(value) => save({ [j.setting!]: value })}
                  />
                </div>
              )}
              {j.job === 'payout-run' && data.settings.autoPayoutRun && (
                <div className="mt-3 max-w-xs">
                  <ListSelect
                    label={`Payout day (after ${data.schedule.payoutRunHourIst}:00 IST)`}
                    value={String(data.settings.payoutWeekday)}
                    onChange={(v) => canApprove && save({ payoutWeekday: Number(v) })}
                    options={WEEKDAYS.map((d, i) => ({ value: String(i + 1), label: d }))}
                  />
                </div>
              )}
              {j.job === 'bank' && (
                <div className="mt-3">
                  <Toggle
                    label="Record COD payments that carry a partner’s Trustlon ID"
                    checked={data.settings.codIdMatch}
                    disabled={!canApprove}
                    onChange={(value) => save({ codIdMatch: value })}
                  />
                </div>
              )}
              <p className="mt-3 text-xs text-slate-500">
                {last ? (
                  <>
                    Last run {dateTime(last.startedAt)} ·{' '}
                    <Badge tone={STATUS[last.status].tone}>{STATUS[last.status].label}</Badge>
                    <span className="mt-1 block">{last.summary}</span>
                  </>
                ) : (
                  'Not run yet.'
                )}
              </p>
            </Card>
          );
        })}
      </div>
      <Card title="Chargebacks" className="mt-4">
        <p className="text-sm text-slate-600">
          Razorpay dispute webhooks open, update and close chargebacks in Journals and chargebacks by
          themselves. Point the Razorpay webhook to <code>/api/v1/webhooks/razorpay</code> with the
          dispute, settlement and payout events switched on.
        </p>
      </Card>
      <Card title="Recent runs" className="mt-4" padded={false}>
        <DataTable
          caption="Recent automation runs"
          rows={data.recent}
          rowKey={(r) => r.id}
          empty={<EmptyState title="Nothing has run yet" />}
          columns={[
            { key: 'w', header: 'When', cell: (r) => dateTime(r.startedAt) },
            { key: 'j', header: 'Job', primary: true, cell: (r) => JOB_NAME[r.job] ?? r.job },
            {
              key: 't',
              header: 'Started by',
              cell: (r) =>
                ({ SCHEDULE: 'Schedule', MANUAL: 'Run now', WEBHOOK: 'Razorpay', APPROVAL: 'Approval' })[
                  r.trigger
                ] ?? r.trigger,
              hideOnMobile: true,
            },
            {
              key: 's',
              header: 'Result',
              cell: (r) => <Badge tone={STATUS[r.status].tone}>{STATUS[r.status].label}</Badge>,
            },
            {
              key: 'm',
              header: 'Summary',
              cell: (r) => <span className="block max-w-md text-xs">{r.summary}</span>,
              hideOnMobile: true,
            },
          ]}
        />
      </Card>
    </div>
  );
}
