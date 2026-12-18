'use client';

import { Btn, NumberInput } from '@/components/ui';
import { ListSelect } from '@/design-system';
import { cn } from '@/design-system/utils/cn';
import { Section, SettingsGroupPage, type Setter } from './SettingsGroupPage';

type Fallback = 'BRAND_STORE' | 'ASK_CUSTOMER' | 'CANCEL_REFUND';

interface Routing {
  ranking: { reachTime: number; price: number; rating: number; stock: number };
  sla: { acceptMinutes: number; maxReassignAttempts: number; fallback: Fallback };
  delivery: {
    maxRadiusKm: number;
    feeSlabs: Array<{ uptoKm: number; feeRupees: number }>;
    brandCourierFeeRupees: number;
  };
}

export type RoutingSection = 'ranking' | 'sla' | 'delivery';

const PAGES: Record<RoutingSection, { title: string; description: string }> = {
  ranking: {
    title: 'Seller Ranking Weights',
    description:
      'How the product page picks the “Best Option” among the Official Brand Store and nearby partners. The four weights must add up to 100%.',
  },
  sla: {
    title: 'Order SLA & Fallback Rules',
    description:
      'How long a partner has to accept an order, how many other partners to try, and what happens when nobody accepts.',
  },
  delivery: {
    title: 'Delivery Radius & Fee Slabs',
    description:
      'The largest hyperlocal radius a partner can serve, the delivery fee by distance, and the brand courier fee.',
  },
};

const WEIGHTS: Array<[keyof Routing['ranking'], string, string]> = [
  ['reachTime', 'Reach time (speed)', 'Faster delivery ranks higher'],
  ['price', 'Selling price', 'Lower price ranks higher'],
  ['rating', 'Partner rating', 'Better-rated partners rank higher'],
  ['stock', 'Stock availability', 'Sellers with more stock rank higher'],
];

const FALLBACKS: Array<{ value: Fallback; label: string; detail: string }> = [
  {
    value: 'BRAND_STORE',
    label: 'Route to Official Brand Store',
    detail: 'the brand ships it by courier',
  },
  {
    value: 'ASK_CUSTOMER',
    label: 'Ask the customer to choose again',
    detail: 'customer picks another seller',
  },
  { value: 'CANCEL_REFUND', label: 'Cancel and refund', detail: 'full refund at once' },
];

const total = (r: Routing['ranking']) => r.reachTime + r.price + r.rating + r.stock;

function RankingWeights({ d, set }: { d: Routing; set: Setter<Routing> }) {
  const sum = total(d.ranking);
  return (
    <Section
      title="Weights"
      description="Customers can still sort by lowest price, fastest delivery or highest rating."
    >
      <ul className="space-y-5">
        {WEIGHTS.map(([key, label, hint]) => (
          <li key={key}>
            <div className="flex items-baseline justify-between gap-3">
              <label htmlFor={`w-${key}`} className="text-sm font-medium text-navy">
                {label}
              </label>
              <span className="text-sm font-semibold tabular-nums text-navy">
                {d.ranking[key]}%
              </span>
            </div>
            <input
              id={`w-${key}`}
              type="range"
              min={0}
              max={100}
              step={5}
              value={d.ranking[key]}
              onChange={(e) =>
                set((x) => ({ ...x, ranking: { ...x.ranking, [key]: Number(e.target.value) } }))
              }
              className="mt-2 w-full accent-teal-600"
            />
            <p className="text-xs text-slate-500">{hint}</p>
          </li>
        ))}
      </ul>
      <p
        role="status"
        className={cn(
          'rounded-lg px-3 py-2 text-sm font-medium',
          sum === 100 ? 'bg-teal-50 text-teal-700' : 'bg-amber-50 text-amber-700',
        )}
      >
        Total: {sum}%
        {sum === 100 ? '' : ` · ${sum > 100 ? 'remove' : 'add'} ${Math.abs(100 - sum)}%`}
      </p>
      <Btn
        size="sm"
        tone="ghost"
        onClick={() =>
          set((x) => ({ ...x, ranking: { reachTime: 40, price: 30, rating: 20, stock: 10 } }))
        }
      >
        Use the SRS default (40 / 30 / 20 / 10)
      </Btn>
    </Section>
  );
}

function SlaRules({ d, set }: { d: Routing; set: Setter<Routing> }) {
  return (
    <Section title="Acceptance and fallback">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <NumberInput
          label="Partner acceptance window"
          unit="minutes"
          value={d.sla.acceptMinutes}
          min={1}
          max={240}
          hint="Orders not accepted in time are shown in the dashboard’s delay alerts."
          onChange={(v) => set((x) => ({ ...x, sla: { ...x.sla, acceptMinutes: v ?? 15 } }))}
        />
        <NumberInput
          label="Other nearby partners to try"
          unit="partners"
          value={d.sla.maxReassignAttempts}
          min={0}
          max={5}
          onChange={(v) => set((x) => ({ ...x, sla: { ...x.sla, maxReassignAttempts: v ?? 0 } }))}
        />
      </div>
      <ListSelect
        label="When no partner accepts"
        value={d.sla.fallback}
        onChange={(fallback) =>
          set((x) => ({ ...x, sla: { ...x.sla, fallback: fallback as Fallback } }))
        }
        options={FALLBACKS}
      />
    </Section>
  );
}

function DeliveryRules({ d, set }: { d: Routing; set: Setter<Routing> }) {
  const slabs = d.delivery.feeSlabs;
  const setSlab = (i: number, patch: Partial<Routing['delivery']['feeSlabs'][number]>) =>
    set((x) => ({
      ...x,
      delivery: {
        ...x.delivery,
        feeSlabs: x.delivery.feeSlabs.map((s, j) => (j === i ? { ...s, ...patch } : s)),
      },
    }));
  return (
    <>
      <Section title="Radius">
        <NumberInput
          label="Largest hyperlocal radius"
          unit="km"
          value={d.delivery.maxRadiusKm}
          min={1}
          max={100}
          step={0.5}
          hint="A partner’s own delivery radius can’t be larger than this."
          onChange={(v) =>
            set((x) => ({ ...x, delivery: { ...x.delivery, maxRadiusKm: v ?? 15 } }))
          }
        />
      </Section>
      <Section
        title="Delivery fee by distance"
        description="Each slab covers distances up to its limit. Enter 0 for free delivery."
      >
        <ul className="space-y-2">
          {slabs.map((s, i) => (
            <li
              key={i}
              className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-end gap-2"
            >
              <NumberInput
                label={i === 0 ? 'Up to' : `Over ${slabs[i - 1].uptoKm} km, up to`}
                unit="km"
                value={s.uptoKm}
                min={0.5}
                max={100}
                step={0.5}
                onChange={(v) => setSlab(i, { uptoKm: v ?? 1 })}
              />
              <NumberInput
                label="Fee"
                unit="₹"
                value={s.feeRupees}
                min={0}
                max={10000}
                onChange={(v) => setSlab(i, { feeRupees: v ?? 0 })}
              />
              <Btn
                tone="ghost"
                aria-label="Remove slab"
                disabled={slabs.length === 1}
                onClick={() =>
                  set((x) => ({
                    ...x,
                    delivery: {
                      ...x.delivery,
                      feeSlabs: x.delivery.feeSlabs.filter((_, j) => j !== i),
                    },
                  }))
                }
              >
                ✕
              </Btn>
            </li>
          ))}
        </ul>
        {slabs.length < 10 && (
          <Btn
            size="sm"
            onClick={() =>
              set((x) => ({
                ...x,
                delivery: {
                  ...x.delivery,
                  feeSlabs: [
                    ...x.delivery.feeSlabs,
                    {
                      uptoKm: Math.min(100, (x.delivery.feeSlabs.at(-1)?.uptoKm ?? 0) + 5),
                      feeRupees: x.delivery.feeSlabs.at(-1)?.feeRupees ?? 49,
                    },
                  ],
                },
              }))
            }
          >
            + Add slab
          </Btn>
        )}
      </Section>
      <Section title="Official Brand Store">
        <NumberInput
          label="Brand courier shipping fee"
          unit="₹"
          value={d.delivery.brandCourierFeeRupees}
          min={0}
          max={10000}
          onChange={(v) =>
            set((x) => ({ ...x, delivery: { ...x.delivery, brandCourierFeeRupees: v ?? 0 } }))
          }
        />
      </Section>
    </>
  );
}

function validate(d: Routing): string | null {
  if (total(d.ranking) !== 100) return 'Ranking weights must add up to 100%';
  const km = d.delivery.feeSlabs.map((s) => s.uptoKm);
  if (km.some((v, i) => i > 0 && v <= km[i - 1]))
    return 'Each fee slab must cover a longer distance than the one before';
  if (km.at(-1)! > d.delivery.maxRadiusKm)
    return 'The last fee slab goes beyond the largest radius';
  return null;
}

/**
 * Hyperlocal & Routing Rules (SRS Module 3, 3.5). One settings group shown as three pages, so
 * each sidebar item opens its own part. Every save is versioned and audited.
 */
export function RoutingSettings({ section }: { section?: RoutingSection }) {
  const page = section ? PAGES[section] : null;
  return (
    <SettingsGroupPage<Routing>
      group="routing"
      title={page?.title ?? 'Hyperlocal & Routing Rules'}
      description={
        page?.description ??
        'Seller ranking weights, partner acceptance time and fallback, delivery radius and fees.'
      }
      back={section ? null : undefined}
      validate={validate}
    >
      {(d, set) => (
        <>
          {(!section || section === 'ranking') && <RankingWeights d={d} set={set} />}
          {(!section || section === 'sla') && <SlaRules d={d} set={set} />}
          {(!section || section === 'delivery') && <DeliveryRules d={d} set={set} />}
        </>
      )}
    </SettingsGroupPage>
  );
}
