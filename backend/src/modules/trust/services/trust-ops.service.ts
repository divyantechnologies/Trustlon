import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { OrgType, Prisma, ProductStatus, RecallStatus, ScanAlertStatus } from '@prisma/client';
import { randomBytes } from 'crypto';
import { PrismaService } from '../../../infrastructure/database/prisma.service';
import { Actor, AuditService } from '../../../common/admin/audit.service';
import { toPage } from '../../../utils/pagination';
import { resolveRange } from '../../../common/dto/admin-shared.dto';
import {
  CloseRecallDto,
  CreateRecallDto,
  RecallQuery,
  ScanAlertQuery,
  ScanAlertUpdateDto,
  ScanMapQuery,
} from '../../platform/dto/operations.dto';

/** Scan map, suspect-scan alerts and recalls (Trust and authenticity). */
@Injectable()
export class TrustOpsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /* Scan map */

  async scanMap(query: ScanMapQuery) {
    const range = resolveRange(query);
    const org = query.organizationId
      ? Prisma.sql`AND s.organization_id = ${query.organizationId}::uuid`
      : Prisma.empty;
    const [places, days, results] = await Promise.all([
      this.prisma.$queryRaw<
        Array<{
          city: string | null;
          state: string | null;
          lat: number | null;
          lng: number | null;
          scans: number;
          suspect: number;
        }>
      >`
        SELECT s.city, MAX(s.state) AS state, AVG(s.latitude) AS lat, AVG(s.longitude) AS lng,
               COUNT(*)::int AS scans,
               COUNT(*) FILTER (WHERE s.result <> 'GENUINE')::int AS suspect
        FROM product_scans s
        WHERE s.scanned_at >= ${range.start} AND s.scanned_at < ${range.end} ${org}
        GROUP BY s.city
        ORDER BY scans DESC
        LIMIT 300`,
      this.prisma.$queryRaw<Array<{ day: string; scans: number; suspect: number }>>`
        SELECT to_char(((s.scanned_at AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Kolkata'), 'YYYY-MM-DD') AS day,
               COUNT(*)::int AS scans,
               COUNT(*) FILTER (WHERE s.result <> 'GENUINE')::int AS suspect
        FROM product_scans s
        WHERE s.scanned_at >= ${range.start} AND s.scanned_at < ${range.end} ${org}
        GROUP BY 1 ORDER BY 1`,
      this.prisma.$queryRaw<Array<{ result: string; scans: number }>>`
        SELECT s.result::text AS result, COUNT(*)::int AS scans
        FROM product_scans s
        WHERE s.scanned_at >= ${range.start} AND s.scanned_at < ${range.end} ${org}
        GROUP BY 1`,
    ]);
    const total = results.reduce((t, r) => t + r.scans, 0);
    const genuine = results.find((r) => r.result === 'GENUINE')?.scans ?? 0;
    return {
      range: { from: range.from, to: range.to },
      total,
      genuine,
      suspect: total - genuine,
      byResult: results,
      places: places.map((p) => ({
        city: p.city ?? 'Unknown place',
        state: p.state,
        latitude: p.lat === null ? null : Number(p.lat),
        longitude: p.lng === null ? null : Number(p.lng),
        scans: p.scans,
        suspect: p.suspect,
      })),
      days,
    };
  }

  /* Suspect-scan alerts */

  async alerts(query: ScanAlertQuery) {
    const q = query.q?.trim().toUpperCase();
    const where: Prisma.ScanAlertWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      ...(query.reason ? { reason: query.reason } : {}),
      ...(q
        ? {
            OR: [
              { code: { contains: q } },
              { organization: { trustlonId: q.replace(/[\s-]/g, '') } },
            ],
          }
        : {}),
    };
    const [rows, total, open] = await Promise.all([
      this.prisma.scanAlert.findMany({
        where,
        orderBy: [{ status: 'asc' }, { lastScanAt: 'desc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        include: { organization: { select: { id: true, name: true, trustlonId: true } } },
      }),
      this.prisma.scanAlert.count({ where }),
      this.prisma.scanAlert.count({ where: { status: { not: ScanAlertStatus.CLOSED } } }),
    ]);
    return { ...toPage(rows, total, query.page, query.pageSize), open };
  }

  async updateAlert(id: string, dto: ScanAlertUpdateDto, actor: Actor) {
    const alert = await this.prisma.scanAlert.findUnique({ where: { id } });
    if (!alert) throw new NotFoundException('Alert not found');
    if (dto.status === ScanAlertStatus.CLOSED && !dto.note?.trim())
      throw new BadRequestException('Add what you found before closing the alert');
    const updated = await this.prisma.scanAlert.update({
      where: { id },
      data: {
        status: dto.status,
        note: dto.note ?? alert.note,
        handledById: actor.id,
        handledAt: new Date(),
      },
    });
    await this.audit.log(actor, {
      action: 'scan_alert.update',
      entity: 'scan_alert',
      entityId: id,
      summary: `${alert.code}: ${alert.reason}`,
      reason: dto.note,
      before: { status: alert.status },
      after: { status: dto.status },
    });
    return updated;
  }

  /* Recalls */

  async recalls(query: RecallQuery) {
    const q = query.q?.trim();
    const where: Prisma.RecallWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      ...(q
        ? {
            OR: [
              { recallNumber: { contains: q.toUpperCase() } },
              { title: { contains: q, mode: 'insensitive' } },
              { productName: { contains: q, mode: 'insensitive' } },
              { organization: { trustlonId: q.replace(/[\s-]/g, '').toUpperCase() } },
            ],
          }
        : {}),
    };
    const [rows, total, active] = await Promise.all([
      this.prisma.recall.findMany({
        where,
        orderBy: [{ status: 'asc' }, { startedAt: 'desc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        include: { organization: { select: { id: true, name: true, trustlonId: true } } },
      }),
      this.prisma.recall.count({ where }),
      this.prisma.recall.count({ where: { status: RecallStatus.ACTIVE } }),
    ]);
    // Units covered and how many of them customers have scanned since the recall.
    const items = await Promise.all(
      rows.map(async (r) => {
        const unitWhere: Prisma.SerializedUnitWhereInput = r.productId
          ? { productId: r.productId, ...(r.batch ? { batch: r.batch } : {}) }
          : { id: '00000000-0000-0000-0000-000000000000' };
        const [units, scannedSince] = await Promise.all([
          this.prisma.serializedUnit.count({ where: unitWhere }),
          r.productId
            ? this.prisma.productScan.count({
                where: { productId: r.productId, scannedAt: { gte: r.startedAt } },
              })
            : 0,
        ]);
        return { ...r, units, scannedSince };
      }),
    );
    return { ...toPage(items, total, query.page, query.pageSize), active };
  }

  /** Products of a brand, for the recall form. */
  async brandProducts(organizationId: string) {
    const org = await this.prisma.organization.findUnique({
      where: { id: organizationId },
      select: { vendorId: true },
    });
    if (!org) throw new NotFoundException('Organization not found');
    if (!org.vendorId) return { items: [] };
    const items = await this.prisma.product.findMany({
      where: { vendorId: org.vendorId, deletedAt: null },
      orderBy: { name: 'asc' },
      take: 500,
      select: { id: true, name: true, status: true },
    });
    return { items };
  }

  async createRecall(dto: CreateRecallDto, actor: Actor) {
    const org = await this.prisma.organization.findUnique({ where: { id: dto.organizationId } });
    if (!org || org.orgType !== OrgType.BRAND) throw new BadRequestException('Choose a brand');
    const product = dto.productId
      ? await this.prisma.product.findFirst({
          where: { id: dto.productId, vendorId: org.vendorId ?? undefined, deletedAt: null },
          select: { id: true, name: true, status: true },
        })
      : null;
    if (dto.productId && !product)
      throw new BadRequestException('That product isn’t one of this brand’s');
    const recallNumber = `RC${new Date().toISOString().slice(2, 7).replace('-', '')}-${randomBytes(
      3,
    )
      .toString('hex')
      .toUpperCase()}`;
    const recall = await this.prisma.$transaction(async (tx) => {
      const pause = dto.stopSales && product?.status === ProductStatus.LIVE;
      if (pause && product)
        await tx.product.update({
          where: { id: product.id },
          data: { status: ProductStatus.INACTIVE },
        });
      const created = await tx.recall.create({
        data: {
          recallNumber,
          organizationId: org.id,
          productId: product?.id ?? null,
          productName: product?.name ?? null,
          batch: dto.batch || null,
          title: dto.title,
          reason: dto.reason,
          severity: dto.severity,
          stopSales: dto.stopSales,
          pausedProduct: Boolean(pause),
          createdById: actor.id,
        },
      });
      await this.audit.log(
        actor,
        {
          action: 'recall.create',
          entity: 'recall',
          entityId: created.id,
          summary: `${recallNumber}: ${org.name} – ${dto.title}`,
          reason: dto.reason,
          after: {
            productId: product?.id ?? null,
            batch: dto.batch ?? null,
            stopSales: dto.stopSales,
          },
        },
        tx,
      );
      return created;
    });
    return recall;
  }

  async closeRecall(id: string, dto: CloseRecallDto, actor: Actor) {
    const recall = await this.prisma.recall.findUnique({ where: { id } });
    if (!recall) throw new NotFoundException('Recall not found');
    if (recall.status === RecallStatus.CLOSED)
      throw new ConflictException('This recall is already closed');
    await this.prisma.$transaction(async (tx) => {
      // Put the product back on sale only if the recall took it off and nothing else changed it.
      if (recall.pausedProduct && recall.productId)
        await tx.product.updateMany({
          where: { id: recall.productId, status: ProductStatus.INACTIVE },
          data: { status: ProductStatus.LIVE },
        });
      await tx.recall.update({
        where: { id },
        data: { status: RecallStatus.CLOSED, closedAt: new Date(), closeNote: dto.note },
      });
      await this.audit.log(
        actor,
        {
          action: 'recall.close',
          entity: 'recall',
          entityId: id,
          summary: recall.recallNumber,
          reason: dto.note,
        },
        tx,
      );
    });
    return { closed: true };
  }
}
