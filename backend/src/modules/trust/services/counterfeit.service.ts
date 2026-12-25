import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  CounterfeitDecision,
  CounterfeitSource,
  CounterfeitStatus,
  Prisma,
  ProductStatus,
  ReportReason,
  ReportStatus,
  ReportTarget,
  ScanAlertStatus,
} from '@prisma/client';
import { randomBytes, randomUUID } from 'crypto';
import { PrismaService } from '../../../infrastructure/database/prisma.service';
import { Actor, AuditService } from '../../../common/admin/audit.service';
import { toPage } from '../../../utils/pagination';
import { detectImageType, FileStorage } from '../../../infrastructure/storage/file-storage';
import {
  CounterfeitDecideDto,
  CounterfeitNoteDto,
  CounterfeitQuery,
  CounterfeitRouteDto,
  CreateCounterfeitCaseDto,
} from '../../support/dto/admin-support-ops.dto';
import { maskMobile } from '../../support/services/support-ops.service';
import { maskEmail } from '../../support/services/tools.service';

export interface UploadedPhoto {
  buffer: Buffer;
  size: number;
}

const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const MAX_PHOTOS_PER_CASE = 10;

const caseNumber = () =>
  `CF${new Date().toISOString().slice(2, 10).replace(/-/g, '')}${randomBytes(2).toString('hex').toUpperCase()}`;

/** "+91 98•••••21" or "pr•••@gmail.com"; anything else is shortened. */
const maskContact = (value: string | null) =>
  !value ? null : value.includes('@') ? maskEmail(value) : maskMobile(value);

/**
 * Counterfeit intake (panel design page 7): suspected fakes reported from the verify page, raised
 * by scan alerts or reported against a listing. Support collects evidence and the scan history,
 * routes the case to the brand's protection team, and records the decision.
 */
@Injectable()
export class CounterfeitService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly storage: FileStorage,
  ) {}

  /* Intake */

  /** Brand and product behind a printed code, when the code is ours. */
  private async unit(code: string | undefined | null) {
    if (!code) return null;
    return this.prisma.serializedUnit.findUnique({
      where: { code },
      select: {
        organizationId: true,
        productId: true,
        productName: true,
        organization: { select: { name: true } },
      },
    });
  }

  private async store(caseId: string, photos: UploadedPhoto[], addedBy: 'CUSTOMER' | 'STAFF', author: string | null) {
    for (const file of photos) {
      if (!file?.buffer?.length) continue;
      const type = detectImageType(file.buffer);
      if (!type) throw new BadRequestException({ message: 'Photos must be JPG, PNG or WebP', field: 'photos' });
      if (file.size > MAX_PHOTO_BYTES)
        throw new BadRequestException({ message: 'Each photo must be 5 MB or smaller', field: 'photos' });
      const id = randomUUID();
      const key = `counterfeit/${caseId}/${id}.${type.extension}`;
      await this.storage.put(key, file.buffer);
      await this.prisma.counterfeitEvidence.create({
        data: { id, caseId, kind: 'PHOTO', storageKey: key, contentType: type.contentType, addedBy, authorName: author },
      });
    }
  }

  /** From the storefront verify page. Works signed in or not. */
  async reportFromVerifyPage(
    dto: CreateCounterfeitCaseDto & { name?: string; contact?: string },
    photos: UploadedPhoto[],
    userId: string | null,
  ) {
    if (photos.length > 3) throw new BadRequestException({ message: 'Add up to 3 photos', field: 'photos' });
    const unit = await this.unit(dto.code);
    const user = userId
      ? await this.prisma.user.findUnique({
          where: { id: userId },
          select: { fullName: true, mobile: true, email: true },
        })
      : null;
    if (!user && !dto.contact?.trim())
      throw new BadRequestException({ message: 'Add a mobile number or email so we can reach you', field: 'contact' });
    const order =
      userId && dto.orderNumber
        ? await this.prisma.order.findFirst({
            where: { orderNumber: dto.orderNumber.toUpperCase(), userId },
            select: { subOrders: { select: { vendor: { select: { id: true, displayName: true } } }, take: 1 } },
          })
        : null;
    const vendor = order?.subOrders[0]?.vendor ?? null;
    const created = await this.prisma.counterfeitCase.create({
      data: {
        caseNumber: caseNumber(),
        source: CounterfeitSource.VERIFY_PAGE,
        code: dto.code ?? null,
        organizationId: unit?.organizationId ?? null,
        brandName: unit?.organization.name.slice(0, 160) ?? null,
        productId: unit?.productId ?? null,
        productName: unit?.productName ?? null,
        vendorId: vendor?.id ?? null,
        vendorName: vendor?.displayName.slice(0, 120) ?? null,
        purchasedFrom: dto.purchasedFrom ?? (dto.orderNumber ? `Trustlon order ${dto.orderNumber.toUpperCase()}` : null),
        description: dto.description,
        reporterName: (user?.fullName ?? dto.name?.trim() ?? null)?.slice(0, 100) || null,
        reporterContact: (user?.mobile ?? user?.email ?? dto.contact?.trim() ?? null)?.slice(0, 120) || null,
        userId,
      },
    });
    await this.store(created.id, photos, 'CUSTOMER', created.reporterName);
    return { caseNumber: created.caseNumber };
  }

  /** Opens cases for new scan alerts and counterfeit reports, once each. */
  private async sync() {
    const [alerts, reports] = await Promise.all([
      this.prisma.scanAlert.findMany({
        where: { status: ScanAlertStatus.OPEN },
        orderBy: { lastScanAt: 'desc' },
        take: 200,
      }),
      this.prisma.contentReport.findMany({
        where: { status: ReportStatus.OPEN, reason: ReportReason.COUNTERFEIT },
        take: 200,
      }),
    ]);
    const linked = await this.prisma.counterfeitCase.findMany({
      where: {
        OR: [
          { scanAlertId: { in: alerts.map((a) => a.id) } },
          { reportId: { in: reports.map((r) => r.id) } },
        ],
      },
      select: { scanAlertId: true, reportId: true },
    });
    const hasAlert = new Set(linked.map((l) => l.scanAlertId));
    const hasReport = new Set(linked.map((l) => l.reportId));
    const reasonText: Record<string, string> = {
      MANY_SCANS: 'Scanned by many different devices',
      MANY_CITIES: 'Scanned in several cities',
      UNKNOWN_CODE: 'Code not issued by any brand',
      RECALLED_UNIT: 'Recalled unit is still being scanned',
      REVOKED_KEY: 'Code signed with a revoked brand key',
    };
    for (const a of alerts.filter((x) => !hasAlert.has(x.id))) {
      const unit = await this.unit(a.code);
      await this.prisma.counterfeitCase
        .create({
          data: {
            caseNumber: caseNumber(),
            source: CounterfeitSource.SCAN_ALERT,
            code: a.code,
            organizationId: a.organizationId ?? unit?.organizationId ?? null,
            brandName: unit?.organization.name.slice(0, 160) ?? null,
            productId: a.productId ?? unit?.productId ?? null,
            productName: unit?.productName ?? null,
            description: `${reasonText[a.reason] ?? a.reason}: ${a.scanCount} scans in ${a.cityCount} ${a.cityCount === 1 ? 'city' : 'cities'}${a.cities.length ? ` (${a.cities.slice(0, 5).join(', ')})` : ''}.`.slice(0, 1000),
            scanAlertId: a.id,
          },
        })
        .catch(() => undefined); // another request opened it first
    }
    for (const r of reports.filter((x) => !hasReport.has(x.id))) {
      const product =
        r.targetType === ReportTarget.PRODUCT
          ? await this.prisma.product.findUnique({
              where: { id: r.targetId },
              select: { id: true, name: true, vendor: { select: { id: true, displayName: true } } },
            })
          : null;
      const vendor =
        product?.vendor ??
        (r.targetType === ReportTarget.VENDOR
          ? await this.prisma.vendor.findUnique({
              where: { id: r.targetId },
              select: { id: true, displayName: true },
            })
          : null);
      await this.prisma.counterfeitCase
        .create({
          data: {
            caseNumber: caseNumber(),
            source: CounterfeitSource.REPORT,
            productId: product?.id ?? null,
            productName: product?.name ?? null,
            vendorId: vendor?.id ?? null,
            vendorName: vendor?.displayName.slice(0, 120) ?? null,
            description: (r.details || 'Reported as counterfeit').slice(0, 1000),
            userId: r.reporterId,
            reportId: r.id,
          },
        })
        .catch(() => undefined);
    }
  }

  async createByStaff(dto: CreateCounterfeitCaseDto, actor: Actor) {
    const unit = await this.unit(dto.code);
    const order = dto.orderNumber
      ? await this.prisma.order.findUnique({
          where: { orderNumber: dto.orderNumber.toUpperCase() },
          select: { userId: true, subOrders: { select: { vendor: { select: { id: true, displayName: true } } }, take: 1 } },
        })
      : null;
    if (dto.orderNumber && !order)
      throw new BadRequestException({ message: 'No order with that number', field: 'orderNumber' });
    const staff = await this.prisma.user.findUnique({ where: { id: actor.id }, select: { fullName: true } });
    const vendor = order?.subOrders[0]?.vendor ?? null;
    const created = await this.prisma.counterfeitCase.create({
      data: {
        caseNumber: caseNumber(),
        source: CounterfeitSource.STAFF,
        status: CounterfeitStatus.INVESTIGATING,
        code: dto.code ?? null,
        organizationId: unit?.organizationId ?? null,
        brandName: unit?.organization.name.slice(0, 160) ?? null,
        productId: unit?.productId ?? null,
        productName: unit?.productName ?? null,
        vendorId: vendor?.id ?? null,
        vendorName: vendor?.displayName.slice(0, 120) ?? null,
        purchasedFrom: dto.purchasedFrom ?? null,
        description: dto.description,
        userId: order?.userId ?? null,
        assigneeName: staff?.fullName ?? null,
      },
    });
    await this.audit.log(actor, {
      action: 'counterfeit.create',
      entity: 'counterfeit_case',
      entityId: created.id,
      summary: created.caseNumber,
    });
    return this.detail(created.id);
  }

  /* Queue and case */

  async list(query: CounterfeitQuery) {
    await this.sync();
    const q = query.q?.trim();
    const where: Prisma.CounterfeitCaseWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      ...(query.source ? { source: query.source } : {}),
      ...(q
        ? {
            OR: [
              { caseNumber: { contains: q.toUpperCase() } },
              { code: { contains: q.toUpperCase() } },
              { brandName: { contains: q, mode: 'insensitive' } },
              { productName: { contains: q, mode: 'insensitive' } },
              { vendorName: { contains: q, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [rows, total, byStatus] = await Promise.all([
      this.prisma.counterfeitCase.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        include: { _count: { select: { evidence: { where: { kind: 'PHOTO' } } } } },
      }),
      this.prisma.counterfeitCase.count({ where }),
      this.prisma.counterfeitCase.groupBy({ by: ['status'], _count: { _all: true } }),
    ]);
    return {
      ...toPage(
        rows.map(({ _count, reporterContact, ...r }) => ({
          ...r,
          reporterContact: maskContact(reporterContact),
          photos: _count.evidence,
        })),
        total,
        query.page,
        query.pageSize,
      ),
      totals: Object.fromEntries(byStatus.map((s) => [s.status, s._count._all])),
    };
  }

  async detail(id: string) {
    const c = await this.prisma.counterfeitCase.findUnique({
      where: { id },
      include: {
        evidence: {
          orderBy: { createdAt: 'asc' },
          select: { id: true, kind: true, body: true, addedBy: true, authorName: true, createdAt: true },
        },
      },
    });
    if (!c) throw new NotFoundException('Case not found');
    const scans = c.code
      ? await this.prisma.productScan.findMany({
          where: { code: c.code },
          orderBy: { scannedAt: 'desc' },
          take: 100,
          select: { id: true, result: true, city: true, state: true, pincode: true, deviceHash: true, scannedAt: true },
        })
      : [];
    const unit = c.code
      ? await this.prisma.serializedUnit.findUnique({
          where: { code: c.code },
          select: { batch: true, issuedAt: true, firstScannedAt: true },
        })
      : null;
    const otherCases = c.code
      ? await this.prisma.counterfeitCase.findMany({
          where: { code: c.code, id: { not: id } },
          select: { id: true, caseNumber: true, status: true, decision: true, createdAt: true },
          take: 10,
        })
      : [];
    return {
      ...c,
      reporterContact: maskContact(c.reporterContact),
      unit,
      scans: scans.map(({ deviceHash, ...s }) => ({ ...s, device: deviceHash ? deviceHash.slice(0, 6) : null })),
      scanSummary: {
        total: scans.length,
        devices: new Set(scans.map((s) => s.deviceHash).filter(Boolean)).size,
        cities: [...new Set(scans.map((s) => s.city).filter((x): x is string => Boolean(x)))],
      },
      otherCases,
    };
  }

  private async open(id: string) {
    const c = await this.prisma.counterfeitCase.findUnique({ where: { id } });
    if (!c) throw new NotFoundException('Case not found');
    return c;
  }

  private async staffName(actor: Actor) {
    return (
      (await this.prisma.user.findUnique({ where: { id: actor.id }, select: { fullName: true } }))
        ?.fullName ?? null
    );
  }

  async addNote(id: string, dto: CounterfeitNoteDto, actor: Actor) {
    const c = await this.open(id);
    const name = await this.staffName(actor);
    await this.prisma.$transaction([
      this.prisma.counterfeitEvidence.create({
        data: { caseId: id, kind: 'NOTE', body: dto.body, addedBy: 'STAFF', authorName: name },
      }),
      this.prisma.counterfeitCase.update({
        where: { id },
        data: {
          ...(c.status === CounterfeitStatus.NEW ? { status: CounterfeitStatus.INVESTIGATING } : {}),
          assigneeName: c.assigneeName ?? name,
        },
      }),
    ]);
    return this.detail(id);
  }

  async addPhotos(id: string, photos: UploadedPhoto[], actor: Actor) {
    await this.open(id);
    if (!photos.length) throw new BadRequestException({ message: 'Choose a photo', field: 'photos' });
    const count = await this.prisma.counterfeitEvidence.count({ where: { caseId: id, kind: 'PHOTO' } });
    if (count + photos.length > MAX_PHOTOS_PER_CASE)
      throw new BadRequestException({ message: `A case can hold up to ${MAX_PHOTOS_PER_CASE} photos`, field: 'photos' });
    await this.store(id, photos, 'STAFF', await this.staffName(actor));
    await this.audit.log(actor, {
      action: 'counterfeit.photo',
      entity: 'counterfeit_case',
      entityId: id,
      summary: `${photos.length} photo(s) added`,
    });
    return this.detail(id);
  }

  async photo(id: string, evidenceId: string) {
    const e = await this.prisma.counterfeitEvidence.findFirst({
      where: { id: evidenceId, caseId: id, kind: 'PHOTO' },
    });
    if (!e?.storageKey) throw new NotFoundException('Photo not found');
    return { content: await this.storage.read(e.storageKey), contentType: e.contentType ?? 'image/jpeg' };
  }

  /** Sends the case to the brand's protection team; it stays open until a decision. */
  async route(id: string, dto: CounterfeitRouteDto, actor: Actor) {
    const c = await this.open(id);
    if (c.status === CounterfeitStatus.DECIDED) throw new ConflictException('This case is closed');
    if (!c.organizationId)
      throw new BadRequestException('The brand isn’t known for this case, so it can’t be routed. Add the printed code first.');
    await this.prisma.counterfeitCase.update({
      where: { id },
      data: { status: CounterfeitStatus.WITH_BRAND, routedAt: new Date(), routeNote: dto.note },
    });
    if (c.scanAlertId)
      await this.prisma.scanAlert.update({
        where: { id: c.scanAlertId },
        data: { status: ScanAlertStatus.INVESTIGATING },
      });
    await this.audit.log(actor, {
      action: 'counterfeit.route',
      entity: 'counterfeit_case',
      entityId: id,
      summary: `${c.caseNumber} → ${c.brandName ?? 'brand'} protection`,
      reason: dto.note,
    });
    return this.detail(id);
  }

  async decide(id: string, dto: CounterfeitDecideDto, actor: Actor) {
    const c = await this.open(id);
    if (c.status === CounterfeitStatus.DECIDED) throw new ConflictException('This case is already decided');
    const fake = dto.decision === CounterfeitDecision.COUNTERFEIT;
    const delist = fake && dto.delistProduct === true && Boolean(c.productId);
    const hold = fake && dto.holdPayouts === true && Boolean(c.vendorId);
    const now = new Date();
    const name = await this.staffName(actor);
    await this.prisma.$transaction(async (tx) => {
      await tx.counterfeitCase.update({
        where: { id },
        data: {
          status: CounterfeitStatus.DECIDED,
          decision: dto.decision,
          decisionNote: dto.note,
          decidedAt: now,
          decidedByName: name,
        },
      });
      if (delist) {
        // Only a partner's listing comes off the store; the brand's own catalogue item stays.
        await tx.product.updateMany({
          where: { id: c.productId!, ...(c.vendorId ? { vendorId: c.vendorId } : {}) },
          data: { status: ProductStatus.INACTIVE },
        });
      }
      if (hold)
        await tx.vendor.update({
          where: { id: c.vendorId! },
          data: { payoutsOnHold: true, payoutHoldReason: `Counterfeit case ${c.caseNumber}`.slice(0, 300) },
        });
      if (c.scanAlertId)
        await tx.scanAlert.update({
          where: { id: c.scanAlertId },
          data: { status: ScanAlertStatus.CLOSED, note: dto.note.slice(0, 500), handledById: actor.id, handledAt: now },
        });
      if (c.reportId)
        await tx.contentReport.update({
          where: { id: c.reportId },
          data: {
            status: fake ? ReportStatus.ACTIONED : ReportStatus.DISMISSED,
            action: fake ? (delist ? 'delist_product' : 'counterfeit_confirmed') : 'dismiss',
            resolutionNote: dto.note.slice(0, 500),
            handledById: actor.id,
            handledAt: now,
          },
        });
      await this.audit.log(
        actor,
        {
          action: 'counterfeit.decide',
          entity: 'counterfeit_case',
          entityId: id,
          summary: `${c.caseNumber}: ${dto.decision.toLowerCase()}`,
          reason: dto.note,
          after: { delisted: delist, payoutsHeld: hold },
        },
        tx,
      );
    });
    return this.detail(id);
  }
}
