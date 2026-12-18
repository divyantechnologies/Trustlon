'use client';

import { useRef, useState } from 'react';
import { Badge, Btn, Card, DataTable, PageHeader, useAction } from '@/components/ui';
import { useAuth } from '@/features/auth/auth-provider';
import { apiDownload, apiUpload } from '@/lib/http';
import { count, money } from '@/lib/format';

interface Values {
  mrpPaise: number;
  pricePaise: number;
  stock: number;
  status: string;
}

interface Result {
  rows: number;
  changes: number;
  unchanged: number;
  errors: Array<{ row: number; code: string; message: string }>;
  errorCount: number;
  preview: Array<{ code: string; before: Values; after: Values }>;
  applied: boolean;
}

function Change({
  before,
  after,
  format,
}: {
  before: number | string;
  after: number | string;
  format?: (v: number) => string;
}) {
  const show = (v: number | string) => (typeof v === 'number' && format ? format(v) : String(v));
  if (before === after) return <span className="text-slate-500">{show(after)}</span>;
  return (
    <span className="tabular-nums">
      <span className="text-slate-400 line-through">{show(before)}</span>{' '}
      <span className="font-semibold text-navy">{show(after)}</span>
    </span>
  );
}

/**
 * Catalog Bulk Import / Export (SRS Module 3, 3.2.3): download every product, change MRP,
 * price, stock or status in Excel, and upload the file. It's checked row by row first.
 */
export function BulkPage() {
  const { can } = useAuth();
  const run = useAction();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState<'check' | 'apply' | null>(null);

  const send = async (apply: boolean) => {
    if (!file) return;
    setBusy(apply ? 'apply' : 'check');
    const form = new FormData();
    form.append('file', file);
    const res = await run(
      () => apiUpload<Result>(`/admin/products/bulk${apply ? '?apply=true' : ''}`, form),
      apply ? 'Products updated' : undefined,
    );
    if (res) setResult(res);
    setBusy(null);
  };

  return (
    <div>
      <PageHeader
        title="Bulk Import / Export"
        description="Update MRP, price, stock and status for many products at once with a CSV file."
      />
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Card title="1. Download the current file">
          <p className="text-sm text-slate-600">
            Every product with its code, name, MRP, price, stock and status. Open it in Excel or
            Google Sheets and change only the columns you need.
          </p>
          <ul className="mt-3 list-disc space-y-1 ps-5 text-sm text-slate-600">
            <li>
              Keep the <code>code</code> column as it is; it identifies the product.
            </li>
            <li>Price can’t be more than MRP. Amounts are in rupees, like 1499.00.</li>
            <li>Status can switch between LIVE and INACTIVE only.</li>
          </ul>
          <div className="mt-4">
            <Btn
              disabled={!can('products:export')}
              onClick={() =>
                void run(() => apiDownload('/admin/products/bulk.csv', 'products-price-stock.csv'))
              }
            >
              Download CSV
            </Btn>
          </div>
        </Card>
        <Card title="2. Upload your changes">
          <p className="text-sm text-slate-600">
            The file is checked first. Nothing is saved until every row is correct and you confirm.
          </p>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <input
              ref={input}
              type="file"
              accept=".csv,text/csv"
              className="sr-only"
              onChange={(e) => {
                setFile(e.target.files?.[0] ?? null);
                setResult(null);
              }}
            />
            <Btn onClick={() => input.current?.click()} disabled={!can('products:edit')}>
              Choose file
            </Btn>
            <span className="min-w-0 truncate text-sm text-slate-600">
              {file ? file.name : 'No file chosen'}
            </span>
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <Btn
              tone="primary"
              disabled={!file || !can('products:edit')}
              loading={busy === 'check'}
              onClick={() => void send(false)}
            >
              Check file
            </Btn>
            {result && !result.applied && result.errorCount === 0 && result.changes > 0 && (
              <Btn tone="primary" loading={busy === 'apply'} onClick={() => void send(true)}>
                Save {count(result.changes)} change{result.changes === 1 ? '' : 's'}
              </Btn>
            )}
          </div>
        </Card>
      </div>

      {result && (
        <div className="mt-5 space-y-5">
          <div className="flex flex-wrap gap-2 text-sm">
            <Badge>{count(result.rows)} rows</Badge>
            <Badge tone="info">{count(result.changes)} to change</Badge>
            <Badge>{count(result.unchanged)} unchanged</Badge>
            {result.errorCount > 0 && (
              <Badge tone="danger">{count(result.errorCount)} with errors</Badge>
            )}
            {result.applied && <Badge tone="success">Saved</Badge>}
          </div>
          {result.errorCount > 0 && (
            <Card title="Fix these rows and upload again" padded={false}>
              <DataTable
                caption="Rows with errors"
                rows={result.errors}
                rowKey={(e) => `${e.row}-${e.code}`}
                columns={[
                  { key: 'row', header: 'Row', primary: true, cell: (e) => `Row ${e.row}` },
                  {
                    key: 'code',
                    header: 'Code',
                    cell: (e) => <span className="font-mono text-xs">{e.code || '—'}</span>,
                  },
                  { key: 'message', header: 'Problem', cell: (e) => e.message },
                ]}
              />
            </Card>
          )}
          {result.errorCount === 0 && result.changes === 0 && (
            <p className="rounded-lg border border-slate-200 bg-white px-4 py-3 text-sm text-slate-600">
              No changes found. The file matches the current catalog.
            </p>
          )}
          {result.preview.length > 0 && (
            <Card
              title={result.applied ? 'Saved changes' : 'Changes to save'}
              description={
                result.changes > result.preview.length
                  ? `First ${result.preview.length} of ${count(result.changes)}`
                  : undefined
              }
              padded={false}
            >
              <DataTable
                caption="Changes"
                rows={result.preview}
                rowKey={(c) => c.code}
                columns={[
                  {
                    key: 'code',
                    header: 'Code',
                    primary: true,
                    cell: (c) => <span className="font-mono text-xs">{c.code}</span>,
                  },
                  {
                    key: 'mrp',
                    header: 'MRP',
                    cell: (c) => (
                      <Change before={c.before.mrpPaise} after={c.after.mrpPaise} format={money} />
                    ),
                  },
                  {
                    key: 'price',
                    header: 'Price',
                    cell: (c) => (
                      <Change
                        before={c.before.pricePaise}
                        after={c.after.pricePaise}
                        format={money}
                      />
                    ),
                  },
                  {
                    key: 'stock',
                    header: 'Stock',
                    cell: (c) => (
                      <Change before={c.before.stock} after={c.after.stock} format={count} />
                    ),
                  },
                  {
                    key: 'status',
                    header: 'Status',
                    cell: (c) => <Change before={c.before.status} after={c.after.status} />,
                  },
                ]}
              />
            </Card>
          )}
        </div>
      )}
    </div>
  );
}
