'use client';

import Link from 'next/link';
import { ArrowLeft, Printer } from 'lucide-react';
import { rupees, weight, when } from '@/lib/seller-api';
import type { SelfShipDetail } from '@/lib/self-ship';
import { SelfShipShell, useLoad } from './SelfShipShell';
import { btn } from './ui';

const PRINT_CSS = `@media print {
  body * { visibility: hidden !important; }
  .print-area, .print-area * { visibility: visible !important; }
  .print-area { position: absolute; inset: 0 auto auto 0; width: 100%; }
  .no-print { display: none !important; }
  .print-page { break-after: page; box-shadow: none !important; }
}`;

function Label({ id }: { id: string }) {
  const { data: d, error } = useLoad<SelfShipDetail>(`/seller/self-ship/orders/${id}`);
  if (error) return <p className="rounded-xl bg-error-soft px-4 py-3 text-sm text-error">{error}</p>;
  if (!d) return <p className="py-10 text-center text-sm text-muted">Loading…</p>;
  const c = d.customer;
  const s = d.seller;
  return (
    <>
      <style>{PRINT_CSS}</style>
      <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-3">
        <Link href={`/dashboard/self-ship/orders/${d.id}`} className="inline-flex items-center gap-1 text-sm text-muted hover:text-text">
          <ArrowLeft size={16} aria-hidden /> Back to the order
        </Link>
        <button type="button" className={btn} onClick={() => window.print()}>
          <Printer size={16} aria-hidden /> Print
        </button>
      </div>
      {!d.invoice.number && <p className="no-print mb-4 rounded-xl bg-warning-soft px-4 py-3 text-sm text-warning">Pack the order first: the label needs the parcel weight and the invoice number.</p>}
      <div className="print-area grid gap-6">
        <section className="print-page mx-auto w-full max-w-[150mm] rounded-card border-2 border-panel-deep bg-surface p-5 text-[13px] text-text">
          <div className="flex items-start justify-between gap-4 border-b-2 border-panel-deep pb-3">
            <div>
              <p className="text-xs uppercase tracking-wider text-muted">Ship with</p>
              <p className="text-lg font-bold">{d.shipping.courierName ?? 'Courier not booked yet'}</p>
            </div>
            <div className="text-right">
              <p className="text-xs uppercase tracking-wider text-muted">Tracking number (AWB)</p>
              <p className="font-mono text-2xl font-bold tracking-wider">{d.shipping.awb ?? '—'}</p>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4 border-b border-border py-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-muted">Deliver to</p>
              <p className="mt-1 text-base font-bold">{c.name}</p>
              <p>{[c.line1, c.line2, c.landmark].filter(Boolean).join(', ')}</p>
              <p>
                {c.city}, {c.state}
              </p>
              <p className="text-xl font-bold tracking-wider">{c.pincode}</p>
              <p>Phone {c.mobile}</p>
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-muted">From (return address)</p>
              <p className="mt-1 font-bold">{s.legalName ?? s.name}</p>
              <p>{s.pickupAddress}</p>
              <p>
                {[s.pickupCity, s.pickupState].filter(Boolean).join(', ')} {s.pickupPincode}
              </p>
              <p>Phone {s.phone ?? '—'}</p>
              {s.gstin && <p>GSTIN {s.gstin}</p>}
            </div>
          </div>
          <div className={`my-3 rounded-lg p-3 text-center text-lg font-bold ${d.payment.mode === 'COD' ? 'bg-panel-deep text-on-panel' : 'border-2 border-panel-deep'}`}>
            {d.payment.mode === 'COD' ? `CASH ON DELIVERY: COLLECT ${rupees(d.payment.codPaise)}` : 'PREPAID: DO NOT COLLECT CASH'}
          </div>
          <div className="grid grid-cols-3 gap-2 text-xs">
            <p>
              <span className="block text-muted">Order</span>
              <span className="font-mono font-semibold">{d.subOrderNumber}</span>
            </p>
            <p>
              <span className="block text-muted">Weight</span>
              <span className="font-semibold">{weight(d.parcel.weightGrams)} · {d.parcel.boxes} box{d.parcel.boxes > 1 ? 'es' : ''}</span>
            </p>
            <p>
              <span className="block text-muted">Size</span>
              <span className="font-semibold">{d.parcel.lengthCm ? `${d.parcel.lengthCm}×${d.parcel.widthCm}×${d.parcel.heightCm} cm` : '—'}</span>
            </p>
            <p>
              <span className="block text-muted">Invoice</span>
              <span className="font-semibold">{d.invoice.number ?? '—'}</span>
            </p>
            <p>
              <span className="block text-muted">Invoice value</span>
              <span className="font-semibold">{rupees(d.totals.totalPaise)}</span>
            </p>
            <p>
              <span className="block text-muted">Sold on</span>
              <span className="font-semibold">Trustlon</span>
            </p>
          </div>
        </section>

        <section className="print-page mx-auto w-full max-w-[190mm] rounded-card border border-border bg-surface p-6 text-sm text-text shadow-card">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="font-heading text-xl font-semibold text-panel-deep">Packing slip</h2>
              <p className="text-muted">
                Order {d.orderNumber} · placed {when(d.placedAt)}
              </p>
            </div>
            <p className="text-right text-muted">
              {s.name}
              <span className="block">Invoice {d.invoice.number ?? '—'}</span>
            </p>
          </div>
          <table className="mt-4 w-full text-left">
            <thead className="border-b border-border text-xs uppercase tracking-wide text-muted">
              <tr>
                <th className="py-2">Product</th>
                <th className="py-2">SKU</th>
                <th className="py-2">TUIN</th>
                <th className="py-2 text-right">Units</th>
                <th className="py-2 text-right">Packed</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {d.items.map((i) => (
                <tr key={`${i.productId}-${i.productName}`}>
                  <td className="py-2 pr-3 font-semibold">{i.productName}</td>
                  <td className="py-2 pr-3">{i.sku ?? '—'}</td>
                  <td className="py-2 pr-3 font-mono text-xs">{i.tuin ?? '—'}</td>
                  <td className="py-2 text-right">{i.quantity}</td>
                  <td className="py-2 text-right">☐</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-6 text-xs text-muted">Put this slip and the tax invoice inside the box. Thank you for shopping on Trustlon.</p>
        </section>
      </div>
    </>
  );
}

export function LabelView({ id }: { id: string }) {
  return (
    <SelfShipShell title="Label and packing slip" hideTabs>
      <Label id={id} />
    </SelfShipShell>
  );
}
