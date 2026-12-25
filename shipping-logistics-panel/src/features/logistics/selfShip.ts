import { apiFetch } from '@/lib/http';

/* Self-ship: the seller keeps the stock, packs at their own address and hands the parcel to a courier. */

export type SelfShipStage =
  | 'NEW'
  | 'ACCEPTED'
  | 'PACKED'
  | 'PICKUP_SCHEDULED'
  | 'SHIPPED'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED'
  | 'FAILED_ATTEMPT'
  | 'RTO_IN_TRANSIT'
  | 'RTO_DELIVERED'
  | 'LOST'
  | 'CANCELLED';

export type SelfShipTab =
  | 'all'
  | 'to_accept'
  | 'to_pack'
  | 'to_ship'
  | 'in_transit'
  | 'delivered'
  | 'returns'
  | 'cancelled'
  | 'problems';

export type SelfShipMethod = 'TRUSTLON_COURIER' | 'OWN_COURIER';
export type CodState = 'NONE' | 'PENDING' | 'COLLECTED' | 'REMITTED';
export type TrackingStatus =
  | 'IN_TRANSIT'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED'
  | 'FAILED_ATTEMPT'
  | 'RTO_INITIATED'
  | 'RTO_DELIVERED'
  | 'LOST';

export const TABS: Array<{ key: SelfShipTab; label: string }> = [
  { key: 'all', label: 'All' },
  { key: 'problems', label: 'Needs attention' },
  { key: 'to_accept', label: 'To confirm' },
  { key: 'to_pack', label: 'To pack' },
  { key: 'to_ship', label: 'To ship' },
  { key: 'in_transit', label: 'In transit' },
  { key: 'delivered', label: 'Delivered' },
  { key: 'returns', label: 'Returns (RTO)' },
  { key: 'cancelled', label: 'Cancelled' },
];

export const STAGE_TONE: Record<SelfShipStage, 'neutral' | 'success' | 'warning' | 'danger' | 'info' | 'navy'> = {
  NEW: 'warning',
  ACCEPTED: 'info',
  PACKED: 'info',
  PICKUP_SCHEDULED: 'info',
  SHIPPED: 'navy',
  OUT_FOR_DELIVERY: 'navy',
  DELIVERED: 'success',
  FAILED_ATTEMPT: 'danger',
  RTO_IN_TRANSIT: 'warning',
  RTO_DELIVERED: 'neutral',
  LOST: 'danger',
  CANCELLED: 'neutral',
};

export const METHOD_LABELS: Record<SelfShipMethod, string> = {
  TRUSTLON_COURIER: 'Trustlon courier (we book, courier picks up)',
  OWN_COURIER: 'Own courier (seller books, enters AWB)',
};

export const TRACKING_LABELS: Record<TrackingStatus, string> = {
  IN_TRANSIT: 'In transit (scan at a hub)',
  OUT_FOR_DELIVERY: 'Out for delivery',
  DELIVERED: 'Delivered',
  FAILED_ATTEMPT: 'Delivery attempt failed',
  RTO_INITIATED: 'Return to seller started (RTO)',
  RTO_DELIVERED: 'Returned to seller',
  LOST: 'Lost in transit',
};

export const COD_LABELS: Record<CodState, string> = {
  NONE: 'Nothing to collect',
  PENDING: 'To collect',
  COLLECTED: 'With courier',
  REMITTED: 'Remitted to Trustlon',
};

export interface SelfShipRow {
  id: string;
  subOrderNumber: string;
  orderNumber: string;
  placedAt: string;
  seller: { id: string; name: string };
  customer: { name: string; city: string; pincode: string };
  items: Array<{ name: string; quantity: number; brand: string | null }>;
  units: number;
  totalPaise: number;
  paymentMode: 'COD' | 'PREPAID';
  codPaise: number;
  codStatus: CodState;
  stage: SelfShipStage;
  stageLabel: string;
  acceptBy: string;
  dispatchBy: string;
  shippedAt: string | null;
  deliveredAt: string | null;
  lateAccept: boolean;
  lateDispatch: boolean;
  method: SelfShipMethod | null;
  courierName: string | null;
  awb: string | null;
  trackingUrl: string | null;
  lastTrackingAt: string | null;
  problem: string | null;
  nextAction: string;
}

export interface SelfShipList {
  items: SelfShipRow[];
  total: number;
  page: number;
  pageSize: number;
  counts: Record<SelfShipTab, number>;
}

export interface SelfShipSummary {
  sellers: number;
  toAccept: number;
  toPack: number;
  toShip: number;
  inTransit: number;
  delivered: number;
  returns: number;
  problems: number;
  dueToday: number;
  codToCollectPaise: number;
  codToCollectCount: number;
  codWithCourierPaise: number;
  codWithCourierCount: number;
}

export interface CourierOption {
  id: string;
  code: string;
  name: string;
  zone: string;
  tatDays: number;
  freightPaise: number | null;
  available: boolean;
  reasons: string[];
}

export interface SelfShipDetail extends Omit<SelfShipRow, 'seller' | 'customer' | 'items'> {
  seller: {
    id: string;
    name: string;
    legalName: string | null;
    gstin: string | null;
    pickupAddress: string | null;
    pickupPincode: string | null;
    pickupCity: string | null;
    pickupState: string | null;
    contactName: string | null;
    phone: string | null;
  };
  customer: { name: string; mobile: string; line1: string; line2?: string | null; landmark?: string | null; city: string; state: string; pincode: string };
  items: Array<{
    productId: string | null;
    productName: string;
    quantity: number;
    unitPricePaise: number;
    brand: string | null;
    imageUrl: string;
    sku: string | null;
    tuin: string | null;
  }>;
  totals: { itemsPaise: number; deliveryPaise: number; totalPaise: number; refundPaise: number };
  payment: {
    mode: 'COD' | 'PREPAID';
    method: string;
    codPaise: number;
    codStatus: CodState;
    codCollectedAt: string | null;
    codRemittedAt: string | null;
    codRemittanceRef: string | null;
  };
  deadlines: {
    acceptBy: string;
    acceptedAt: string | null;
    lateAccept: boolean;
    dispatchBy: string;
    shippedAt: string | null;
    lateDispatch: boolean;
    promisedBy: string | null;
    deliveredAt: string | null;
  };
  parcel: {
    weightGrams: number | null;
    lengthCm: number | null;
    widthCm: number | null;
    heightCm: number | null;
    boxes: number;
    chargeableGrams: number | null;
  };
  shipping: {
    method: SelfShipMethod | null;
    courierName: string | null;
    awb: string | null;
    trackingUrl: string | null;
    freightPaise: number | null;
    pickupOn: string | null;
    attempts: number;
    failureReason: string | null;
    receivedBy: string | null;
    lastTrackingAt: string | null;
    trackingUpdates: number;
    rtoAt: string | null;
  };
  invoice: { number: string | null; issuedAt: string | null };
  cancel: { by: string | null; reason: string | null; at: string | null } | null;
  steps: Array<{ key: string; label: string; at: string | null; done: boolean }>;
  timeline: Array<{ status: string; title: string; location: string | null; occurredAt: string }>;
  couriers: CourierOption[];
  allowedTracking: TrackingStatus[];
  cancelReasons: Record<string, string> | null;
}

export type Health = 'NEW' | 'GOOD' | 'AT_RISK' | 'POOR';

export interface Scorecard {
  vendorId: string;
  name: string;
  city: string | null;
  selfShip: boolean;
  handlingDays: number;
  acceptWithinHours: number;
  method: SelfShipMethod;
  cod: boolean;
  orders: number;
  shipped: number;
  delivered: number;
  sellerCancels: number;
  open: number;
  codPendingPaise: number;
  cancelRate: number | null;
  lateDispatchRate: number | null;
  validTrackingRate: number | null;
  onTimeDeliveryRate: number | null;
  lateAcceptRate: number | null;
  rtoRate: number | null;
  breaches: string[];
  health: Health;
}

export interface Scorecards {
  targets: Record<'cancelRate' | 'lateDispatchRate' | 'validTrackingRate' | 'onTimeDeliveryRate', { max?: number; min?: number; label: string }>;
  items: Scorecard[];
}

export const HEALTH: Record<Health, { label: string; tone: 'neutral' | 'success' | 'warning' | 'danger' }> = {
  NEW: { label: 'No orders yet', tone: 'neutral' },
  GOOD: { label: 'Good', tone: 'success' },
  AT_RISK: { label: 'At risk', tone: 'warning' },
  POOR: { label: 'Poor', tone: 'danger' },
};

const base = '/admin/logistics/self-ship';
const post = <T>(path: string, body: unknown = {}) => apiFetch<T>(`${base}${path}`, { method: 'POST', body });

export const selfShipApi = {
  accept: (id: string) => post<SelfShipDetail>(`/${id}/accept`),
  cancel: (id: string, reason: string, note?: string) => post<SelfShipDetail>(`/${id}/cancel`, { reason, note }),
  pack: (id: string, body: { weightGrams: number; lengthCm: number; widthCm: number; heightCm: number; boxes: number }) =>
    post<SelfShipDetail>(`/${id}/pack`, body),
  ship: (id: string, body: { method: SelfShipMethod; courierId?: string; courierName?: string; awb?: string; trackingUrl?: string }) =>
    post<SelfShipDetail>(`/${id}/ship`, body),
  pickedUp: (id: string) => post<SelfShipDetail>(`/${id}/picked-up`),
  track: (id: string, body: { status: TrackingStatus; location?: string; note?: string; receivedBy?: string }) =>
    post<SelfShipDetail>(`/${id}/track`, body),
  remit: (ids: string[], reference: string) =>
    post<{ remitted: number; skipped: number; totalPaise: number }>('/cod/remit', { ids, reference }),
  saveSeller: (vendorId: string, body: { selfShip: boolean; handlingDays: number; acceptWithinHours: number }) =>
    apiFetch<Scorecard>(`${base}/sellers/${vendorId}`, { method: 'PATCH', body }),
};

export const pct = (v: number | null | undefined) =>
  v === null || v === undefined ? '—' : `${Number.isInteger(Math.round(v * 1000) / 10) ? Math.round(v * 100) : (v * 100).toFixed(1)}%`;
export const grams = (g: number | null | undefined) => (g ? (g >= 1000 ? `${(g / 1000).toFixed(g % 1000 ? 2 : 0)} kg` : `${g} g`) : '—');
