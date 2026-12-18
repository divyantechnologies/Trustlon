/**
 * Development-only sample data for the Platform Super Admin operations pages: serialized units
 * and scans (scan map, suspect scans), a recall, B2B purchase orders and gateway settlements.
 * Uses the brands, partners, products and orders already in the database. Safe to run twice.
 *
 *   npm run admin:demo-ops -w backend
 */
import {
  OrgType,
  PaymentMethod,
  PaymentStatus,
  PrismaClient,
  PurchaseOrderStatus,
  ScanResult,
} from '@prisma/client';

const CITIES = [
  { city: 'New Delhi', state: 'Delhi', lat: 28.6139, lng: 77.209, pincode: '110001' },
  { city: 'Mumbai', state: 'Maharashtra', lat: 19.076, lng: 72.8777, pincode: '400001' },
  { city: 'Jaipur', state: 'Rajasthan', lat: 26.9124, lng: 75.7873, pincode: '302001' },
  { city: 'Bengaluru', state: 'Karnataka', lat: 12.9716, lng: 77.5946, pincode: '560001' },
  { city: 'Lucknow', state: 'Uttar Pradesh', lat: 26.8467, lng: 80.9462, pincode: '226001' },
  { city: 'Moradabad', state: 'Uttar Pradesh', lat: 28.8386, lng: 78.7733, pincode: '244001' },
  { city: 'Kolkata', state: 'West Bengal', lat: 22.5726, lng: 88.3639, pincode: '700001' },
  { city: 'Hyderabad', state: 'Telangana', lat: 17.385, lng: 78.4867, pincode: '500001' },
];

const DAY = 86_400_000;
let seed = 7;
const rand = () => (seed = (seed * 9301 + 49297) % 233280) / 233280;
const pick = <T>(list: readonly T[]) => list[Math.floor(rand() * list.length)];

export async function seedOperations(prisma: PrismaClient) {
  if (await prisma.purchaseOrder.findFirst({ where: { poNumber: { startsWith: 'PO-DEMO' } } }))
    return 'Sample operations data is already there.';

  const brands = await prisma.organization.findMany({
    where: { orgType: OrgType.BRAND, vendorId: { not: null } },
    take: 3,
  });
  const partners = await prisma.organization.findMany({
    where: { orgType: OrgType.PARTNER },
    take: 4,
  });
  if (!brands.length) return 'No brand with a selling account yet: run the main seed first.';

  const notes: string[] = [];
  let unitCount = 0;
  let scanCount = 0;
  for (const brand of brands) {
    const products = await prisma.product.findMany({
      where: { vendorId: brand.vendorId!, deletedAt: null },
      take: 5,
      select: { id: true, name: true, pricePaise: true },
    });
    const key = await prisma.brandSigningKey.findFirst({
      where: { organizationId: brand.id, status: 'ACTIVE' },
    });
    for (let n = 1; n <= 30; n++) {
      const product = products.length ? products[n % products.length] : null;
      const code = `DEMO-${brand.trustlonId}-${String(n).padStart(4, '0')}`;
      const unit = await prisma.serializedUnit.upsert({
        where: { code },
        create: {
          code,
          organizationId: brand.id,
          productId: product?.id ?? null,
          productName: product?.name ?? `${brand.name} product`,
          batch: n <= 10 ? 'B2026-01' : 'B2026-02',
          keyFingerprint: key?.fingerprint ?? null,
        },
        update: {},
      });
      unitCount++;
      const scans = Math.floor(rand() * 3);
      for (let s = 0; s < scans; s++) {
        const place = pick(CITIES);
        await prisma.productScan.create({
          data: {
            code,
            organizationId: brand.id,
            productId: unit.productId,
            result: ScanResult.GENUINE,
            pincode: place.pincode,
            city: place.city,
            state: place.state,
            latitude: place.lat,
            longitude: place.lng,
            deviceHash: `demo-device-${n}-${s}`,
            scannedAt: new Date(
              Date.now() - Math.floor(rand() * 28) * DAY - Math.floor(rand() * DAY),
            ),
          },
        });
        scanCount++;
      }
    }

    // One code that shows up in four cities: looks copied.
    const copied = `DEMO-${brand.trustlonId}-0001`;
    const copiedCities = CITIES.slice(0, 4);
    for (const [i, place] of copiedCities.entries())
      await prisma.productScan.create({
        data: {
          code: copied,
          organizationId: brand.id,
          result: i < 2 ? ScanResult.GENUINE : ScanResult.DUPLICATE,
          pincode: place.pincode,
          city: place.city,
          state: place.state,
          latitude: place.lat,
          longitude: place.lng,
          deviceHash: `demo-copy-${i}`,
          scannedAt: new Date(Date.now() - (4 - i) * DAY),
        },
      });
    scanCount += copiedCities.length;
    await prisma.scanAlert.upsert({
      where: { code_reason: { code: copied, reason: 'MANY_CITIES' } },
      create: {
        code: copied,
        reason: 'MANY_CITIES',
        organizationId: brand.id,
        scanCount: copiedCities.length,
        cityCount: copiedCities.length,
        cities: copiedCities.map((c) => c.city),
        firstScanAt: new Date(Date.now() - 4 * DAY),
        lastScanAt: new Date(Date.now() - DAY),
      },
      update: {},
    });

    // A code the brand never issued.
    const fake = `FAKE-${brand.trustlonId}-9999`;
    const place = CITIES[5];
    for (let i = 0; i < 3; i++)
      await prisma.productScan.create({
        data: {
          code: fake,
          result: ScanResult.UNKNOWN_CODE,
          pincode: place.pincode,
          city: place.city,
          state: place.state,
          latitude: place.lat,
          longitude: place.lng,
          deviceHash: `demo-fake-${i}`,
          scannedAt: new Date(Date.now() - (i + 1) * DAY),
        },
      });
    scanCount += 3;
    await prisma.scanAlert.upsert({
      where: { code_reason: { code: fake, reason: 'UNKNOWN_CODE' } },
      create: {
        code: fake,
        reason: 'UNKNOWN_CODE',
        scanCount: 3,
        cityCount: 1,
        cities: [place.city],
        firstScanAt: new Date(Date.now() - 3 * DAY),
        lastScanAt: new Date(Date.now() - DAY),
      },
      update: {},
    });

    // Purchase orders from partners.
    for (const [i, partner] of partners.entries()) {
      if (!products.length) break;
      const lines = products.slice(0, 2 + (i % 3)).map((p, j) => ({
        productId: p.id,
        name: p.name,
        quantity: 10 * (j + 1),
        unitPricePaise: Math.round(p.pricePaise * 0.7),
      }));
      const statuses = [
        PurchaseOrderStatus.PLACED,
        PurchaseOrderStatus.ACCEPTED,
        PurchaseOrderStatus.DISPATCHED,
        PurchaseOrderStatus.RECEIVED,
      ];
      const status = statuses[(i + brands.indexOf(brand)) % statuses.length];
      const created = new Date(Date.now() - (i + 2) * DAY);
      await prisma.purchaseOrder.create({
        data: {
          poNumber: `PO-DEMO-${brand.trustlonId.slice(3)}-${i + 1}`,
          brandId: brand.id,
          partnerId: partner.id,
          status,
          totalPaise: lines.reduce((t, l) => t + l.quantity * l.unitPricePaise, 0),
          units: lines.reduce((t, l) => t + l.quantity, 0),
          expectedOn: new Date(created.getTime() + 7 * DAY),
          createdAt: created,
          acceptedAt:
            status !== PurchaseOrderStatus.PLACED ? new Date(created.getTime() + DAY) : null,
          dispatchedAt:
            status === PurchaseOrderStatus.DISPATCHED || status === PurchaseOrderStatus.RECEIVED
              ? new Date(created.getTime() + 2 * DAY)
              : null,
          receivedAt:
            status === PurchaseOrderStatus.RECEIVED ? new Date(created.getTime() + 4 * DAY) : null,
          items: {
            create: lines.map((l) => ({
              ...l,
              receivedQuantity: status === PurchaseOrderStatus.RECEIVED ? l.quantity : 0,
            })),
          },
        },
      });
    }

    if (brand === brands[0] && products[0])
      await prisma.recall.create({
        data: {
          recallNumber: `RC-DEMO-${brand.trustlonId.slice(3)}`,
          organizationId: brand.id,
          productId: products[0].id,
          productName: products[0].name,
          batch: 'B2026-01',
          title: 'Faulty charger in batch B2026-01',
          reason:
            'Some chargers in this batch can overheat. Customers should stop using them and return the unit.',
          severity: 'HIGH',
          stopSales: false,
        },
      });
  }
  notes.push(
    `${unitCount} serialized units, ${scanCount} scans, ${partners.length * brands.length} purchase orders`,
  );

  // Gateway settlements for paid online orders: most match, one is short, one is unknown.
  const orders = await prisma.order.findMany({
    where: {
      paymentMethod: { not: PaymentMethod.COD },
      paymentStatus: PaymentStatus.PAID,
      placedAt: { lt: new Date(Date.now() - 2 * DAY) },
    },
    take: 40,
    orderBy: { placedAt: 'desc' },
  });
  for (const [i, o] of orders.entries()) {
    if (i % 7 === 6) continue; // left unsettled
    const paymentId =
      o.razorpayPaymentId ?? o.paymentReference ?? `pay_DEMO${o.orderNumber.replace(/\W/g, '')}`;
    if (!o.razorpayPaymentId && !o.paymentReference)
      await prisma.order.update({ where: { id: o.id }, data: { razorpayPaymentId: paymentId } });
    const amount = o.totalPaise - o.walletUsedPaise - (i === 2 ? 100 : 0);
    const fee = Math.round(amount * 0.02);
    const tax = Math.round(fee * 0.18);
    await prisma.gatewaySettlement.upsert({
      where: { paymentId },
      create: {
        paymentId,
        amountPaise: amount,
        feePaise: fee,
        taxPaise: tax,
        settledPaise: amount - fee - tax,
        utr: `DEMOUTR${String(i).padStart(6, '0')}`,
        settledAt: new Date(o.placedAt.getTime() + 2 * DAY),
        batchName: 'Sample settlement report',
      },
      update: {},
    });
  }
  await prisma.gatewaySettlement.upsert({
    where: { paymentId: 'pay_DEMOUNKNOWN01' },
    create: {
      paymentId: 'pay_DEMOUNKNOWN01',
      amountPaise: 129900,
      feePaise: 2598,
      taxPaise: 468,
      settledPaise: 126834,
      utr: 'DEMOUTR999999',
      settledAt: new Date(Date.now() - 2 * DAY),
      batchName: 'Sample settlement report',
    },
    update: {},
  });
  notes.push(`${orders.length} online orders in the settlement sample`);
  return `Sample operations data ready: ${notes.join('; ')}.`;
}

if (require.main === module) {
  if (process.env.NODE_ENV === 'production') throw new Error('Sample data is development-only');
  const prisma = new PrismaClient();
  seedOperations(prisma)
    .then((message) => process.stdout.write(`${message}\n`))
    .catch((error: unknown) => {
      process.stderr.write(`${error instanceof Error ? error.message : 'Sample data failed'}\n`);
      process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
}
