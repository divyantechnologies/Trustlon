import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { toPage } from '../../../utils/pagination';
import { localEligibility, LocalRadius } from '../helpers/local-rules';
import { boundingBox } from '../../../utils/geo';
import { PrismaService } from '../../../infrastructure/database/prisma.service';
import { activeVendorWhere, liveProductWhere, productInclude } from '../../catalog/helpers/catalog.queries';
import { ProductsService } from '../../catalog/services/products.service';

import { PincodeService } from '../../location/services/pincode.service';
import { LocalSeller, StoreSummary, toStoreSummary } from '../presenters/store.presenter';
import { StoreProductQueryDto } from '../dto/store-products.dto';

@Injectable()
export class StoresService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pincodes: PincodeService,
    private readonly products: ProductsService,
  ) {}

  /** Verified brand stores picked by Marketing for the home page. */
  async featured(limit = 8): Promise<StoreSummary[]> {
    const vendors = await this.prisma.vendor.findMany({
      where: { ...activeVendorWhere, isFeatured: true, isVerified: true },
      orderBy: [{ featuredOrder: 'asc' }, { trustScore: 'desc' }],
      take: limit,
    });
    return vendors.map(toStoreSummary);
  }

  /** All verified stores, highest Trust Score first. */
  async verified(): Promise<StoreSummary[]> {
    const vendors = await this.prisma.vendor.findMany({
      where: { ...activeVendorWhere, isVerified: true },
      orderBy: [{ trustScore: 'desc' }, { displayName: 'asc' }],
      take: 100,
    });
    return vendors.map(toStoreSummary);
  }

  async bySlug(slug: string, userId?: string) {
    const vendor = await this.prisma.vendor.findFirst({
      where: { ...activeVendorWhere, kycApprovedAt: { not: null }, slug },
      include: {
        storeBanners: { where: { isActive: true }, orderBy: [{ priority: 'asc' }, { createdAt: 'desc' }] },
        storeCollections: {
          where: { isActive: true },
          orderBy: { sortOrder: 'asc' },
          include: {
            products: {
              orderBy: { sortOrder: 'asc' },
              include: { product: { include: productInclude } },
              take: 8,
            },
          },
        },
        _count: { select: { storeFollowers: true } },
      },
    });
    if (!vendor) throw new NotFoundException('Store not found');
    const productCount = await this.prisma.product.count({
      where: { ...liveProductWhere, vendorId: vendor.id },
    });
    const rating = await this.prisma.product.aggregate({
      where: { ...liveProductWhere, vendorId: vendor.id },
      _avg: { ratingAvg: true },
      _sum: { ratingCount: true },
    });
    const following = userId
      ? Boolean(await this.prisma.storeFollow.findUnique({ where: { userId_vendorId: { userId, vendorId: vendor.id } } }))
      : false;
    return {
      ...toStoreSummary(vendor),
      description: vendor.description,
      productCount,
      rating: rating._sum.ratingCount && rating._sum.ratingCount > 0 ? rating._avg.ratingAvg : null,
      ratingCount: rating._sum.ratingCount ?? 0,
      followerCount: vendor._count.storeFollowers,
      isFollowing: following,
      banners: vendor.storeBanners.map((banner) => ({ id: banner.id, title: banner.title, subtitle: banner.subtitle, image: banner.imageUrl, href: banner.href })),
      collections: await Promise.all(vendor.storeCollections.map(async (collection) => ({
        id: collection.id,
        title: collection.title,
        description: collection.description,
        products: await this.products.present(collection.products.map((item) => item.product)),
      }))),
      policies: {
        returnPolicy: 'See our returns policy for eligible products.',
        shippingTime: 'Delivery times are shown at checkout.',
        businessAddress: vendor.pickupAddress,
      },
    };
  }

  async productsForStore(slug: string, query: StoreProductQueryDto) {
    await this.requireStore(slug);
    return this.products.list({
      ...query,
      store: [slug],
      sort: query.sort,
      radiusKm: 10,
    });
  }

  async follow(slug: string, userId: string) {
    const vendor = await this.requireStore(slug);
    await this.prisma.storeFollow.upsert({
      where: { userId_vendorId: { userId, vendorId: vendor.id } },
      create: { userId, vendorId: vendor.id },
      update: {},
    });
    return { following: true, followerCount: await this.prisma.storeFollow.count({ where: { vendorId: vendor.id } }) };
  }

  async unfollow(slug: string, userId: string) {
    const vendor = await this.requireStore(slug);
    await this.prisma.storeFollow.deleteMany({ where: { userId, vendorId: vendor.id } });
    return { following: false, followerCount: await this.prisma.storeFollow.count({ where: { vendorId: vendor.id } }) };
  }

  private async requireStore(slug: string) {
    const vendor = await this.prisma.vendor.findFirst({ where: { ...activeVendorWhere, kycApprovedAt: { not: null }, slug } });
    if (!vendor) throw new NotFoundException('Store not found');
    return vendor;
  }

  /** Both endpoints use exactly the same server-side eligibility rules. */
  private async eligible(pincode: string, radius: LocalRadius) {
    const origin = await this.pincodes.find(pincode);
    if (!origin?.serviceable || origin.latitude == null || origin.longitude == null) {
      return { serviceable: false, sellers: [] };
    }
    const box = boundingBox(origin.latitude, origin.longitude, radius);
    const candidates = await this.prisma.vendor.findMany({
      where: {
        ...activeVendorWhere,
        kycApprovedAt: { not: null },
        sameDayDelivery: true,
        pickupPincode: { not: null },
        OR: [
          {
            pickupLat: { gte: box.minLat, lte: box.maxLat },
            pickupLng: { gte: box.minLng, lte: box.maxLng },
          },
          {
            pickupLat: null,
            pickupLng: null,
            pickup: {
              latitude: { gte: box.minLat, lte: box.maxLat },
              longitude: { gte: box.minLng, lte: box.maxLng },
            },
          },
        ],
      },
      include: { pickup: true },
    });
    const now = new Date();
    const sellers = candidates
      .flatMap((vendor) => {
        const eligible = localEligibility(vendor, origin.latitude!, origin.longitude!, radius, now);
        return eligible ? [{ vendor, ...eligible }] : [];
      })
      .sort((a, b) => a.distanceKm - b.distanceKm || a.vendor.id.localeCompare(b.vendor.id));
    return { serviceable: true, sellers };
  }

  async localSellers(pincode: string, radiusKm: LocalRadius, page = 1, pageSize = 24) {
    const result = await this.eligible(pincode, radiusKm);
    const selected = result.sellers.slice((page - 1) * pageSize, page * pageSize);
    const sellers: LocalSeller[] = await Promise.all(
      selected.map(async ({ vendor, distanceKm, deliveryPromise }) => {
        const rows = await this.prisma.product.findMany({
          where: { ...liveProductWhere, vendorId: vendor.id, stock: { gt: 0 } },
          include: productInclude,
          orderBy: [{ salesCount: 'desc' }, { id: 'asc' }],
          take: 4,
        });
        const products = await this.products.present(rows);
        return {
          ...toStoreSummary(vendor),
          id: vendor.id,
          storeName: vendor.displayName,
          rating: null,
          area: vendor.localArea,
          category: vendor.localCategory,
          pincode: vendor.pickupPincode!,
          pickupPincode: vendor.pickupPincode!,
          distanceKm: Math.round(distanceKm * 10) / 10,
          sameDayDelivery: vendor.sameDayDelivery,
          deliveryPromise,
          topProducts: products.map((p) => ({
            id: p.id,
            slug: p.slug,
            name: p.name,
            image: p.image,
            price: p.pricePaise,
            pricePaise: p.pricePaise,
          })),
        };
      }),
    );
    return {
      ...toPage(sellers, result.sellers.length, page, pageSize),
      sellers,
      pincode,
      radiusKm,
      serviceable: result.serviceable,
    };
  }

  async localProducts(pincode: string, radiusKm: LocalRadius, page = 1, pageSize = 24) {
    const result = await this.eligible(pincode, radiusKm);
    const ids = result.sellers
      .filter((s) => s.deliveryPromise === 'same_day')
      .map((s) => s.vendor.id);
    const where: Prisma.ProductWhereInput = {
      ...liveProductWhere,
      vendorId: { in: ids },
      stock: { gt: 0 },
    };
    const [total, rows] = ids.length
      ? await Promise.all([
          this.prisma.product.count({ where }),
          this.prisma.product.findMany({
            where,
            include: productInclude,
            orderBy: [{ salesCount: 'desc' }, { id: 'asc' }],
            skip: (page - 1) * pageSize,
            take: pageSize,
          }),
        ])
      : ([0, []] as const);
    return {
      ...toPage(await this.products.present([...rows]), total, page, pageSize),
      pincode,
      radiusKm,
      serviceable: result.serviceable,
    };
  }
}
