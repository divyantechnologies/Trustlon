'use client';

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
  PageHeader,
  Pagination,
  SearchInput,
  Stat,
  Tabs,
  Toolbar,
  useAction,
} from '@/components/ui';
import { TextField } from '@/design-system';
import { useAuth } from '@/features/auth/auth-provider';
import { apiDownload, qs } from '@/lib/http';
import { count, date, money, moneyWhole, todayIst } from '@/lib/format';
import { useApi, useQueryState } from '@/lib/use-api';

type Settlement = 'AWAITING_DELIVERY' | 'IN_ESCROW' | 'ELIGIBLE' | 'REFUNDED';

interface Dealer {
  id: string;
  name: string;
  code: string;
  officialBrand: boolean;
}

interface LedgerRow {
  subOrderId: string;
  subOrderNumber: string;
  orderId: string;
  orderNumber: string;
  placedAt: string;
  dealer: Dealer;
  paymentMethod: string;
  customerPaidPaise: number;
  commissionPaise: number;
  gatewayFeePaise: number;
  gstOnFeesPaise: number;
  tcsPaise: number;
  tdsPaise: number;
  netPayoutPaise: number;
  status: Settlement;
  releaseOn: string | null;
  utr: string | null;
}

interface Totals {
  subOrders: number;
  customerPaidPaise: number;
  commissionPaise: number;
  gatewayFeePaise: number;
  gstOnFeesPaise: number;
  tcsPaise: number;
  tdsPaise: number;
  netPayoutPaise: number;
}

const SETTLEMENT: Record<Settlement, { label: string; tone: BadgeTone }> = {
  AWAITING_DELIVERY: { label: 'Awaiting delivery', tone: 'neutral' },
  IN_ESCROW: { label: 'In escrow', tone: 'info' },
  ELIGIBLE: { label: 'Eligible for payout', tone: 'success' },
  REFUNDED: { label: 'Refunded', tone: 'warning' },
};

const ESTIMATE_NOTE =
  'Worked out from orders with today’s commission, gateway fee, TCS and TDS rates in Settings. Bank UTRs appear once payouts are sent through split payments.';

/** From / to date fields shared by the finance pages. */
function DateRange({
  from,
  to,
  onChange,
}: {
  from: string;
  to: string;
  onChange: (v: { from?: string; to?: string }) => void;
}) {
  return (
    <div className="grid grid-cols-2 gap-2">
      <TextField
        label="From"
        type="date"
        value={from}
        max={to || todayIst()}
        onChange={(e) => onChange({ from: e.target.value })}
        className="h-10"
      />
      <TextField
        label="To"
        type="date"
        value={to}
        max={todayIst()}
        onChange={(e) => onChange({ to: e.target.value })}
        className="h-10"
      />
    </div>
  );
}

function ExportButton({ path, file }: { path: string; file: string }) {
  const { can } = useAuth();
  const run = useAction();
  if (!can('finance:export')) return null;
  return (
    <Btn size="sm" onClick={() => void run(() => apiDownload(path, file))}>
      Export CSV
    </Btn>
  );
}

/** Split-Payment Ledger (SRS 3.8.1). */
function Ledger({
  f,
  setF,
}: {
  f: Record<string, string>;
  setF: (v: Record<string, string>) => void;
}) {
  const query = qs({
    from: f.from,
    to: f.to,
    q: f.q,
    status: f.status,
    payment: f.payment,
    page: f.page,
    pageSize: 25,
  });
  const { data, error, loading, reload } = useApi<{
    items: LedgerRow[];
    page: number;
    totalPages: number;
    total: number;
    range: { from: string; to: string };
    totals: Totals;
  }>(`/admin/finance/ledger${query}`);
  return (
    <>
      <Toolbar>
        <SearchInput
          value={f.q}
          onChange={(q) => setF({ q, page: '1' })}
          placeholder="Order or sub-order no., or partner"
        />
        <div className="grid grid-cols-2 gap-2 sm:flex">
          <FilterSelect<Settlement>
            label="Settlement"
            value={f.status as Settlement | ''}
            onChange={(status) => setF({ status, page: '1' })}
            options={(Object.keys(SETTLEMENT) as Settlement[]).map((s) => ({
              value: s,
              label: SETTLEMENT[s].label,
            }))}
          />
          <FilterSelect
            label="Payment"
            value={f.payment}
            onChange={(payment) => setF({ payment, page: '1' })}
            options={[
              { value: 'ONLINE', label: 'Online' },
              { value: 'COD', label: 'Cash on delivery' },
            ]}
          />
        </div>
        <DateRange from={f.from} to={f.to} onChange={(v) => setF({ ...v, page: '1' })} />
      </Toolbar>
      {error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !data ? (
        <Loading />
      ) : (
        <div className={loading ? 'space-y-4 opacity-60' : 'space-y-4'}>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat
              label="Customer paid"
              value={moneyWhole(data.totals.customerPaidPaise)}
              hint={`${count(data.totals.subOrders)} sub-orders`}
            />
            <Stat
              label="Brand commission"
              value={moneyWhole(data.totals.commissionPaise)}
              hint={`GST on fees ${moneyWhole(data.totals.gstOnFeesPaise)}`}
            />
            <Stat
              label="Gateway fees"
              value={moneyWhole(data.totals.gatewayFeePaise)}
              hint={`TCS ${moneyWhole(data.totals.tcsPaise)} · TDS ${moneyWhole(data.totals.tdsPaise)}`}
            />
            <Stat label="Net partner payout" value={moneyWhole(data.totals.netPayoutPaise)} />
          </div>
          <DataTable
            caption="Split-payment ledger"
            rows={data.items}
            rowKey={(r) => r.subOrderId}
            rowHref={(r) => `/orders/${r.orderId}`}
            empty={<EmptyState title="No sales in this period." />}
            columns={[
              {
                key: 'order',
                header: 'Sub-order',
                primary: true,
                cell: (r) => (
                  <span>
                    <span className="font-mono text-xs">{r.subOrderNumber}</span>
                    <span className="block text-xs text-slate-500">{date(r.placedAt)}</span>
                  </span>
                ),
              },
              {
                key: 'dealer',
                header: 'Partner',
                cell: (r) => (
                  <span className="inline-flex flex-wrap items-center gap-1.5">
                    {r.dealer.name}
                    {r.dealer.officialBrand && <Badge tone="navy">Brand</Badge>}
                  </span>
                ),
              },
              {
                key: 'paid',
                header: 'Customer paid',
                align: 'end',
                cell: (r) => (
                  <span className="tabular-nums">
                    {money(r.customerPaidPaise)}
                    <span className="block text-xs text-slate-500">
                      {r.paymentMethod === 'COD' ? 'COD' : 'Online'}
                    </span>
                  </span>
                ),
              },
              {
                key: 'commission',
                header: 'Commission',
                align: 'end',
                cell: (r) => <span className="tabular-nums">{money(r.commissionPaise)}</span>,
              },
              {
                key: 'gateway',
                header: 'Gateway fee',
                align: 'end',
                cell: (r) => <span className="tabular-nums">{money(r.gatewayFeePaise)}</span>,
                hideOnMobile: true,
              },
              {
                key: 'taxes',
                header: 'GST · TCS · TDS',
                align: 'end',
                cell: (r) => (
                  <span className="tabular-nums text-xs">
                    {money(r.gstOnFeesPaise)} · {money(r.tcsPaise)} · {money(r.tdsPaise)}
                  </span>
                ),
                hideOnMobile: true,
              },
              {
                key: 'net',
                header: 'Net payout',
                align: 'end',
                cell: (r) => (
                  <span className="font-semibold tabular-nums">{money(r.netPayoutPaise)}</span>
                ),
              },
              {
                key: 'status',
                header: 'Settlement',
                cell: (r) => (
                  <span>
                    <Badge tone={SETTLEMENT[r.status].tone}>{SETTLEMENT[r.status].label}</Badge>
                    {r.status === 'IN_ESCROW' && r.releaseOn && (
                      <span className="block text-xs text-slate-500">
                        Release {date(r.releaseOn)}
                      </span>
                    )}
                  </span>
                ),
              },
              {
                key: 'utr',
                header: 'Bank UTR',
                cell: (r) => r.utr ?? <span className="text-slate-400">—</span>,
                hideOnMobile: true,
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
    </>
  );
}

/** Dealer payouts (SRS 3.8.2): online-paid money per dealer, by settlement stage. */
function Payouts({
  f,
  setF,
}: {
  f: Record<string, string>;
  setF: (v: Record<string, string>) => void;
}) {
  const { data, error, loading, reload } = useApi<{
    items: Array<{
      dealer: Dealer;
      subOrders: number;
      awaitingDeliveryPaise: number;
      inEscrowPaise: number;
      eligiblePaise: number;
      nextReleaseOn: string | null;
    }>;
    totals: { awaitingDeliveryPaise: number; inEscrowPaise: number; eligiblePaise: number };
  }>(`/admin/finance/payouts${qs({ from: f.from, to: f.to })}`);
  return (
    <>
      <Toolbar>
        <DateRange from={f.from} to={f.to} onChange={(v) => setF(v)} />
      </Toolbar>
      {error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !data ? (
        <Loading />
      ) : (
        <div className={loading ? 'space-y-4 opacity-60' : 'space-y-4'}>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Stat label="Eligible for payout" value={moneyWhole(data.totals.eligiblePaise)} />
            <Stat label="In escrow" value={moneyWhole(data.totals.inEscrowPaise)} />
            <Stat label="Awaiting delivery" value={moneyWhole(data.totals.awaitingDeliveryPaise)} />
          </div>
          <DataTable
            caption="Partner payouts"
            rows={data.items}
            rowKey={(r) => r.dealer.id}
            rowHref={(r) => `/vendors/${r.dealer.id}`}
            empty={<EmptyState title="No online-paid partner orders in this period." />}
            columns={[
              { key: 'dealer', header: 'Partner', primary: true, cell: (r) => r.dealer.name },
              {
                key: 'orders',
                header: 'Sub-orders',
                align: 'end',
                cell: (r) => count(r.subOrders),
              },
              {
                key: 'eligible',
                header: 'Eligible',
                align: 'end',
                cell: (r) => (
                  <span className="font-semibold tabular-nums">{money(r.eligiblePaise)}</span>
                ),
              },
              {
                key: 'escrow',
                header: 'In escrow',
                align: 'end',
                cell: (r) => (
                  <span className="tabular-nums">
                    {money(r.inEscrowPaise)}
                    {r.nextReleaseOn && (
                      <span className="block text-xs text-slate-500">
                        Next {date(r.nextReleaseOn)}
                      </span>
                    )}
                  </span>
                ),
              },
              {
                key: 'awaiting',
                header: 'Awaiting delivery',
                align: 'end',
                cell: (r) => <span className="tabular-nums">{money(r.awaitingDeliveryPaise)}</span>,
                hideOnMobile: true,
              },
            ]}
          />
        </div>
      )}
    </>
  );
}

/** Split-Payment Ledger & Payouts (SRS 3.8.1, 3.8.2). */
export function LedgerPage() {
  const [f, setF] = useQueryState({
    tab: 'ledger',
    q: '',
    status: '',
    payment: '',
    from: '',
    to: '',
    page: '1',
  });
  const tab = f.tab === 'payouts' ? 'payouts' : 'ledger';
  return (
    <div>
      <PageHeader
        title="Split-Payment Ledger & Payouts"
        description={ESTIMATE_NOTE}
        actions={
          tab === 'ledger' && (
            <ExportButton
              path={`/admin/finance/ledger${qs({ from: f.from, to: f.to, q: f.q, status: f.status, payment: f.payment, format: 'csv' })}`}
              file="split-payment-ledger.csv"
            />
          )
        }
      />
      <Tabs
        label="Finance views"
        value={tab}
        onChange={(t) => setF({ tab: t, page: '1' })}
        tabs={[
          { key: 'ledger', label: 'Ledger' },
          { key: 'payouts', label: 'Payouts by partner' },
        ]}
      />
      {tab === 'ledger' ? <Ledger f={f} setF={setF} /> : <Payouts f={f} setF={setF} />}
    </div>
  );
}

/** COD Reconciliation (SRS 3.8.2): cash dealers collected vs what they owe the brand. */
export function CodPage({ embedded = false }: { embedded?: boolean } = {}) {
  const [f, setF] = useQueryState({ from: '', to: '' });
  const { data, error, loading, reload } = useApi<{
    items: Array<{
      dealer: Dealer;
      delivered: number;
      pending: number;
      cashCollectedPaise: number;
      owedPaise: number;
    }>;
    totals: { delivered: number; pending: number; cashCollectedPaise: number; owedPaise: number };
  }>(`/admin/finance/cod${qs(f)}`);
  return (
    <div>
      {!embedded && (
        <PageHeader
          title="COD Reconciliation"
          description="Cash on delivery collected by partners, and the commission and fees they owe the brand for those orders."
          actions={
            <ExportButton
              path={`/admin/finance/cod${qs({ ...f, format: 'csv' })}`}
              file="cod-reconciliation.csv"
            />
          }
        />
      )}
      <Toolbar>
        <DateRange from={f.from} to={f.to} onChange={(v) => setF(v)} />
        {embedded && (
          <ExportButton
            path={`/admin/finance/cod${qs({ ...f, format: 'csv' })}`}
            file="cod-reconciliation.csv"
          />
        )}
      </Toolbar>
      {error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !data ? (
        <Loading />
      ) : (
        <div className={loading ? 'space-y-4 opacity-60' : 'space-y-4'}>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Delivered COD orders" value={count(data.totals.delivered)} />
            <Stat label="Awaiting delivery" value={count(data.totals.pending)} />
            <Stat
              label="Cash collected by partners"
              value={moneyWhole(data.totals.cashCollectedPaise)}
            />
            <Stat
              label="Owed to the brand"
              value={moneyWhole(data.totals.owedPaise)}
              tone={data.totals.owedPaise ? 'alert' : 'default'}
            />
          </div>
          <DataTable
            caption="COD by partner"
            rows={data.items}
            rowKey={(r) => r.dealer.id}
            rowHref={(r) => `/vendors/${r.dealer.id}`}
            empty={<EmptyState title="No partner COD orders in this period." />}
            columns={[
              { key: 'dealer', header: 'Partner', primary: true, cell: (r) => r.dealer.name },
              {
                key: 'delivered',
                header: 'Delivered',
                align: 'end',
                cell: (r) => count(r.delivered),
              },
              { key: 'pending', header: 'Awaiting', align: 'end', cell: (r) => count(r.pending) },
              {
                key: 'cash',
                header: 'Cash collected',
                align: 'end',
                cell: (r) => <span className="tabular-nums">{money(r.cashCollectedPaise)}</span>,
              },
              {
                key: 'owed',
                header: 'Owed to brand',
                align: 'end',
                cell: (r) => (
                  <span className="font-semibold tabular-nums">{money(r.owedPaise)}</span>
                ),
              },
            ]}
          />
        </div>
      )}
    </div>
  );
}

interface TaxGroup {
  name: string;
  taxablePaise: number;
  igstPaise: number;
  cgstPaise: number;
  sgstPaise: number;
}

function TaxTable({ title, rows, first }: { title: string; rows: TaxGroup[]; first: string }) {
  return (
    <Card title={title} padded={false}>
      <DataTable
        caption={title}
        rows={rows}
        rowKey={(r) => r.name}
        empty={<EmptyState title="No sales in this month." />}
        columns={[
          { key: 'name', header: first, primary: true, cell: (r) => r.name },
          {
            key: 'taxable',
            header: 'Taxable value',
            align: 'end',
            cell: (r) => money(r.taxablePaise),
          },
          { key: 'igst', header: 'IGST', align: 'end', cell: (r) => money(r.igstPaise) },
          { key: 'cgst', header: 'CGST', align: 'end', cell: (r) => money(r.cgstPaise) },
          { key: 'sgst', header: 'SGST', align: 'end', cell: (r) => money(r.sgstPaise) },
        ]}
      />
    </Card>
  );
}

/** Tax & GST Reports (SRS 3.8.2): GST on sales for a month, with a GSTR-1 style CSV. */
export function GstPage() {
  const [f, setF] = useQueryState({ month: todayIst().slice(0, 7) });
  const { data, error, loading, reload } = useApi<{
    month: string;
    byRate: TaxGroup[];
    byState: TaxGroup[];
    totals: {
      invoices: number;
      taxablePaise: number;
      igstPaise: number;
      cgstPaise: number;
      sgstPaise: number;
      tcsPaise: number;
    };
  }>(`/admin/finance/gst${qs(f)}`);
  return (
    <div>
      <PageHeader
        title="Tax & GST Reports"
        description="GST on sales by rate and by state. Same-state sales split into CGST and SGST; other states are IGST. The CSV lists every invoice for GSTR-1."
        actions={
          <ExportButton
            path={`/admin/finance/gst${qs({ ...f, format: 'csv' })}`}
            file={`gst-sales-${f.month}.csv`}
          />
        }
      />
      <Toolbar>
        <TextField
          label="Month"
          type="month"
          value={f.month}
          max={todayIst().slice(0, 7)}
          onChange={(e) => e.target.value && setF({ month: e.target.value })}
          className="h-10"
        />
      </Toolbar>
      {error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !data ? (
        <Loading />
      ) : (
        <div className={loading ? 'space-y-5 opacity-60' : 'space-y-5'}>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            <Stat
              label="Taxable value"
              value={moneyWhole(data.totals.taxablePaise)}
              hint={`${count(data.totals.invoices)} invoices`}
            />
            <Stat label="IGST" value={moneyWhole(data.totals.igstPaise)} />
            <Stat label="CGST" value={moneyWhole(data.totals.cgstPaise)} />
            <Stat label="SGST" value={moneyWhole(data.totals.sgstPaise)} />
            <Stat
              label="TCS on partner sales"
              value={moneyWhole(data.totals.tcsPaise)}
              hint="GSTR-8"
            />
          </div>
          <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
            <TaxTable title="By GST rate" rows={data.byRate} first="Rate" />
            <TaxTable title="By place of supply" rows={data.byState} first="State" />
          </div>
          <p className="text-xs text-slate-500">
            Prices include GST. Sales are counted in the month of the invoice (or the order, when no
            invoice has been issued yet). Cancelled and returned items are left out.{' '}
            <span>Tax settings</span>
          </p>
        </div>
      )}
    </div>
  );
}
