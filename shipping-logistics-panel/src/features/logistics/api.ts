import { apiFetch, apiUpload } from '@/lib/http';

/* Types returned by /admin/logistics (backend logistics-ops). */

export type BinKind = 'RECEIVING' | 'STORAGE' | 'PICK' | 'QUARANTINE' | 'DISPATCH';
export type LotStatus = 'AVAILABLE' | 'QUALITY_HOLD' | 'QUARANTINE' | 'RECALL_HOLD';
export type InboundStatus = 'EXPECTED' | 'RECEIVING' | 'RECEIVED' | 'PUT_AWAY' | 'CANCELLED';
export type InboundSource = 'FACTORY' | 'SUPPLIER' | 'TRANSFER' | 'RETURN';
export type PickStatus = 'OPEN' | 'PICKING' | 'PICKED' | 'PACKED' | 'DISPATCHED' | 'CANCELLED';
export type ShipmentStatus =
  | 'BOOKED'
  | 'MANIFESTED'
  | 'READY_FOR_RIDER'
  | 'ASSIGNED'
  | 'PICKED_UP'
  | 'IN_TRANSIT'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED'
  | 'FAILED_ATTEMPT'
  | 'RTO_INITIATED'
  | 'RTO_DELIVERED'
  | 'LOST'
  | 'CANCELLED';
export type RateZone = 'LOCAL' | 'REGIONAL' | 'METRO' | 'NATIONAL' | 'SPECIAL';

export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface Warehouse {
  id: string;
  code: string;
  name: string;
  organizationId: string | null;
  city: string | null;
  pincode: string | null;
  address: string | null;
  active: boolean;
  brand: { id: string; name: string; trustlonId: string | null } | null;
  units: number;
  bins: number;
}

export interface Bin {
  id: string;
  code: string;
  zone: string;
  kind: BinKind;
  capacity: number | null;
}

export interface MapBin extends Bin {
  units: number;
  lots: number;
  onHold: boolean;
  expiringSoon: boolean;
}

export interface Overview {
  ordersToPick: number;
  pickListsOpen: number;
  sourcesWaiting: number;
  packedWaitingDispatch: number;
  dispatchedToday: number;
  dispatchSlaPercent: number | null;
  receivingBacklog: number;
  expectedToday: number;
  unitsInStock: number;
  lotsOnHold: number;
  lotsExpiringIn30Days: number;
  adjustmentsWaiting: number;
  cycleCountVariancePercent: number | null;
  cycleCounts30Days: number;
  shipmentsInTransit: number;
  failedDeliveries: number;
  rtoOpen: number;
  ewayToClose: number;
  awaitingPickup: number;
  rtoRatePercent: number | null;
  ridersOnline: number;
  ridersActive: number;
  returnsToPickUp: number;
  returnsToInspect: number;
  codWithCarrierPaise: number;
  codWithCarrierCount: number;
  mcfProcessing: number;
  mcfNeedsAction: number;
  mcfShipped30: number;
  badgesActive: number;
  badgesExpired: number;
}

export interface InboundRow {
  id: string;
  receiptNumber: string;
  warehouseCode: string;
  source: InboundSource;
  supplierName: string;
  reference: string | null;
  expectedOn: string;
  status: InboundStatus;
  lines: number;
  expectedUnits: number;
  receivedUnits: number;
  damagedUnits: number;
  late: boolean;
}

export interface InboundLine {
  id: string;
  productId: string | null;
  productName: string;
  batch: string | null;
  expiryOn: string | null;
  expectedQty: number;
  receivedQty: number;
  damagedQty: number;
  qcStatus: 'PENDING' | 'PASSED' | 'HELD' | 'REJECTED';
  qcNote: string | null;
  lot: {
    id: string;
    lotCode: string;
    quantity: number;
    status: LotStatus;
    bin: { id: string; code: string; kind: BinKind };
  } | null;
}

export interface InboundDetail {
  id: string;
  receiptNumber: string;
  warehouse: { id: string; code: string; name: string };
  source: InboundSource;
  supplierName: string;
  reference: string | null;
  expectedOn: string;
  status: InboundStatus;
  note: string | null;
  createdByName: string | null;
  receivedAt: string | null;
  receivedBy: string | null;
  putAwayAt: string | null;
  createdAt: string;
  lines: InboundLine[];
}

export interface Lot {
  id: string;
  lotCode: string;
  productId: string | null;
  productName: string;
  batch: string | null;
  expiryOn: string | null;
  quantity: number;
  status: LotStatus;
  holdReason: string | null;
  createdAt: string;
  bin: { code: string; kind: BinKind };
  warehouse: { code: string };
}

export interface Movement {
  id: string;
  kind: string;
  quantity: number;
  fromBin: string | null;
  toBin: string | null;
  reference: string | null;
  note: string | null;
  actorName: string | null;
  createdAt: string;
}

export interface CycleCount {
  id: string;
  binCode: string;
  variance: number;
  countedBy: string | null;
  createdAt: string;
  lines: Array<{ lotCode: string; productName: string; expected: number; counted: number }>;
}

export interface Adjustment {
  id: string;
  lotCode: string;
  productName: string;
  delta: number;
  reason: string;
  source: 'MANUAL' | 'COUNT';
  status: 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED';
  requestedById: string;
  requestedByName: string | null;
  createdAt: string;
  decidedAt: string | null;
  approvalRequestId: string | null;
  checkerName: string | null;
  decisionNote: string | null;
}

export interface PickRow {
  id: string;
  pickNumber: string;
  sourceType: 'ORDER' | 'PO';
  sourceNumber: string;
  shipTo: string | null;
  valuePaise: number;
  status: PickStatus;
  createdAt: string;
  dispatchedAt: string | null;
  units: number;
  picked: number;
  short: number;
  packages: number;
}

export interface PickLine {
  id: string;
  productId: string | null;
  productName: string;
  lotId: string | null;
  lotCode: string | null;
  binCode: string | null;
  quantity: number;
  pickedQty: number;
}

export interface PackageRow {
  id: string;
  sscc: string;
  label: string;
  kind: 'CASE' | 'PALLET';
  units: number;
  weightGrams: number | null;
  createdAt: string;
}

export interface PickDetail {
  id: string;
  pickNumber: string;
  warehouse: { id: string; code: string; name: string };
  shipment: {
    id: string;
    shipmentNumber: string;
    status: ShipmentStatus;
    mode: 'COURIER' | 'HYPERLOCAL';
    awb: string | null;
    freightPaise: number | null;
    courier: { name: string } | null;
    rider: { name: string } | null;
  } | null;
  destination: { pincode: string | null; codPaise: number } | null;
  sourceType: 'ORDER' | 'PO';
  sourceId: string;
  sourceNumber: string;
  shipTo: string | null;
  valuePaise: number;
  status: PickStatus;
  pickerName: string | null;
  ewayBill: string | null;
  ewayBillNeeded: boolean;
  createdAt: string;
  pickedAt: string | null;
  packedAt: string | null;
  dispatchedAt: string | null;
  lines: PickLine[];
  packages: PackageRow[];
}

export interface Sources {
  orders: Array<{
    id: string;
    number: string;
    orderNumber: string;
    createdAt: string;
    valuePaise: number;
    units: number;
    items: string;
  }>;
  channelOrders: Array<{
    id: string;
    number: string;
    channel: FulfilmentChannel;
    channelOrderRef: string;
    speed: 'STANDARD' | 'EXPEDITED' | 'PRIORITY';
    paymentMode: 'PREPAID' | 'COD';
    createdAt: string;
    valuePaise: number;
    units: number;
    items: string;
  }>;
  purchaseOrders: Array<{
    id: string;
    number: string;
    createdAt: string;
    valuePaise: number;
    units: number;
    partner: string;
  }>;
  note: string | null;
}

const post = <T>(path: string, body: unknown) =>
  apiFetch<T>(`/admin/logistics${path}`, { method: 'POST', body });

export const logisticsApi = {
  createWarehouse: (body: Record<string, unknown>) => post<Warehouse>('/warehouses', body),
  generateBins: (id: string, body: Record<string, unknown>) =>
    post<{ added: number; skipped: number }>(`/warehouses/${id}/bins`, body),
  products: (q: string) =>
    apiFetch<Array<{ id: string; name: string }>>(
      `/admin/logistics/products?q=${encodeURIComponent(q)}`,
    ),
  createInbound: (body: Record<string, unknown>) => post<InboundDetail>('/inbound', body),
  receive: (id: string, body: Record<string, unknown>) =>
    post<InboundDetail>(`/inbound/${id}/receive`, body),
  putaway: (id: string, moves: Array<{ lotId: string; binId: string }>) =>
    post<InboundDetail>(`/inbound/${id}/putaway`, { moves }),
  cancelInbound: (id: string, reason: string) =>
    post<InboundDetail>(`/inbound/${id}/cancel`, { reason }),
  hold: (id: string, status: LotStatus, reason: string) =>
    post<Lot>(`/lots/${id}/hold`, { status, reason }),
  move: (id: string, binId: string, quantity?: number) =>
    post<Lot>(`/lots/${id}/move`, { binId, quantity }),
  count: (binId: string, lines: Array<{ lotId: string; counted: number }>) =>
    post<CycleCount & { adjustmentsRequested: number }>('/cycle-counts', { binId, lines }),
  adjust: (lotId: string, delta: number, reason: string) =>
    post<Adjustment>('/adjustments', { lotId, delta, reason }),
  decide: (approvalId: string, approve: boolean, note: string) =>
    apiFetch(`/admin/approvals/${approvalId}/decide`, {
      method: 'POST',
      body: { approve, note },
    }),
  createPickLists: (warehouseId: string, sources: Array<{ type: 'ORDER' | 'PO' | 'MCF'; id: string }>) =>
    post<{ created: number; ids: string[] }>('/outbound', { warehouseId, sources }),
  scan: (id: string, code: string, quantity?: number) =>
    post<PickDetail>(`/outbound/${id}/scan`, { code, quantity }),
  confirmPick: (id: string, shortReason?: string) =>
    post<PickDetail>(`/outbound/${id}/confirm-pick`, { shortReason: shortReason || undefined }),
  pack: (
    id: string,
    packages: Array<{ kind: 'CASE' | 'PALLET'; units: number; weightGrams?: number }>,
  ) => post<PickDetail>(`/outbound/${id}/pack`, { packages }),
  dispatch: (
    id: string,
    body: { mode: 'COURIER' | 'HYPERLOCAL'; courierId?: string; awb?: string; ewayBill?: string },
  ) => post<PickDetail>(`/outbound/${id}/dispatch`, body),
  cancelPick: (id: string, reason: string) =>
    post<PickDetail>(`/outbound/${id}/cancel`, { reason }),
};

/* Shipping (part 2): shipments, manifests, dispatch, couriers, returns, rider app */

export interface Score {
  shipments: number;
  delivered: number;
  onTimePercent: number | null;
  rtoPercent: number | null;
  firstAttemptPercent: number | null;
  avgDeliveryDays: number | null;
  grade: 'A' | 'B' | 'C' | 'D' | null;
}

export interface Courier {
  id: string;
  code: string;
  name: string;
  kind: 'COURIER' | 'HYPERLOCAL';
  trackingUrl: string | null;
  supportsCod: boolean;
  priority: number;
  active: boolean;
  webhookReady: boolean;
  webhookSecretSetAt: string | null;
  pincodes: number;
  score: Score | null;
}

export interface RateCard {
  zone: RateZone;
  baseWeightGrams: number;
  basePaise: number;
  extraPerSlabPaise: number;
  codFlatPaise: number;
  codPercentBps: number;
  rtoPercent: number;
}

export interface CourierDetail extends Courier {
  rateCards: Array<RateCard & { id: string }>;
}

export interface QuoteOption {
  courierId: string;
  code: string;
  name: string;
  kind: 'COURIER' | 'HYPERLOCAL';
  zone: RateZone;
  available: boolean;
  reason: string | null;
  tatDays: number;
  freightPaise: number | null;
  codChargePaise: number | null;
  totalPaise: number | null;
  score: Score | null;
}

export interface Quote {
  zone: RateZone;
  from: string | null;
  to: string;
  city: string | null;
  options: QuoteOption[];
}

export type CodStatus = 'NONE' | 'PENDING' | 'COLLECTED' | 'REMITTED';

export interface ShipmentRow {
  id: string;
  paymentMode: 'PREPAID' | 'COD';
  codStatus: CodStatus;
  codCollectedAt: string | null;
  codRemittedAt: string | null;
  codRemittanceRef: string | null;
  shipmentNumber: string;
  direction: 'FORWARD' | 'REVERSE';
  mode: 'COURIER' | 'HYPERLOCAL';
  status: ShipmentStatus;
  awb: string | null;
  sourceType: 'ORDER' | 'PO' | 'RETURN' | 'MCF';
  sourceNumber: string;
  shipTo: string | null;
  toPincode: string | null;
  toCity: string | null;
  contactPhone: string | null;
  packages: number;
  weightGrams: number | null;
  valuePaise: number;
  codPaise: number;
  freightPaise: number | null;
  ewayBill: string | null;
  ewayClosedAt: string | null;
  attempts: number;
  failureReason: string | null;
  nextAttemptOn: string | null;
  expectedBy: string | null;
  pickedUpAt: string | null;
  deliveredAt: string | null;
  lastEventAt: string | null;
  createdAt: string;
  courier: { code: string; name: string } | null;
  riderName: string | null;
  trackingUrl: string | null;
  otpSent: boolean;
  late: boolean;
  stale: boolean;
}

export interface TrackingEvent {
  id: string;
  status: ShipmentStatus;
  note: string | null;
  location: string | null;
  source: 'WEBHOOK' | 'STAFF' | 'RIDER' | 'SYSTEM';
  actorName: string | null;
  occurredAt: string;
}

export interface ShipmentDetail extends Omit<ShipmentRow, 'courier' | 'riderName' | 'late' | 'stale'> {
  courier: { id: string; code: string; name: string; kind: string; trackingUrl: string | null } | null;
  rider: { id: string; name: string; mobile: string } | null;
  manifest: { id: string; manifestNumber: string; status: 'OPEN' | 'HANDED_OVER' } | null;
  warehouse: { id: string; code: string; name: string };
  events: TrackingEvent[];
  pickList: { id: string; pickNumber: string; packages: Array<{ sscc: string; kind: string; units: number }> } | null;
  returnId: string | null;
  podName: string | null;
  hasPod: boolean;
  rtoAt: string | null;
  allowed: ShipmentStatus[];
}

export interface ManifestRow {
  id: string;
  manifestNumber: string;
  status: 'OPEN' | 'HANDED_OVER';
  courier: { name: string; code: string };
  shipments: number;
  handedTo: string | null;
  handedOverAt: string | null;
  createdByName: string | null;
  createdAt: string;
}

export interface ManifestDetail extends Omit<ManifestRow, 'shipments'> {
  courierId: string;
  vehicleNumber: string | null;
  warehouse: { code: string; name: string; address: string | null; city: string | null; pincode: string | null } | null;
  shipments: Array<{
    id: string;
    shipmentNumber: string;
    awb: string | null;
    sourceNumber: string;
    shipTo: string | null;
    toPincode: string | null;
    packages: number;
    weightGrams: number | null;
    codPaise: number;
    valuePaise: number;
    ewayBill: string | null;
    status: ShipmentStatus;
  }>;
}

export interface Rider {
  id: string;
  name: string;
  mobile: string;
  warehouseId: string | null;
  vehicle: string | null;
  active: boolean;
  online: boolean;
  lastLat: number | null;
  lastLng: number | null;
  lastSeenAt: string | null;
  loginEmail: string | null;
  activeTrips: number;
  deliveredToday: number;
}

export interface TripCard extends Omit<ShipmentRow, 'courier' | 'trackingUrl' | 'late' | 'stale'> {
  hasPod: boolean;
}

export interface Board {
  ready: TripCard[];
  assigned: TripCard[];
  onTheWay: TripCard[];
  failed: TripCard[];
  deliveredToday: TripCard[];
  riders: Rider[];
}

export interface LatLng {
  lat: number;
  lng: number;
}

export interface RiderMap {
  riders: Array<{ id: string; name: string; online: boolean; lastSeenAt: string | null; activeTrips: number; position: LatLng | null }>;
  trips: Array<{
    id: string;
    shipmentNumber: string;
    status: ShipmentStatus;
    riderId: string | null;
    toPincode: string | null;
    shipTo: string | null;
    direction: 'FORWARD' | 'REVERSE';
    position: LatLng | null;
  }>;
  warehouses: Array<{ id: string; code: string; position: LatLng | null }>;
}

export type ReturnStage = 'pickup' | 'in_transit' | 'inspect' | 'done';

export interface ReturnRow {
  id: string;
  returnNumber: string;
  status: string;
  stage: ReturnStage;
  reason: string;
  requestedAt: string;
  pickupScheduledFor: string | null;
  customer: string;
  place: string;
  subOrderNumber: string;
  units: number;
  refundAmountPaise: number;
  shipment: {
    id: string;
    shipmentNumber: string;
    status: ShipmentStatus;
    mode: 'COURIER' | 'HYPERLOCAL';
    awb: string | null;
    carrier: string | null;
  } | null;
  inspection: { restocked: number; refurbish: number; scrapped: number; createdAt: string } | null;
}

export interface ReturnDetail {
  id: string;
  returnNumber: string;
  status: string;
  stage: ReturnStage | null;
  reasonLabel: string;
  comments: string | null;
  pickupAddress: Record<string, string | null>;
  requestedAt: string;
  refundAmountPaise: number;
  user: { fullName: string };
  subOrder: { id: string; subOrderNumber: string };
  photos: number;
  items: Array<{
    id: string;
    orderItemId: string;
    quantity: number;
    orderItem: { id: string; productId: string | null; productName: string; imageUrl: string };
  }>;
  events: Array<{ id: string; status: string; title: string; note: string | null; occurredAt: string }>;
  shipments: Array<{
    id: string;
    shipmentNumber: string;
    status: ShipmentStatus;
    mode: 'COURIER' | 'HYPERLOCAL';
    awb: string | null;
    courier: { name: string } | null;
    rider: { name: string } | null;
    createdAt: string;
  }>;
  inspection: {
    lines: Array<{ productName: string; quantity: number; outcome: 'RESTOCK' | 'REFURBISH' | 'SCRAP'; binCode: string | null; note: string | null }>;
    restocked: number;
    refurbish: number;
    scrapped: number;
    note: string | null;
    inspectedBy: string | null;
    createdAt: string;
  } | null;
  warehouses: Array<{ id: string; code: string; name: string }>;
}

export interface MyTrips {
  rider: { id: string; name: string; vehicle: string | null; online: boolean; lastSeenAt: string | null };
  trips: Array<
    TripCard & {
      otpRequired: boolean;
      warehouse: { name: string; address: string | null; city: string | null; pincode: string | null };
    }
  >;
  today: { delivered: number; failed: number; codCollectedPaise: number };
}

const put = <T>(path: string, body: unknown) =>
  apiFetch<T>(`/admin/logistics${path}`, { method: 'PUT', body });
const patch = <T>(path: string, body: unknown) =>
  apiFetch<T>(`/admin/logistics${path}`, { method: 'PATCH', body });

export const shippingApi = {
  event: (id: string, body: { status: ShipmentStatus; note?: string; location?: string }) =>
    post<ShipmentDetail>(`/shipments/${id}/events`, body),
  reattempt: (id: string, date: string, note: string) =>
    post<ShipmentDetail>(`/shipments/${id}/reattempt`, { date, note }),
  rto: (id: string, reason: string) => post<ShipmentDetail>(`/shipments/${id}/rto`, { reason }),
  cancel: (id: string, reason: string) => post<ShipmentDetail>(`/shipments/${id}/cancel`, { reason }),
  closeEway: (id: string) => post<ShipmentDetail>(`/shipments/${id}/eway-close`, {}),
  createManifest: (warehouseId: string, courierId: string) =>
    post<ManifestDetail>('/manifests', { warehouseId, courierId }),
  handover: (id: string, handedTo: string, vehicleNumber?: string) =>
    post<ManifestDetail>(`/manifests/${id}/handover`, { handedTo, vehicleNumber }),
  removeFromManifest: (id: string, shipmentId: string) =>
    post<ManifestDetail>(`/manifests/${id}/remove/${shipmentId}`, {}),
  assign: (shipmentIds: string[], riderId: string) =>
    post<{ assigned: number }>('/dispatch/assign', { shipmentIds, riderId }),
  unassign: (shipmentId: string) => post<{ ok: true }>(`/dispatch/unassign/${shipmentId}`, {}),
  createRider: (body: Record<string, unknown>) => post<Rider>('/riders', body),
  updateRider: (id: string, body: Record<string, unknown>) => patch<Rider>(`/riders/${id}`, body),
  createCourier: (body: Record<string, unknown>) => post<CourierDetail>('/couriers', body),
  updateCourier: (id: string, body: Record<string, unknown>) => patch<CourierDetail>(`/couriers/${id}`, body),
  saveRates: (id: string, rates: RateCard[]) => put<CourierDetail>(`/couriers/${id}/rates`, { rates }),
  uploadPincodes: (id: string, csv: string, replace: boolean) =>
    post<{ saved: number; skipped: number; errors: string[] }>(`/couriers/${id}/pincodes`, { csv, replace }),
  rotateSecret: (id: string) => post<{ secret: string; url: string }>(`/couriers/${id}/webhook-secret`, {}),
  quote: (warehouseId: string, pincode: string, weightGrams: number, codPaise = 0) =>
    apiFetch<Quote>(
      `/admin/logistics/couriers/quote?warehouseId=${warehouseId}&pincode=${pincode}&weightGrams=${weightGrams}&codPaise=${codPaise}`,
    ),
  schedulePickup: (id: string, body: Record<string, unknown>) =>
    post<{ shipmentId: string; detail: ReturnDetail }>(`/returns/${id}/pickup`, body),
  inspect: (id: string, body: Record<string, unknown>) => post<ReturnDetail>(`/returns/${id}/inspect`, body),
  tripStatus: (online: boolean, lat?: number, lng?: number) =>
    post<MyTrips>('/trips/me/status', { online, lat, lng }),
  ping: (lat: number, lng: number) => post<{ ok: true }>('/trips/me/location', { lat, lng }),
  tripPickup: (id: string, code: string) => post<MyTrips>(`/trips/${id}/pickup`, { code }),
  tripDeliver: (id: string, form: FormData) => apiUpload<MyTrips>(`/admin/logistics/trips/${id}/deliver`, form),
  tripFail: (id: string, reason: string) => post<MyTrips>(`/trips/${id}/fail`, { reason }),
};

export const SHIPMENT_LABELS: Record<ShipmentStatus, string> = {
  BOOKED: 'Booked',
  MANIFESTED: 'On manifest',
  READY_FOR_RIDER: 'Waiting for rider',
  ASSIGNED: 'Rider assigned',
  PICKED_UP: 'Picked up',
  IN_TRANSIT: 'In transit',
  OUT_FOR_DELIVERY: 'Out for delivery',
  DELIVERED: 'Delivered',
  FAILED_ATTEMPT: 'Failed attempt',
  RTO_INITIATED: 'Returning (RTO)',
  RTO_DELIVERED: 'Returned (RTO)',
  LOST: 'Lost',
  CANCELLED: 'Cancelled',
};

/* Part 3: inventory by product, store stock, badges, Fulfilled by Trustlon, COD */

export type BadgeKey = 'FULFILLED_BY_TRUSTLON' | 'FAST_DELIVERY' | 'COD_AVAILABLE' | 'FRESH_STOCK' | 'VERIFIED_AUTHENTIC';
export type BadgeStatus = 'ACTIVE' | 'NOT_APPLICABLE' | 'EXPIRED';

export const BADGE_LABELS: Record<BadgeKey, string> = {
  FULFILLED_BY_TRUSTLON: 'Fulfilled by Trustlon',
  FAST_DELIVERY: 'Same-day delivery',
  COD_AVAILABLE: 'Cash on delivery',
  FRESH_STOCK: 'Fresh stock',
  VERIFIED_AUTHENTIC: 'Verified authentic',
};

export interface StockProductRow {
  productId: string;
  productName: string;
  brand: string | null;
  seller: string | null;
  sku: string | null;
  tuin: string | null;
  imageUrl: string | null;
  pricePaise: number | null;
  onHand: number;
  available: number;
  atDock: number;
  onHold: number;
  reserved: number;
  demand: number;
  sellable: number;
  storeSellable: number;
  inbound: number;
  nearestExpiry: string | null;
  lots: number;
  received30: number;
  shipped30: number;
  returned30: number;
  daysOfCover: number | null;
  storeStock: number | null;
  syncEnabled: boolean;
  safetyStock: number;
  lastSyncedAt: string | null;
  badges: BadgeKey[];
}

export interface StockTotals {
  products: number;
  onHand: number;
  sellable: number;
  reserved: number;
  onHold: number;
  inbound: number;
  shipped30: number;
  outOfStock: number;
  low: number;
}

export interface BadgeState {
  badge: BadgeKey;
  label?: string;
  rule?: string;
  status: BadgeStatus;
  reason: string;
  validUntil: string | null;
  activatedAt: string | null;
  expiredAt: string | null;
  checkedAt: string | null;
}

export interface StockProductDetail {
  product: {
    id: string;
    name: string;
    slug: string | null;
    stock: number | null;
    imageUrl: string | null;
    pricePaise: number | null;
    codAllowed: boolean;
    brand: string | null;
    seller: string | null;
    selfShip: boolean;
    sku: string | null;
    tuin: string | null;
    category: string | null;
  };
  stock: {
    onHand: number;
    available: number;
    atDock: number;
    onHold: number;
    reserved: number;
    demand: number;
    sellable: number;
    inbound: number;
    nearestExpiry: string | null;
  } | null;
  flow90: { received: number; shipped: number; delivered: number; returned: number; adjusted: number };
  warehouses: Array<{ id: string; code: string; name: string; onHand: number; available: number; onHold: number }>;
  lots: Array<{
    id: string;
    lotCode: string;
    batch: string | null;
    expiryOn: string | null;
    quantity: number;
    status: LotStatus;
    holdReason: string | null;
    bin: { code: string; kind: BinKind };
    warehouse: { id: string; code: string; name: string };
  }>;
  ledger: Array<Movement & { lotCode: string | null }>;
  openPicks: Array<{ id: string; pickNumber: string; status: PickStatus; sourceType: string; sourceNumber: string; quantity: number; pickedQty: number }>;
  sku: { syncEnabled: boolean; safetyStock: number; lastSyncedStock: number | null; lastSyncedAt: string | null } | null;
  badges: BadgeState[];
}

export interface BadgeOverview {
  definitions: Array<{ badge: BadgeKey; label: string; rule: string; active: number; notApplicable: number; expired: number }>;
  items: Array<{ productId: string; productName: string; brand: string | null; seller: string | null; sku: string | null; tuin: string | null; imageUrl: string | null; badges: BadgeState[] }>;
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface CatalogueProduct {
  id: string;
  name: string;
  pricePaise: number;
  sellable: number;
  brand: string | null;
  sku: string | null;
  tuin: string;
}

export type FulfilmentChannel = 'OWN_WEBSITE' | 'AMAZON' | 'FLIPKART' | 'MEESHO' | 'OFFLINE' | 'OTHER';
export type FulfilmentStatus = 'ON_HOLD' | 'PROCESSING' | 'UNFULFILLABLE' | 'SHIPPED' | 'DELIVERED' | 'RETURNED' | 'CANCELLED';

export const CHANNEL_LABELS: Record<FulfilmentChannel, string> = {
  OWN_WEBSITE: 'Own website',
  AMAZON: 'Amazon',
  FLIPKART: 'Flipkart',
  MEESHO: 'Meesho',
  OFFLINE: 'Offline store',
  OTHER: 'Other',
};

export interface FulfilmentRow {
  id: string;
  orderNumber: string;
  organizationId: string;
  brand: string;
  channel: FulfilmentChannel;
  channelOrderRef: string;
  speed: 'STANDARD' | 'EXPEDITED' | 'PRIORITY';
  status: FulfilmentStatus;
  paymentMode: 'PREPAID' | 'COD';
  codPaise: number;
  valuePaise: number;
  feePaise: number;
  warehouseCode: string | null;
  units: number;
  shipToName: string;
  shipToCity: string;
  shipToPincode: string;
  holdReason: string | null;
  createdAt: string;
  shippedAt: string | null;
  deliveredAt: string | null;
  shipment: { id: string; status: ShipmentStatus; awb: string | null } | null;
}

export interface FulfilmentDetail extends Omit<FulfilmentRow, 'brand' | 'warehouseCode' | 'units' | 'shipment'> {
  brand: { id: string; name: string } | null;
  warehouse: { id: string; code: string; name: string } | null;
  shipToPhone: string;
  shipToLine1: string;
  shipToLine2: string | null;
  shipToState: string;
  cancelReason: string | null;
  createdByName: string | null;
  pickList: { id: string; pickNumber: string; status: PickStatus } | null;
  shipment: {
    id: string;
    shipmentNumber: string;
    status: ShipmentStatus;
    awb: string | null;
    freightPaise: number | null;
    codStatus: CodStatus;
    mode: 'COURIER' | 'HYPERLOCAL';
    deliveredAt: string | null;
    courier: { name: string } | null;
    trackingUrl: string | null;
  } | null;
  fees: { orderPaise: number; unitsPaise: number; speedPaise: number; totalPaise: number; shippingPaise: number | null; totalWithShippingPaise: number };
  lines: Array<{ id: string; productId: string; productName: string; quantity: number; unitPricePaise: number; sellable: number }>;
}

export interface CodRow {
  id: string;
  shipmentNumber: string;
  awb: string | null;
  sourceType: string;
  sourceNumber: string;
  shipTo: string | null;
  status: ShipmentStatus;
  mode: 'COURIER' | 'HYPERLOCAL';
  codPaise: number;
  codStatus: CodStatus;
  codCollectedAt: string | null;
  codRemittedAt: string | null;
  codRemittanceRef: string | null;
  deliveredAt: string | null;
  carrier: string;
  ageDays: number | null;
}

export interface CodOverview extends Page<CodRow> {
  summary: {
    toCollect: { count: number; paise: number };
    withCarrier: { count: number; paise: number };
    remitted: { count: number; paise: number };
    prepaid30: { count: number; paise: number };
  };
  byCarrier: Array<{
    courierId: string;
    name: string;
    toCollectCount: number;
    toCollectPaise: number;
    withCarrierCount: number;
    withCarrierPaise: number;
    oldestDays: number | null;
  }>;
}

export const fulfilmentApi = {
  refresh: () => post<{ synced: number; changed: number; badges: number }>('/stock/refresh', {}),
  saveSku: (productId: string, syncEnabled: boolean, safetyStock: number) =>
    patch<StockProductDetail>(`/stock/products/${productId}/sync`, { syncEnabled, safetyStock }),
  saveCodes: (productId: string, sku: string) => patch<StockProductDetail>(`/stock/products/${productId}/codes`, { sku }),
  create: (body: Record<string, unknown>) => post<FulfilmentDetail>('/fulfilment', body),
  importCsv: (organizationId: string, csv: string) =>
    post<{ created: number; orders: string[]; failed: Array<{ ref: string; error: string }> }>('/fulfilment/import', { organizationId, csv }),
  retry: (id: string) => post<FulfilmentDetail>(`/fulfilment/${id}/retry`, {}),
  hold: (id: string, reason: string) => post<FulfilmentDetail>(`/fulfilment/${id}/hold`, { reason }),
  cancel: (id: string, reason: string) => post<FulfilmentDetail>(`/fulfilment/${id}/cancel`, { reason }),
  catalogue: (organizationId: string, q: string, by = 'all') =>
    apiFetch<Array<CatalogueProduct>>(
      `/admin/logistics/fulfilment/catalogue?organizationId=${organizationId}&q=${encodeURIComponent(q)}&by=${by}`,
    ),
  remit: (shipmentIds: string[], reference: string) =>
    post<{ remitted: number; totalPaise: number }>('/cod/remit', { shipmentIds, reference }),
};
