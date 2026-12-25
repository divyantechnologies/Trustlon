/**
 * Demo data for the Warehouse and Logistics panel (Module 5): a demo warehouse with stock, channel
 * orders (Fulfilled by Trustlon), shipments in every state, cash on delivery and riders.
 * Run: npm run logistics:demo -w backend. Safe to run again: it stops if the demo warehouse exists.
 * Then adds the self-ship demo (seed-self-ship.ts); pass an email to make that account the owner of
 * the demo sellers: npm run logistics:demo -w backend -- you@email.com
 * Never run against production.
 */
import {
  BinKind,
  CodStatus,
  FulfilmentChannel,
  FulfilmentSpeed,
  FulfilmentStatus,
  InboundSource,
  InboundStatus,
  OrgType,
  PickStatus,
  PrismaClient,
  QcStatus,
  ShipmentMode,
  ShipmentStatus,
  StockLotStatus,
} from '@prisma/client';
import { randomBytes } from 'crypto';
import { seedSelfShip } from './seed-self-ship';

const prisma = new PrismaClient();
const DAY = 86_400_000;
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const code = (prefix: string, n = 6) =>
  `${prefix}-${[...randomBytes(n)].map((b) => ALPHABET.charAt(b % ALPHABET.length)).join('')}`;
const ago = (days: number, hours = 0) => new Date(Date.now() - days * DAY - hours * 3_600_000);
const ahead = (days: number) => new Date(Date.now() + days * DAY);
const dateOnly = (d: Date) => new Date(`${d.toISOString().slice(0, 10)}T00:00:00.000Z`);

const PINS = [
  { pincode: '560001', area: 'MG Road', city: 'Bengaluru', state: 'Karnataka', latitude: 12.9757, longitude: 77.6056 },
  { pincode: '560034', area: 'Koramangala', city: 'Bengaluru', state: 'Karnataka', latitude: 12.9352, longitude: 77.6245 },
  { pincode: '560038', area: 'Indiranagar', city: 'Bengaluru', state: 'Karnataka', latitude: 12.9719, longitude: 77.6412 },
  { pincode: '110001', area: 'Connaught Place', city: 'New Delhi', state: 'Delhi', latitude: 28.6315, longitude: 77.2167 },
  { pincode: '400001', area: 'Fort', city: 'Mumbai', state: 'Maharashtra', latitude: 18.9388, longitude: 72.8354 },
  { pincode: '781001', area: 'Panbazar', city: 'Guwahati', state: 'Assam', latitude: 26.1833, longitude: 91.7462 },
];

async function brand() {
  const existing = await prisma.organization.findFirst({
    where: { orgType: OrgType.BRAND, vendorId: { not: null } },
    orderBy: { createdAt: 'asc' },
  });
  if (existing) {
    const n = await prisma.product.count({ where: { vendorId: existing.vendorId!, deletedAt: null } });
    if (n >= 3) return existing;
  }
  // A vendor with enough products becomes the demo brand.
  const vendors = await prisma.product.groupBy({
    by: ['vendorId'],
    where: { deletedAt: null },
    _count: { _all: true },
    orderBy: { _count: { vendorId: 'desc' } },
    take: 1,
  });
  if (!vendors.length) throw new Error('No products yet: run the main seed first (npm run db:seed)');
  const vendorId = vendors[0].vendorId;
  const linked = await prisma.organization.findFirst({ where: { vendorId } });
  if (linked) return linked;
  const vendor = await prisma.vendor.findUnique({ where: { id: vendorId }, select: { displayName: true } });
  const [{ id }] = await prisma.$queryRawUnsafe<Array<{ id: string }>>(
    "SELECT 'TLB' || nextval('organization_trustlon_id_seq')::text AS id",
  );
  return prisma.organization.create({
    data: { name: vendor?.displayName ?? 'Demo Brand', orgType: OrgType.BRAND, vendorId, trustlonId: id, city: 'Bengaluru' },
  });
}

export async function seedLogistics(): Promise<string> {
  if (await prisma.warehouse.findUnique({ where: { code: 'DEMO-BLR' } }))
    return 'Logistics demo data is already there (warehouse DEMO-BLR).';

  for (const p of PINS)
    await prisma.pincode.upsert({
      where: { pincode: p.pincode },
      update: { latitude: p.latitude, longitude: p.longitude },
      create: { ...p, serviceable: true, codAvailable: true, deliveryDays: p.city === 'Bengaluru' ? 1 : 4 },
    });

  const org = await brand();
  const products = await prisma.product.findMany({
    where: { vendorId: org.vendorId!, deletedAt: null },
    select: { id: true, name: true, pricePaise: true },
    orderBy: { name: 'asc' },
    take: 6,
  });
  const name = 'Demo seed';

  // Warehouses and bins
  const blr = await prisma.warehouse.create({
    data: {
      code: 'DEMO-BLR',
      name: 'Bengaluru fulfilment centre',
      organizationId: org.id,
      city: 'Bengaluru',
      pincode: '560001',
      address: 'Plot 12, Peenya Industrial Area',
      bins: {
        create: [
          { code: 'RCV-01', zone: 'RCV', kind: BinKind.RECEIVING },
          { code: 'QRN-01', zone: 'QRN', kind: BinKind.QUARANTINE },
          { code: 'DSP-01', zone: 'DSP', kind: BinKind.DISPATCH },
          ...[1, 2, 3].flatMap((r) =>
            [1, 2].map((l) => ({ code: `A-0${r}-${l}`, zone: 'A', kind: BinKind.STORAGE, capacity: 400 })),
          ),
          { code: 'P-01-1', zone: 'P', kind: BinKind.PICK, capacity: 120 },
        ],
      },
    },
    include: { bins: true },
  });
  const del = await prisma.warehouse.create({
    data: {
      code: 'DEMO-DEL',
      name: 'Delhi fulfilment centre',
      organizationId: org.id,
      city: 'New Delhi',
      pincode: '110001',
      bins: {
        create: [
          { code: 'RCV-01', zone: 'RCV', kind: BinKind.RECEIVING },
          { code: 'QRN-01', zone: 'QRN', kind: BinKind.QUARANTINE },
          { code: 'DSP-01', zone: 'DSP', kind: BinKind.DISPATCH },
          { code: 'A-01-1', zone: 'A', kind: BinKind.STORAGE, capacity: 400 },
          { code: 'A-01-2', zone: 'A', kind: BinKind.STORAGE, capacity: 400 },
        ],
      },
    },
    include: { bins: true },
  });
  const bin = (w: typeof blr, c: string) => w.bins.find((b) => b.code === c)!;

  // Stock: a received and put-away receipt per warehouse, plus one still expected.
  const plan = products.map((p, i) => ({
    p,
    blr: [120, 45, 8, 300, 0, 60][i] ?? 30,
    del: [40, 0, 25, 0, 15, 10][i] ?? 0,
    expiry: [ahead(420), ahead(25), null, ahead(200), ahead(60), null][i] ?? null,
    batch: `B${2612 + i}`,
  }));
  const lots: Record<string, { id: string; lotCode: string; warehouseId: string; binCode: string }[]> = {};
  for (const [w, key] of [
    [blr, 'blr'],
    [del, 'del'],
  ] as const) {
    const receipt = await prisma.inboundReceipt.create({
      data: {
        receiptNumber: code('GRN-DEMO', 4),
        warehouseId: w.id,
        source: InboundSource.FACTORY,
        supplierName: `${org.name} factory`,
        reference: `INV-${key.toUpperCase()}-1042`,
        expectedOn: dateOnly(ago(12)),
        status: InboundStatus.PUT_AWAY,
        receivedAt: ago(11),
        receivedBy: name,
        putAwayAt: ago(11),
        createdByName: name,
      },
    });
    for (const [i, row] of plan.entries()) {
      const qty = row[key];
      if (!qty) continue;
      const storage = w.bins.filter((b) => b.kind === BinKind.STORAGE);
      const b = storage[i % storage.length];
      const lot = await prisma.stockLot.create({
        data: {
          lotCode: code('LOT'),
          warehouseId: w.id,
          binId: b.id,
          productId: row.p.id,
          productName: row.p.name,
          batch: row.batch,
          expiryOn: row.expiry,
          quantity: qty,
          createdAt: ago(11),
        },
      });
      (lots[row.p.id] ??= []).push({ id: lot.id, lotCode: lot.lotCode, warehouseId: w.id, binCode: b.code });
      await prisma.inboundLine.create({
        data: {
          receiptId: receipt.id,
          productId: row.p.id,
          productName: row.p.name,
          batch: row.batch,
          expiryOn: row.expiry,
          expectedQty: qty + (i === 1 ? 5 : 0),
          receivedQty: qty + (i === 1 ? 5 : 0),
          damagedQty: i === 1 ? 5 : 0,
          qcStatus: QcStatus.PASSED,
          lotId: lot.id,
        },
      });
      await prisma.stockMovement.createMany({
        data: [
          { warehouseId: w.id, lotId: lot.id, kind: 'RECEIVE', quantity: qty, toBin: 'RCV-01', reference: receipt.receiptNumber, actorName: name, createdAt: ago(11) },
          { warehouseId: w.id, lotId: lot.id, kind: 'PUTAWAY', quantity: qty, fromBin: 'RCV-01', toBin: b.code, reference: receipt.receiptNumber, actorName: name, createdAt: ago(11) },
        ],
      });
    }
  }
  // A lot on quality hold, and a receipt still on the way.
  if (products[0]) {
    const held = await prisma.stockLot.create({
      data: {
        lotCode: code('LOT'),
        warehouseId: blr.id,
        binId: bin(blr, 'QRN-01').id,
        productId: products[0].id,
        productName: products[0].name,
        batch: 'B2611',
        expiryOn: ahead(300),
        quantity: 12,
        status: StockLotStatus.QUALITY_HOLD,
        holdReason: 'Seal damaged on outer carton; waiting for brand QC',
      },
    });
    await prisma.stockMovement.create({
      data: { warehouseId: blr.id, lotId: held.id, kind: 'HOLD', quantity: 0, note: 'AVAILABLE → QUALITY_HOLD: seal damaged', actorName: name },
    });
  }
  await prisma.inboundReceipt.create({
    data: {
      receiptNumber: code('GRN-DEMO', 4),
      warehouseId: blr.id,
      source: InboundSource.FACTORY,
      supplierName: `${org.name} factory`,
      reference: 'ASN-7781',
      expectedOn: dateOnly(ahead(2)),
      status: InboundStatus.EXPECTED,
      createdByName: name,
      lines: {
        create: products.slice(0, 3).map((p) => ({ productId: p.id, productName: p.name, expectedQty: 100, batch: 'B2701', expiryOn: ahead(500) })),
      },
    },
  });

  // Serial codes on the first product, for the "Verified authentic" badge.
  if (products[0])
    await prisma.serializedUnit.createMany({
      data: [1, 2, 3].map((n) => ({
        code: `DEMO-${randomBytes(6).toString('hex').toUpperCase()}-${n}`,
        organizationId: org.id,
        productId: products[0].id,
        productName: products[0].name,
        batch: 'B2612',
      })),
      skipDuplicates: true,
    });

  // Riders
  const riders = await Promise.all(
    [
      { name: 'Ravi Kumar', mobile: '+919800000101', vehicle: 'Bike KA01 EX 2210', online: true, lastLat: 12.9716, lastLng: 77.6101 },
      { name: 'Sameer Khan', mobile: '+919800000102', vehicle: 'Scooter KA05 MN 8812', online: true, lastLat: 12.9401, lastLng: 77.6189 },
      { name: 'Joseph D', mobile: '+919800000103', vehicle: 'Bike KA03 HB 1190', online: false, lastLat: null, lastLng: null },
    ].map((r) =>
      prisma.rider.upsert({
        where: { mobile: r.mobile },
        update: {},
        create: { ...r, warehouseId: blr.id, lastSeenAt: r.online ? new Date() : ago(1) },
      }),
    ),
  );

  // Couriers and their PIN codes
  const couriers = await prisma.courierPartner.findMany();
  const courier = (c: string) => couriers.find((x) => x.code === c)!;
  await prisma.courierPincode.createMany({
    data: PINS.map((p) => ({
      courierId: courier('DELHIVERY').id,
      pincode: p.pincode,
      prepaid: true,
      cod: p.pincode !== '781001',
      pickup: true,
      tatDays: p.city === 'Bengaluru' ? 1 : p.pincode === '781001' ? 6 : 3,
    })),
    skipDuplicates: true,
  });

  // Channel orders (Fulfilled by Trustlon) in every state, with pick lists and shipments.
  const p = (i: number) => products[i % products.length];
  type Ship = {
    status: ShipmentStatus;
    courier: string;
    mode: ShipmentMode;
    events: Array<[ShipmentStatus, number, string?]>;
    cod?: CodStatus;
    remit?: string;
  };
  const orders: Array<{
    channel: FulfilmentChannel;
    ref: string;
    status: FulfilmentStatus;
    pay: 'PREPAID' | 'COD';
    speed: FulfilmentSpeed;
    to: (typeof PINS)[number];
    customer: string;
    lines: Array<[number, number]>;
    days: number;
    reason?: string;
    ship?: Ship;
  }> = [
    { channel: 'AMAZON', ref: '408-1234567-0012', status: 'PROCESSING', pay: 'PREPAID', speed: 'STANDARD', to: PINS[3], customer: 'Neha Gupta', lines: [[0, 2]], days: 0 },
    { channel: 'OWN_WEBSITE', ref: 'WEB-10293', status: 'PROCESSING', pay: 'COD', speed: 'PRIORITY', to: PINS[1], customer: 'Arjun Rao', lines: [[3, 1], [5, 2]], days: 0 },
    { channel: 'FLIPKART', ref: 'OD3289112233', status: 'UNFULFILLABLE', pay: 'PREPAID', speed: 'STANDARD', to: PINS[4], customer: 'Kiran Shah', lines: [[2, 50]], days: 1, reason: 'Not enough stock: short 17 × ' + (p(2)?.name ?? 'a product') },
    { channel: 'MEESHO', ref: 'MS-77812', status: 'ON_HOLD', pay: 'COD', speed: 'STANDARD', to: PINS[5], customer: 'Bikash Das', lines: [[1, 1]], days: 1, reason: 'Address needs a landmark; customer called back' },
    {
      channel: 'AMAZON', ref: '408-7654321-0045', status: 'SHIPPED', pay: 'PREPAID', speed: 'EXPEDITED', to: PINS[4], customer: 'Priya Menon', lines: [[0, 1], [3, 2]], days: 2,
      ship: { status: 'IN_TRANSIT', courier: 'DELHIVERY', mode: 'COURIER', events: [['BOOKED', 2], ['MANIFESTED', 2], ['PICKED_UP', 1.8, 'Peenya hub'], ['IN_TRANSIT', 1, 'Bhiwandi hub']] },
    },
    {
      channel: 'OWN_WEBSITE', ref: 'WEB-10288', status: 'DELIVERED', pay: 'COD', speed: 'STANDARD', to: PINS[3], customer: 'Rahul Verma', lines: [[3, 1]], days: 5,
      ship: { status: 'DELIVERED', courier: 'DELHIVERY', mode: 'COURIER', cod: 'COLLECTED', events: [['BOOKED', 5], ['PICKED_UP', 4.8], ['IN_TRANSIT', 4], ['OUT_FOR_DELIVERY', 2.2, 'Connaught Place'], ['DELIVERED', 2, 'Connaught Place']] },
    },
    {
      channel: 'FLIPKART', ref: 'OD3289100011', status: 'DELIVERED', pay: 'COD', speed: 'STANDARD', to: PINS[1], customer: 'Divya Nair', lines: [[5, 1]], days: 8,
      ship: { status: 'DELIVERED', courier: 'BLUEDART', mode: 'COURIER', cod: 'REMITTED', remit: 'UTR-BD-552190', events: [['BOOKED', 8], ['PICKED_UP', 7.8], ['OUT_FOR_DELIVERY', 7.1], ['DELIVERED', 7]] },
    },
    {
      channel: 'OWN_WEBSITE', ref: 'WEB-10301', status: 'DELIVERED', pay: 'COD', speed: 'PRIORITY', to: PINS[2], customer: 'Manish Jain', lines: [[0, 1]], days: 0,
      ship: { status: 'DELIVERED', courier: 'TRUSTLON_RIDERS', mode: 'HYPERLOCAL', cod: 'COLLECTED', events: [['READY_FOR_RIDER', 0.3], ['ASSIGNED', 0.25], ['PICKED_UP', 0.2], ['OUT_FOR_DELIVERY', 0.2], ['DELIVERED', 0.1, 'Indiranagar']] },
    },
    {
      channel: 'OWN_WEBSITE', ref: 'WEB-10305', status: 'SHIPPED', pay: 'COD', speed: 'PRIORITY', to: PINS[1], customer: 'Sneha Pillai', lines: [[5, 1]], days: 0,
      ship: { status: 'OUT_FOR_DELIVERY', courier: 'TRUSTLON_RIDERS', mode: 'HYPERLOCAL', cod: 'PENDING', events: [['READY_FOR_RIDER', 0.2], ['ASSIGNED', 0.15], ['PICKED_UP', 0.1], ['OUT_FOR_DELIVERY', 0.1]] },
    },
    {
      channel: 'AMAZON', ref: '408-1111111-0099', status: 'SHIPPED', pay: 'COD', speed: 'STANDARD', to: PINS[4], customer: 'Farhan Ali', lines: [[1, 1]], days: 4,
      ship: { status: 'FAILED_ATTEMPT', courier: 'DELHIVERY', mode: 'COURIER', cod: 'PENDING', events: [['BOOKED', 4], ['PICKED_UP', 3.8], ['IN_TRANSIT', 3], ['OUT_FOR_DELIVERY', 1.2], ['FAILED_ATTEMPT', 1, 'Customer not reachable']] },
    },
    {
      channel: 'MEESHO', ref: 'MS-77701', status: 'RETURNED', pay: 'COD', speed: 'STANDARD', to: PINS[5], customer: 'Ritu Saikia', lines: [[2, 1]], days: 14,
      ship: { status: 'RTO_DELIVERED', courier: 'XPRESSBEES', mode: 'COURIER', cod: 'NONE', events: [['BOOKED', 14], ['PICKED_UP', 13.8], ['FAILED_ATTEMPT', 10, 'Refused at the door'], ['RTO_INITIATED', 9.5], ['RTO_DELIVERED', 6]] },
    },
    { channel: 'OFFLINE', ref: 'STORE-INV-221', status: 'CANCELLED', pay: 'PREPAID', speed: 'STANDARD', to: PINS[0], customer: 'Walk-in store', lines: [[4, 3]], days: 3, reason: 'Store cancelled the order' },
  ];

  let shipments = 0;
  for (const o of orders) {
    const lines = o.lines
      .filter(([i]) => p(i))
      .map(([i, q]) => ({ productId: p(i).id, productName: p(i).name, quantity: q, unitPricePaise: p(i).pricePaise }));
    if (!lines.length) continue;
    const value = lines.reduce((t, l) => t + l.quantity * l.unitPricePaise, 0);
    const units = lines.reduce((t, l) => t + l.quantity, 0);
    const created = ago(o.days, 2);
    const warehouse = o.to.city === 'New Delhi' ? del : blr;
    const order = await prisma.fulfilmentOrder.create({
      data: {
        orderNumber: code('MCF-DEMO', 4),
        organizationId: org.id,
        channel: o.channel,
        channelOrderRef: o.ref,
        speed: o.speed,
        status: o.status,
        paymentMode: o.pay,
        codPaise: o.pay === 'COD' ? value : 0,
        valuePaise: value,
        feePaise: 2_500 + 1_000 * units + ({ STANDARD: 0, EXPEDITED: 3_000, PRIORITY: 6_000 } as const)[o.speed],
        warehouseId: o.status === 'UNFULFILLABLE' ? null : warehouse.id,
        shipToName: o.customer,
        shipToPhone: `+9198${String(10_000_000 + shipments * 7919).slice(0, 8)}`,
        shipToLine1: `${10 + shipments}, ${o.to.area}`,
        shipToCity: o.to.city,
        shipToState: o.to.state,
        shipToPincode: o.to.pincode,
        holdReason: o.reason && o.status !== 'CANCELLED' ? o.reason : null,
        cancelReason: o.status === 'CANCELLED' ? (o.reason ?? null) : null,
        createdByName: name,
        createdAt: created,
        shippedAt: o.ship && o.ship.status !== 'READY_FOR_RIDER' ? ago(o.ship.events[0][1] - 0.1) : null,
        deliveredAt: o.ship?.status === 'DELIVERED' ? ago(o.ship.events[o.ship.events.length - 1][1]) : null,
        lines: { create: lines },
      },
    });
    if (!o.ship) continue;
    const s = o.ship;
    const pick = await prisma.pickList.create({
      data: {
        pickNumber: code('PK-DEMO', 4),
        warehouseId: warehouse.id,
        sourceType: 'MCF',
        sourceId: order.id,
        sourceNumber: order.orderNumber,
        shipTo: `${o.customer}, ${o.to.city}, ${o.to.pincode}`,
        valuePaise: value,
        status: PickStatus.DISPATCHED,
        pickerName: name,
        pickedAt: created,
        packedAt: created,
        dispatchedAt: ago(s.events[0][1]),
        createdAt: created,
        lines: {
          create: lines.map((l) => {
            const lot = lots[l.productId]?.find((x) => x.warehouseId === warehouse.id) ?? lots[l.productId]?.[0];
            return {
              productId: l.productId,
              productName: l.productName,
              lotId: lot?.id ?? null,
              lotCode: lot?.lotCode ?? null,
              binCode: lot?.binCode ?? null,
              quantity: l.quantity,
              pickedQty: l.quantity,
            };
          }),
        },
      },
      include: { lines: true },
    });
    const counter = await prisma.ssccCounter.upsert({
      where: { id: 'default' },
      create: { id: 'default', next: 2n },
      update: { next: { increment: 1n } },
    });
    const body = `08900000${(counter.next - 1n).toString().padStart(9, '0')}`;
    let sum = 0;
    for (let i = 0; i < 17; i++) sum += Number(body.charAt(16 - i)) * (i % 2 === 0 ? 3 : 1);
    await prisma.package.create({
      data: { pickListId: pick.id, sscc: body + String((10 - (sum % 10)) % 10), kind: 'CASE', units, weightGrams: 600 * units },
    });
    for (const l of pick.lines.filter((x) => x.lotId))
      await prisma.stockMovement.createMany({
        data: [
          { warehouseId: warehouse.id, lotId: l.lotId, kind: 'PICK', quantity: -l.pickedQty, fromBin: l.binCode, reference: pick.pickNumber, actorName: name, createdAt: created },
          { warehouseId: warehouse.id, lotId: l.lotId, kind: 'DISPATCH', quantity: l.pickedQty, reference: pick.pickNumber, actorName: name, createdAt: ago(s.events[0][1]) },
        ],
      });
    const c = courier(s.courier);
    const number = code('SH-DEMO', 4);
    const last = s.events[s.events.length - 1];
    const cod = o.pay === 'COD' ? value : 0;
    const rider = s.mode === 'HYPERLOCAL' ? riders[0] : null;
    await prisma.shipment.create({
      data: {
        shipmentNumber: number,
        mode: s.mode,
        status: s.status,
        warehouseId: warehouse.id,
        courierId: c.id,
        awb: s.mode === 'HYPERLOCAL' ? number : `${c.code.slice(0, 3)}${Date.now().toString().slice(-7)}${shipments}`,
        pickListId: pick.id,
        sourceType: 'MCF',
        sourceId: order.id,
        sourceNumber: order.orderNumber,
        shipTo: pick.shipTo,
        toPincode: o.to.pincode,
        toCity: o.to.city,
        contactPhone: order.shipToPhone,
        packages: 1,
        weightGrams: 600 * units,
        valuePaise: value,
        codPaise: cod,
        paymentMode: o.pay,
        codStatus: cod ? (s.cod ?? CodStatus.PENDING) : CodStatus.NONE,
        codCollectedAt: s.cod === 'COLLECTED' || s.cod === 'REMITTED' ? ago(last[1]) : null,
        codRemittedAt: s.cod === 'REMITTED' ? ago(2) : null,
        codRemittanceRef: s.remit ?? null,
        freightPaise: s.mode === 'HYPERLOCAL' ? 4_000 : 6_500 + 2_000 * Math.max(0, units - 1),
        riderId: rider?.id ?? null,
        podName: s.status === 'DELIVERED' ? o.customer : null,
        attempts: s.events.filter((e) => e[0] === 'FAILED_ATTEMPT').length,
        failureReason: s.status === 'FAILED_ATTEMPT' ? last[2] ?? null : null,
        expectedBy: ago(s.events[0][1] - (s.mode === 'HYPERLOCAL' ? 1 : 4)),
        pickedUpAt: ago(s.events.find((e) => e[0] === 'PICKED_UP')?.[1] ?? s.events[0][1]),
        deliveredAt: s.status === 'DELIVERED' ? ago(last[1]) : null,
        rtoAt: s.events.find((e) => e[0] === 'RTO_INITIATED') ? ago(s.events.find((e) => e[0] === 'RTO_INITIATED')![1]) : null,
        lastEventAt: ago(last[1]),
        createdAt: ago(s.events[0][1]),
        events: {
          create: s.events.map(([status, d, note], i) => ({
            status,
            note: i === 0 ? `Booked with ${c.name}` : (note ?? null),
            location: note && !/[a-z] [a-z]/.test(note) ? note : null,
            source: s.mode === 'HYPERLOCAL' && i > 1 ? 'RIDER' : i === 0 ? 'STAFF' : 'WEBHOOK',
            actorName: s.mode === 'HYPERLOCAL' && i > 1 ? rider?.name ?? null : i === 0 ? name : c.name,
            occurredAt: ago(d),
          })),
        },
      },
    });
    shipments++;
  }

  // Products in a warehouse follow it in the store; the API works out stock and badges on start.
  await prisma.fulfilmentSku.createMany({
    data: products.map((x) => ({ productId: x.id, safetyStock: 2 })),
    skipDuplicates: true,
  });

  return `Logistics demo ready for ${org.name}: 2 warehouses, ${products.length} products in stock, ${orders.length} channel orders, ${shipments} shipments, ${riders.length} riders. Restart the API (or press "Refresh stock and badges") to see store stock and badges.`;
}

if (require.main === module) {
  // Optional: an account email that becomes the owner of the self-ship demo sellers.
  const ownerEmail = process.argv.slice(2).find((arg) => arg.includes('@'));
  seedLogistics()
    .then(async (msg) => `${msg}\n${await seedSelfShip(prisma, ownerEmail)}`)
    .then((msg) => console.log(msg))
    .catch((e) => {
      console.error(e);
      process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
}
