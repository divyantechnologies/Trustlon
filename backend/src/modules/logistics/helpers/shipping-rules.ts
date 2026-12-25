import { RateCard, RateZone, ShipmentStatus } from '@prisma/client';

const S = ShipmentStatus;

/** Shipments that are finished: nothing more happens to them. */
export const CLOSED_STATUSES: ShipmentStatus[] = [S.DELIVERED, S.RTO_DELIVERED, S.LOST, S.CANCELLED];

/** Moving with the courier or rider. */
export const MOVING_STATUSES: ShipmentStatus[] = [S.PICKED_UP, S.IN_TRANSIT, S.OUT_FOR_DELIVERY];

/** Shipments that can still be cancelled: nobody has collected them yet. */
export const CANCELLABLE: ShipmentStatus[] = [S.BOOKED, S.MANIFESTED, S.READY_FOR_RIDER, S.ASSIGNED];

const COURIER_UPDATES: ShipmentStatus[] = [
  S.PICKED_UP,
  S.IN_TRANSIT,
  S.OUT_FOR_DELIVERY,
  S.DELIVERED,
  S.FAILED_ATTEMPT,
  S.RTO_INITIATED,
  S.LOST,
];

/** Where a shipment may go next. A courier can skip steps, so early states allow most updates. */
export const SHIPMENT_TRANSITIONS: Record<ShipmentStatus, ShipmentStatus[]> = {
  BOOKED: [S.MANIFESTED, ...COURIER_UPDATES, S.CANCELLED],
  MANIFESTED: [S.BOOKED, ...COURIER_UPDATES, S.CANCELLED],
  READY_FOR_RIDER: [S.ASSIGNED, S.CANCELLED],
  ASSIGNED: [S.READY_FOR_RIDER, S.PICKED_UP, S.CANCELLED],
  PICKED_UP: [S.IN_TRANSIT, S.OUT_FOR_DELIVERY, S.DELIVERED, S.FAILED_ATTEMPT, S.RTO_INITIATED, S.LOST],
  IN_TRANSIT: [S.OUT_FOR_DELIVERY, S.DELIVERED, S.FAILED_ATTEMPT, S.RTO_INITIATED, S.LOST],
  OUT_FOR_DELIVERY: [S.IN_TRANSIT, S.DELIVERED, S.FAILED_ATTEMPT, S.RTO_INITIATED, S.LOST],
  FAILED_ATTEMPT: [
    S.IN_TRANSIT,
    S.OUT_FOR_DELIVERY,
    S.DELIVERED,
    S.RTO_INITIATED,
    S.READY_FOR_RIDER,
    S.LOST,
  ],
  RTO_INITIATED: [S.IN_TRANSIT, S.RTO_DELIVERED, S.LOST],
  DELIVERED: [],
  RTO_DELIVERED: [],
  LOST: [],
  CANCELLED: [],
};

export const STATUS_TITLES: Record<ShipmentStatus, string> = {
  BOOKED: 'Courier booked',
  MANIFESTED: 'Added to pickup manifest',
  READY_FOR_RIDER: 'Waiting for a rider',
  ASSIGNED: 'Rider assigned',
  PICKED_UP: 'Picked up',
  IN_TRANSIT: 'In transit',
  OUT_FOR_DELIVERY: 'Out for delivery',
  DELIVERED: 'Delivered',
  FAILED_ATTEMPT: 'Delivery attempt failed',
  RTO_INITIATED: 'Returning to sender',
  RTO_DELIVERED: 'Returned to warehouse',
  LOST: 'Marked lost',
  CANCELLED: 'Shipment cancelled',
};

/** Status words couriers send, mapped to ours. */
const ALIASES: Record<string, ShipmentStatus> = {
  PICKED_UP: S.PICKED_UP,
  PICKEDUP: S.PICKED_UP,
  PICKUP_DONE: S.PICKED_UP,
  PU: S.PICKED_UP,
  IN_TRANSIT: S.IN_TRANSIT,
  INTRANSIT: S.IN_TRANSIT,
  IT: S.IN_TRANSIT,
  SHIPPED: S.IN_TRANSIT,
  REACHED_HUB: S.IN_TRANSIT,
  OUT_FOR_DELIVERY: S.OUT_FOR_DELIVERY,
  OFD: S.OUT_FOR_DELIVERY,
  DELIVERED: S.DELIVERED,
  DL: S.DELIVERED,
  FAILED_ATTEMPT: S.FAILED_ATTEMPT,
  FAILED: S.FAILED_ATTEMPT,
  UNDELIVERED: S.FAILED_ATTEMPT,
  NDR: S.FAILED_ATTEMPT,
  RTO: S.RTO_INITIATED,
  RTO_INITIATED: S.RTO_INITIATED,
  RTO_IN_TRANSIT: S.RTO_INITIATED,
  RTO_DELIVERED: S.RTO_DELIVERED,
  RTD: S.RTO_DELIVERED,
  LOST: S.LOST,
};

export function courierStatus(value: unknown): ShipmentStatus | null {
  if (typeof value !== 'string') return null;
  return ALIASES[value.trim().toUpperCase().replace(/[\s-]+/g, '_')] ?? null;
}

const METRO_PREFIXES = ['110', '400', '700', '600', '560', '500', '411', '380'];

/** Freight zone between two PIN codes, the way Indian couriers price it. */
export function zoneFor(from: string | null | undefined, to: string | null | undefined): RateZone {
  if (!to || !/^\d{6}$/.test(to)) return RateZone.NATIONAL;
  if (/^(18|19|78|79)/.test(to) || to.startsWith('744') || to.startsWith('6825'))
    return RateZone.SPECIAL;
  if (!from || !/^\d{6}$/.test(from)) return RateZone.NATIONAL;
  if (from.slice(0, 3) === to.slice(0, 3)) return RateZone.LOCAL;
  if (from.slice(0, 2) === to.slice(0, 2)) return RateZone.REGIONAL;
  if (METRO_PREFIXES.includes(from.slice(0, 3)) && METRO_PREFIXES.includes(to.slice(0, 3)))
    return RateZone.METRO;
  return RateZone.NATIONAL;
}

/** Forward freight plus COD charge for a parcel, in paise. */
export function freightFor(
  rate: Pick<RateCard, 'baseWeightGrams' | 'basePaise' | 'extraPerSlabPaise' | 'codFlatPaise' | 'codPercentBps'>,
  weightGrams: number,
  codPaise = 0,
): { freightPaise: number; codChargePaise: number; totalPaise: number } {
  const slabs = Math.max(0, Math.ceil((weightGrams - rate.baseWeightGrams) / 500));
  const freightPaise = rate.basePaise + slabs * rate.extraPerSlabPaise;
  const codChargePaise =
    codPaise > 0 ? rate.codFlatPaise + Math.round((codPaise * rate.codPercentBps) / 10_000) : 0;
  return { freightPaise, codChargePaise, totalPaise: freightPaise + codChargePaise };
}

export function trackingLink(template: string | null | undefined, awb: string | null | undefined) {
  return template && awb ? template.replace('{awb}', encodeURIComponent(awb)) : null;
}

/** Parses a serviceability CSV: pincode,prepaid,cod,pickup,tat_days. A header row is skipped. */
export function parsePincodeCsv(csv: string) {
  const rows: Array<{ pincode: string; prepaid: boolean; cod: boolean; pickup: boolean; tatDays: number }> = [];
  const errors: string[] = [];
  const yes = (v: string | undefined, fallback: boolean) =>
    v === undefined || v.trim() === '' ? fallback : /^(1|y|yes|true)$/i.test(v.trim());
  const seen = new Set<string>();
  csv.split(/\r?\n/).forEach((line, i) => {
    const cells = line.split(/[,;\t]/).map((c) => c.trim().replace(/^"|"$/g, ''));
    if (!cells[0]) return;
    if (i === 0 && !/^\d/.test(cells[0])) return;
    if (!/^[1-9]\d{5}$/.test(cells[0])) {
      if (errors.length < 10) errors.push(`Line ${i + 1}: "${cells[0].slice(0, 12)}" is not a PIN code`);
      return;
    }
    if (seen.has(cells[0])) return;
    seen.add(cells[0]);
    const tat = Number(cells[4]);
    rows.push({
      pincode: cells[0],
      prepaid: yes(cells[1], true),
      cod: yes(cells[2], true),
      pickup: yes(cells[3], false),
      tatDays: Number.isInteger(tat) && tat >= 0 && tat <= 30 ? tat : 4,
    });
  });
  return { rows, errors };
}
