/**
 * Demo data for self-ship (Module 5): two sellers who pack and ship their own orders, products with
 * SKU and TUIN, and orders in every self-ship stage (new, late, packed, booked, in transit, failed,
 * returning, delivered, cash on delivery collected and remitted, cancelled).
 *
 *   npm run logistics:demo -w backend                    (warehouse demo, then self-ship demo)
 *   npm run logistics:demo -w backend -- you@email.com   (also makes that account the owner of the
 *                                                         two demo sellers, for the seller panel)
 *
 * Safe to run again: sellers and orders are created once; the owner link can be added later.
 * Never run against production.
 */
import {
  CodStatus,
  CourierKind,
  PaymentMethod,
  PaymentStatus,
  Prisma,
  PrismaClient,
  RateZone,
  SelfShipMethod,
  SelfShipStage,
  SubOrderStatus,
  UserRole,
  VendorStatus,
} from '@prisma/client';
import { randomBytes } from 'crypto';

const DAY = 86_400_000;
const HOUR = 3_600_000;
const ago = (hours: number) => new Date(Date.now() - hours * HOUR);
const digits = (n: number) => [...randomBytes(n)].map((b) => String(b % 10)).join('');
const S = SelfShipStage;

const PINS = [
  { pincode: '560034', area: 'Koramangala', city: 'Bengaluru', state: 'Karnataka' },
  { pincode: '400001', area: 'Fort', city: 'Mumbai', state: 'Maharashtra' },
  { pincode: '110001', area: 'Connaught Place', city: 'New Delhi', state: 'Delhi' },
  { pincode: '600001', area: 'George Town', city: 'Chennai', state: 'Tamil Nadu' },
  { pincode: '411001', area: 'Camp', city: 'Pune', state: 'Maharashtra' },
  { pincode: '700001', area: 'BBD Bagh', city: 'Kolkata', state: 'West Bengal' },
  { pincode: '302001', area: 'MI Road', city: 'Jaipur', state: 'Rajasthan' },
  { pincode: '560001', area: 'MG Road', city: 'Bengaluru', state: 'Karnataka' },
];

const CUSTOMERS = [
  { name: 'Riya Sharma', mobile: '9810011111', line1: '14, Barakhamba Road', pincode: '110001' },
  { name: 'Karthik Iyer', mobile: '9840022222', line1: '22, Rajaji Salai', pincode: '600001' },
  { name: 'Neha Kulkarni', mobile: '9822033333', line1: '5, MG Road', pincode: '411001' },
  { name: 'Arjun Sen', mobile: '9830044444', line1: '9, Dalhousie Square', pincode: '700001' },
  { name: 'Pooja Meena', mobile: '9829055555', line1: '31, MI Road', pincode: '302001' },
  { name: 'Rahul Nair', mobile: '9845066666', line1: '18, Brigade Road', pincode: '560001' },
];

const SELLERS = [
  {
    slug: 'demo-home-store',
    displayName: 'Demo Home Store',
    legalName: 'Demo Home Store Private Limited',
    initials: 'DH',
    gstin: '29AABCD1234E1Z5',
    pickupPincode: '560034',
    pickupAddress: '42, 5th Block, 80 Feet Road, Koramangala',
    pickupContactName: 'Suresh Kumar',
    pickupPhone: '9845012345',
    handlingDays: 1,
    method: SelfShipMethod.TRUSTLON_COURIER,
    products: [
      { name: 'Cotton Bath Towel Set (4 pcs)', brand: 'HomeNest', sku: 'HN-TWL-4', price: 89900, mrp: 129900, stock: 34 },
      { name: 'Steel Water Bottle 1 L', brand: 'HomeNest', sku: 'HN-BTL-1L', price: 49900, mrp: 69900, stock: 4 },
      { name: 'Ceramic Coffee Mug Pair', brand: 'ClayCraft', sku: 'CC-MUG-2', price: 39900, mrp: 59900, stock: 0 },
      { name: 'Bamboo Cutting Board', brand: 'GreenLeaf', sku: 'GL-CB-M', price: 59900, mrp: 79900, stock: 21 },
      { name: 'Scented Candle Trio', brand: 'GlowHome', sku: null, price: 69900, mrp: 99900, stock: 12 },
    ],
  },
  {
    slug: 'demo-craft-house',
    displayName: 'Demo Craft House',
    legalName: 'Demo Craft House LLP',
    initials: 'DC',
    gstin: '27AAFFD5678K1Z2',
    pickupPincode: '400001',
    pickupAddress: 'Shop 7, Kala Ghoda Lane, Fort',
    pickupContactName: 'Meera Joshi',
    pickupPhone: '9820098765',
    handlingDays: 2,
    method: SelfShipMethod.OWN_COURIER,
    products: [
      { name: 'Handwoven Jute Basket', brand: 'Kala Ghoda Crafts', sku: 'KGC-JB-01', price: 74900, mrp: 99900, stock: 9 },
      { name: 'Block Print Table Runner', brand: 'Kala Ghoda Crafts', sku: 'KGC-TR-02', price: 54900, mrp: 79900, stock: 15 },
      { name: 'Brass Diya Set', brand: 'Kala Ghoda Crafts', sku: 'KGC-DY-03', price: 99900, mrp: 149900, stock: 6 },
    ],
  },
];

type Plan = {
  seller: 0 | 1;
  stage: SelfShipStage;
  placedHoursAgo: number;
  cod?: boolean;
  items: Array<[number, number]>; // [product index, quantity]
  customer: number;
  lateAccept?: boolean;
  lateDispatch?: boolean;
  lastTrackingHoursAgo?: number;
  deliveredHoursAgo?: number;
  codRemitted?: boolean;
  cancelReason?: string;
  failure?: string;
  courier?: string;
  awb?: string;
};

const PLANS: Plan[] = [
  // Demo Home Store: Trustlon courier
  { seller: 0, stage: S.NEW, placedHoursAgo: 2, items: [[0, 1]], customer: 0 },
  { seller: 0, stage: S.NEW, placedHoursAgo: 30, cod: true, items: [[3, 1], [1, 2]], customer: 1 },
  { seller: 0, stage: S.ACCEPTED, placedHoursAgo: 9, items: [[4, 1]], customer: 2 },
  { seller: 0, stage: S.ACCEPTED, placedHoursAgo: 75, cod: true, items: [[0, 2]], customer: 3 },
  { seller: 0, stage: S.PACKED, placedHoursAgo: 20, cod: true, items: [[3, 1]], customer: 4 },
  { seller: 0, stage: S.PICKUP_SCHEDULED, placedHoursAgo: 22, items: [[1, 1]], customer: 0 },
  { seller: 0, stage: S.SHIPPED, placedHoursAgo: 70, items: [[0, 1]], customer: 1, lastTrackingHoursAgo: 20 },
  { seller: 0, stage: S.SHIPPED, placedHoursAgo: 190, cod: true, items: [[4, 2]], customer: 2, lastTrackingHoursAgo: 120 },
  { seller: 0, stage: S.OUT_FOR_DELIVERY, placedHoursAgo: 80, cod: true, items: [[3, 1]], customer: 5, lastTrackingHoursAgo: 3 },
  { seller: 0, stage: S.DELIVERED, placedHoursAgo: 150, items: [[0, 1]], customer: 3, deliveredHoursAgo: 60 },
  { seller: 0, stage: S.DELIVERED, placedHoursAgo: 130, cod: true, items: [[1, 1]], customer: 4, deliveredHoursAgo: 40 },
  { seller: 0, stage: S.DELIVERED, placedHoursAgo: 300, cod: true, items: [[3, 2]], customer: 5, deliveredHoursAgo: 220, codRemitted: true },
  { seller: 0, stage: S.FAILED_ATTEMPT, placedHoursAgo: 110, cod: true, items: [[4, 1]], customer: 1, lastTrackingHoursAgo: 10, failure: 'Customer not reachable on phone' },
  { seller: 0, stage: S.RTO_IN_TRANSIT, placedHoursAgo: 240, cod: true, items: [[0, 1]], customer: 2, lastTrackingHoursAgo: 30 },
  { seller: 0, stage: S.CANCELLED, placedHoursAgo: 50, items: [[2, 1]], customer: 0, cancelReason: 'Out of stock' },
  // Demo Craft House: own courier, slower and with more problems
  { seller: 1, stage: S.NEW, placedHoursAgo: 5, cod: true, items: [[0, 1]], customer: 3 },
  { seller: 1, stage: S.PACKED, placedHoursAgo: 60, items: [[1, 2]], customer: 4, lateDispatch: true },
  { seller: 1, stage: S.SHIPPED, placedHoursAgo: 90, items: [[2, 1]], customer: 5, lastTrackingHoursAgo: 26, courier: 'Blue Dart', awb: `BD${digits(9)}` },
  { seller: 1, stage: S.DELIVERED, placedHoursAgo: 260, cod: true, items: [[0, 1]], customer: 0, deliveredHoursAgo: 40, lateDispatch: true, courier: 'DTDC', awb: `DT${digits(9)}` },
  { seller: 1, stage: S.DELIVERED, placedHoursAgo: 200, items: [[1, 1]], customer: 1, deliveredHoursAgo: 120, courier: 'Blue Dart', awb: `BD${digits(9)}` },
  { seller: 1, stage: S.CANCELLED, placedHoursAgo: 140, items: [[2, 1]], customer: 2, cancelReason: 'Item damaged or failed quality check', lateAccept: true },
  { seller: 1, stage: S.CANCELLED, placedHoursAgo: 100, cod: true, items: [[0, 1]], customer: 3, cancelReason: 'Out of stock' },
];

const SUB_STATUS: Record<SelfShipStage, SubOrderStatus> = {
  NEW: SubOrderStatus.PLACED,
  ACCEPTED: SubOrderStatus.CONFIRMED,
  PACKED: SubOrderStatus.PACKED,
  PICKUP_SCHEDULED: SubOrderStatus.PACKED,
  SHIPPED: SubOrderStatus.SHIPPED,
  OUT_FOR_DELIVERY: SubOrderStatus.OUT_FOR_DELIVERY,
  DELIVERED: SubOrderStatus.DELIVERED,
  FAILED_ATTEMPT: SubOrderStatus.SHIPPED,
  RTO_IN_TRANSIT: SubOrderStatus.SHIPPED,
  RTO_DELIVERED: SubOrderStatus.SHIPPED,
  LOST: SubOrderStatus.SHIPPED,
  CANCELLED: SubOrderStatus.CANCELLED,
};

const ORDER: SelfShipStage[] = [S.NEW, S.ACCEPTED, S.PACKED, S.PICKUP_SCHEDULED, S.SHIPPED, S.OUT_FOR_DELIVERY, S.DELIVERED];
const reached = (stage: SelfShipStage, step: SelfShipStage) => {
  if (stage === S.FAILED_ATTEMPT || stage === S.RTO_IN_TRANSIT) return ORDER.indexOf(step) <= ORDER.indexOf(S.OUT_FOR_DELIVERY);
  return ORDER.indexOf(stage) >= ORDER.indexOf(step);
};

async function courier(prisma: PrismaClient) {
  const existing = await prisma.courierPartner.findFirst({
    where: { active: true, kind: CourierKind.COURIER },
    orderBy: [{ priority: 'asc' }, { name: 'asc' }],
  });
  if (existing) return existing;
  return prisma.courierPartner.create({
    data: {
      code: 'DELHIVERY',
      name: 'Delhivery',
      trackingUrl: 'https://www.delhivery.com/track/package/{awb}',
      rateCards: {
        create: [
          { zone: RateZone.LOCAL, basePaise: 3500, extraPerSlabPaise: 2000, codFlatPaise: 3000, codPercentBps: 150 },
          { zone: RateZone.REGIONAL, basePaise: 4500, extraPerSlabPaise: 2500, codFlatPaise: 3000, codPercentBps: 150 },
          { zone: RateZone.METRO, basePaise: 5500, extraPerSlabPaise: 3500, codFlatPaise: 3500, codPercentBps: 175 },
          { zone: RateZone.NATIONAL, basePaise: 6500, extraPerSlabPaise: 4500, codFlatPaise: 4000, codPercentBps: 200 },
          { zone: RateZone.SPECIAL, basePaise: 9000, extraPerSlabPaise: 6000, codFlatPaise: 5000, codPercentBps: 250 },
        ],
      },
    },
  });
}

async function customer(prisma: PrismaClient) {
  const existing = await prisma.user.findFirst({ where: { role: UserRole.CUSTOMER }, orderBy: { createdAt: 'asc' } });
  if (existing) return existing;
  return prisma.user.create({
    data: {
      fullName: 'Demo Customer',
      mobile: `+9199${digits(8)}`,
      email: `demo.customer.${digits(6)}@example.test`,
      referralCode: `DEMO${digits(6)}`,
      termsAcceptedAt: new Date(),
    },
  });
}

/** Creates the self-ship demo once; links the demo sellers to an owner whenever an email is given. */
export async function seedSelfShip(prisma: PrismaClient, ownerEmail?: string): Promise<string> {
  const messages: string[] = [];
  for (const p of PINS)
    await prisma.pincode.upsert({
      where: { pincode: p.pincode },
      update: {},
      create: { ...p, serviceable: true, codAvailable: true, deliveryDays: 4 },
    });

  const exists = await prisma.vendor.findUnique({ where: { slug: SELLERS[0].slug } });
  if (exists) {
    messages.push('Self-ship demo is already there (Demo Home Store, Demo Craft House).');
  } else {
    const template = await prisma.product.findFirst({
      where: { deletedAt: null },
      select: { imageUrl: true, categoryId: true },
      orderBy: { createdAt: 'asc' },
    });
    const category = template
      ? { id: template.categoryId }
      : await prisma.category.findFirst({ select: { id: true }, orderBy: { name: 'asc' } });
    if (!category) throw new Error('No categories yet: run the main seed first (npm run db:seed)');
    const image = template?.imageUrl ?? 'https://images.unsplash.com/photo-1556909114-f6e7ad7d3136?w=600';
    const partner = await courier(prisma);
    const buyer = await customer(prisma);

    const vendors = [];
    for (const s of SELLERS) {
      const vendor = await prisma.vendor.create({
        data: {
          slug: s.slug,
          displayName: s.displayName,
          legalName: s.legalName,
          initials: s.initials,
          gstin: s.gstin,
          status: VendorStatus.ACTIVE,
          isVerified: true,
          kycApprovedAt: new Date(),
          pickupPincode: s.pickupPincode,
          pickupAddress: s.pickupAddress,
          pickupContactName: s.pickupContactName,
          pickupPhone: s.pickupPhone,
          selfShip: true,
          handlingDays: s.handlingDays,
          acceptWithinHours: 24,
          selfShipMethod: s.method,
          selfShipCod: true,
          tagline: 'Ships from its own store (self-ship demo)',
        },
      });
      const products = [];
      for (const [i, p] of s.products.entries()) {
        products.push(
          await prisma.product.create({
            data: {
              slug: `${s.slug}-${i + 1}-${digits(4)}`,
              vendorId: vendor.id,
              categoryId: category.id,
              name: p.name,
              brand: p.brand,
              sku: p.sku,
              imageUrl: image,
              pricePaise: p.price,
              mrpPaise: p.mrp,
              discountPercent: Math.round(((p.mrp - p.price) / p.mrp) * 100),
              stock: p.stock,
              status: 'LIVE',
              hsnCode: '9403',
              gstRateBps: 1800,
              searchText: `${p.name} ${p.brand} ${s.displayName}`.toLowerCase(),
              approvedAt: new Date(),
            },
          }),
        );
      }
      vendors.push({ vendor, products, plan: s });
    }

    let n = 0;
    for (const plan of PLANS) {
      n++;
      const { vendor, products, plan: s } = vendors[plan.seller];
      const c = CUSTOMERS[plan.customer];
      const pin = PINS.find((p) => p.pincode === c.pincode)!;
      const placed = ago(plan.placedHoursAgo);
      const lines = plan.items.map(([i, qty]) => ({ product: products[i], qty }));
      const items = lines.reduce((t, l) => t + l.product.pricePaise * l.qty, 0);
      const mrp = lines.reduce((t, l) => t + l.product.mrpPaise * l.qty, 0);
      const delivery = items >= 49900 ? 0 : 4000;
      const total = items + delivery;
      const tax = Math.round((items * 18) / 118);
      const orderNumber = `TLSS${digits(10)}`;
      const subStatus = SUB_STATUS[plan.stage];
      const cancelled = plan.stage === S.CANCELLED;
      const delivered = plan.stage === S.DELIVERED;
      const shipped = reached(plan.stage, S.SHIPPED) || plan.stage === S.FAILED_ATTEMPT || plan.stage === S.RTO_IN_TRANSIT;
      const booked = reached(plan.stage, S.PICKUP_SCHEDULED) || shipped;
      const ownCourier = s.method === SelfShipMethod.OWN_COURIER;
      const awb = booked ? plan.awb ?? `${partner.code.slice(0, 3).toUpperCase()}${digits(10)}` : null;
      const courierName = booked ? plan.courier ?? (ownCourier ? 'Blue Dart' : partner.name) : null;
      const acceptBy = new Date(placed.getTime() + 24 * HOUR);
      const dispatchBy = new Date(placed.getTime() + s.handlingDays * DAY + 6 * HOUR);
      const acceptedAt = reached(plan.stage, S.ACCEPTED) || shipped ? new Date(placed.getTime() + (plan.lateAccept ? 28 : 2) * HOUR) : null;
      const packedAt = reached(plan.stage, S.PACKED) || shipped ? new Date(placed.getTime() + 5 * HOUR) : null;
      const shippedAt = shipped
        ? new Date(plan.lateDispatch ? dispatchBy.getTime() + 20 * HOUR : Math.min(dispatchBy.getTime() - 2 * HOUR, placed.getTime() + 12 * HOUR))
        : null;
      const deliveredAt = delivered ? ago(plan.deliveredHoursAgo ?? 24) : null;
      const promisedBy = new Date(dispatchBy.getTime() + 4 * DAY);
      const cod = Boolean(plan.cod);
      const address = {
        name: c.name,
        mobile: c.mobile,
        line1: c.line1,
        line2: c.line1.includes(pin.area) ? undefined : pin.area,
        city: pin.city,
        state: pin.state,
        pincode: pin.pincode,
      };
      const events: Array<{ status: SubOrderStatus; title: string; location?: string; at: Date }> = [
        { status: SubOrderStatus.PLACED, title: 'Order placed', at: placed },
      ];
      if (acceptedAt) events.push({ status: SubOrderStatus.CONFIRMED, title: 'Order confirmed by the seller', at: acceptedAt });
      if (packedAt) events.push({ status: SubOrderStatus.PACKED, title: 'Packed by the seller', at: packedAt });
      if (booked && !ownCourier && !plan.courier)
        events.push({ status: SubOrderStatus.PACKED, title: `Courier booked: ${courierName}`, at: new Date(packedAt!.getTime() + HOUR) });
      if (shippedAt)
        events.push({
          status: SubOrderStatus.SHIPPED,
          title: ownCourier || plan.courier ? `Shipped with ${courierName} (AWB ${awb})` : `Picked up by ${courierName} (AWB ${awb})`,
          at: shippedAt,
        });
      const last = plan.lastTrackingHoursAgo !== undefined ? ago(plan.lastTrackingHoursAgo) : null;
      if (shipped && plan.stage !== S.SHIPPED && plan.stage !== S.DELIVERED && last)
        events.push({ status: SubOrderStatus.SHIPPED, title: 'In transit', location: `${pin.city} hub`, at: new Date(last.getTime() - 8 * HOUR) });
      if (plan.stage === S.SHIPPED && last) events.push({ status: SubOrderStatus.SHIPPED, title: 'In transit', location: 'Bhiwandi hub', at: last });
      if (plan.stage === S.OUT_FOR_DELIVERY) events.push({ status: SubOrderStatus.OUT_FOR_DELIVERY, title: 'Out for delivery', location: pin.area, at: last! });
      if (plan.stage === S.FAILED_ATTEMPT) {
        events.push({ status: SubOrderStatus.OUT_FOR_DELIVERY, title: 'Out for delivery', location: pin.area, at: new Date(last!.getTime() - 4 * HOUR) });
        events.push({ status: SubOrderStatus.SHIPPED, title: `Delivery attempt failed: ${plan.failure}`, location: pin.area, at: last! });
      }
      if (plan.stage === S.RTO_IN_TRANSIT) {
        events.push({ status: SubOrderStatus.SHIPPED, title: 'Delivery attempt failed: Address not found', location: pin.area, at: new Date(last!.getTime() - 30 * HOUR) });
        events.push({ status: SubOrderStatus.SHIPPED, title: 'Could not be delivered; returning to the seller', at: last! });
      }
      if (delivered) {
        events.push({ status: SubOrderStatus.OUT_FOR_DELIVERY, title: 'Out for delivery', location: pin.area, at: new Date(deliveredAt!.getTime() - 5 * HOUR) });
        events.push({ status: SubOrderStatus.DELIVERED, title: `Delivered, received by ${c.name.split(' ')[0]}`, location: pin.area, at: deliveredAt! });
      }
      if (cancelled) events.push({ status: SubOrderStatus.CANCELLED, title: 'Cancelled by the seller', at: new Date(placed.getTime() + 20 * HOUR) });
      const subOrderNumber = `${orderNumber}-1`;

      await prisma.order.create({
        data: {
          orderNumber,
          userId: buyer.id,
          paymentMethod: cod ? PaymentMethod.COD : PaymentMethod.UPI,
          paymentStatus: cod ? (delivered ? PaymentStatus.PAID : PaymentStatus.PENDING) : cancelled ? PaymentStatus.REFUNDED : PaymentStatus.PAID,
          mrpTotalPaise: mrp,
          itemsTotalPaise: items,
          deliveryPaise: delivery,
          taxPaise: tax,
          totalPaise: total,
          shippingAddress: address as Prisma.InputJsonValue,
          placedAt: placed,
          confirmedAt: placed,
          createdAt: placed,
          subOrders: {
            create: {
              vendorId: vendor.id,
              subOrderNumber,
              status: subStatus,
              fulfilledBy: 'SELLER',
              itemsTotalPaise: items,
              deliveryPaise: delivery,
              taxPaise: tax,
              totalPaise: total,
              courierName: shipped || booked ? courierName : null,
              awb,
              shippedAt,
              deliveredAt,
              returnWindowEndsAt: deliveredAt ? new Date(deliveredAt.getTime() + 7 * DAY) : null,
              expectedDeliveryAt: promisedBy,
              invoiceNumber: packedAt ? `INV-${subOrderNumber}` : null,
              invoicedAt: packedAt,
              cancelledAt: cancelled ? new Date(placed.getTime() + 20 * HOUR) : null,
              cancelledBy: cancelled ? 'SELLER' : null,
              cancelReason: plan.cancelReason ?? null,
              refundStatus: cancelled && !cod ? 'PROCESSED' : 'NONE',
              refundPaise: cancelled && !cod ? total : 0,
              createdAt: placed,
              items: {
                create: lines.map((l) => ({
                  productId: l.product.id,
                  productSlug: l.product.slug,
                  productName: l.product.name,
                  brand: l.product.brand,
                  imageUrl: l.product.imageUrl,
                  hsnCode: l.product.hsnCode,
                  gstRateBps: 1800,
                  quantity: l.qty,
                  unitPricePaise: l.product.pricePaise,
                  unitMrpPaise: l.product.mrpPaise,
                  taxablePaise: Math.round((l.product.pricePaise * l.qty * 100) / 118),
                  taxPaise: Math.round((l.product.pricePaise * l.qty * 18) / 118),
                  igstPaise: Math.round((l.product.pricePaise * l.qty * 18) / 118),
                })),
              },
              events: { create: events.map((e) => ({ status: e.status, title: e.title, location: e.location ?? null, occurredAt: e.at })) },
              sellerShipment: {
                create: {
                  vendorId: vendor.id,
                  stage: plan.stage,
                  acceptBy,
                  dispatchBy,
                  acceptedAt,
                  lateAccept: Boolean(plan.lateAccept),
                  packedAt,
                  weightGrams: packedAt ? 650 + n * 37 : null,
                  lengthCm: packedAt ? 30 : null,
                  widthCm: packedAt ? 22 : null,
                  heightCm: packedAt ? 12 : null,
                  method: booked ? (ownCourier || plan.courier ? SelfShipMethod.OWN_COURIER : SelfShipMethod.TRUSTLON_COURIER) : null,
                  courierId: booked && !ownCourier && !plan.courier ? partner.id : null,
                  courierName,
                  awb,
                  trackingUrl: awb && !ownCourier && partner.trackingUrl ? partner.trackingUrl.replace('{awb}', awb) : null,
                  freightPaise: booked && !ownCourier ? 6500 + (cod ? 4000 : 0) : null,
                  pickupOn: plan.stage === S.PICKUP_SCHEDULED ? new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`) : null,
                  shippedAt,
                  lateDispatch: Boolean(plan.lateDispatch),
                  lastTrackingAt: deliveredAt ?? last ?? shippedAt,
                  trackingUpdates: shipped ? Math.max(1, events.length - 4) : 0,
                  attempts: plan.stage === S.FAILED_ATTEMPT || plan.stage === S.RTO_IN_TRANSIT ? 1 : 0,
                  failureReason: plan.failure ?? (plan.stage === S.RTO_IN_TRANSIT ? 'Address not found' : null),
                  deliveredAt,
                  receivedBy: delivered ? c.name.split(' ')[0] : null,
                  promisedBy,
                  rtoAt: plan.stage === S.RTO_IN_TRANSIT ? last : null,
                  paymentMode: cod ? 'COD' : 'PREPAID',
                  codPaise: cod && !cancelled ? total : 0,
                  codStatus: !cod || cancelled ? CodStatus.NONE : delivered ? (plan.codRemitted ? CodStatus.REMITTED : CodStatus.COLLECTED) : CodStatus.PENDING,
                  codCollectedAt: cod && delivered ? deliveredAt : null,
                  codRemittedAt: plan.codRemitted ? new Date(deliveredAt!.getTime() + 3 * DAY) : null,
                  codRemittanceRef: plan.codRemitted ? `UTR${digits(10)}` : null,
                  cancelReason: plan.cancelReason ?? null,
                  cancelledAt: cancelled ? new Date(placed.getTime() + 20 * HOUR) : null,
                  createdAt: placed,
                },
              },
            },
          },
        },
      });
    }
    messages.push(
      `Self-ship demo ready: Demo Home Store (Trustlon courier, Bengaluru) and Demo Craft House (own courier, Mumbai), 8 products with SKU and TUIN, ${PLANS.length} orders in every stage.`,
    );
  }

  if (ownerEmail) {
    const user = await prisma.user.findUnique({ where: { email: ownerEmail.trim().toLowerCase() }, select: { id: true, role: true } });
    if (!user) {
      messages.push(`No account with the email ${ownerEmail}. Sign up on the storefront first, then run this again.`);
    } else {
      await prisma.vendor.updateMany({ where: { slug: { in: SELLERS.map((s) => s.slug) } }, data: { ownerId: user.id } });
      // A customer account becomes a seller owner; staff roles (e.g. Super Admin) stay as they are.
      if (user.role === UserRole.CUSTOMER) await prisma.user.update({ where: { id: user.id }, data: { role: UserRole.VENDOR_OWNER } });
      messages.push(`${ownerEmail} now owns the two demo sellers: sign in to the seller panel › Self-ship with this account.`);
    }
  }
  return messages.join('\n');
}
