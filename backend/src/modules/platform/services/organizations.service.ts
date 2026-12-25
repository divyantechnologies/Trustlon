import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  OnApplicationBootstrap,
} from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import {
  KycStatus,
  OrgApplicationStatus,
  OrgStatus,
  OrgType,
  Prisma,
  SigningKeyStatus,
  VendorStatus,
} from '@prisma/client';
import { createHash, randomBytes } from 'crypto';
import { PrismaService } from '../../../infrastructure/database/prisma.service';
import { Actor, AuditService } from '../../../common/admin/audit.service';
import { toPage } from '../../../utils/pagination';
import { VENDOR_EVENTS } from '../../vendors/services/admin-vendors.service';
import { ApprovalsService } from './approvals.service';
import { nextTrustlonId, normaliseTrustlonId } from '../helpers/trustlon-id';
import {
  ApplicationDecisionDto,
  CreateOrganizationDto,
  OrgDocumentDto,
  OrgListQuery,
  OrgStatusDto,
  UpdateOrganizationDto,
} from '../dto/platform.dto';

const DAY = 86_400_000;

/**
 * Organizations for sellers added after the migration (for example by a seed script), and the
 * memberships of new staff and owners. Same rules as the migration backfill.
 */
const SYNC_SQL = [
  `
INSERT INTO "organizations" (
    "id", "trustlon_id", "org_type", "partner_type", "name", "legal_name", "gstin", "contact_email", "contact_mobile",
    "city", "state", "status", "status_reason", "application_status", "vendor_id", "featured",
    "featured_order", "created_at", "updated_at"
)
SELECT gen_random_uuid(),
       CASE WHEN v."is_platform_owned" THEN 'TLB' ELSE 'TLP' END || nextval('organization_trustlon_id_seq')::text,
       CASE WHEN v."is_platform_owned" THEN 'BRAND'::"OrgType" ELSE 'PARTNER'::"OrgType" END,
       CASE WHEN v."is_platform_owned" THEN NULL ELSE 'DEALER'::"PartnerType" END,
       v."display_name", v."legal_name", v."gstin", u."email", LEFT(u."mobile", 16), p."city", p."state",
       CASE v."status"::text WHEN 'SUSPENDED' THEN 'SUSPENDED'::"OrgStatus"
                             WHEN 'PENDING' THEN 'PAUSED'::"OrgStatus"
                             ELSE 'LIVE'::"OrgStatus" END,
       LEFT(v."suspension_reason", 300),
       CASE WHEN v."status"::text = 'ACTIVE' THEN 'APPROVED'::"OrgApplicationStatus"
            ELSE CASE k."status"::text WHEN 'SUBMITTED' THEN 'SUBMITTED'::"OrgApplicationStatus"
                                       WHEN 'MORE_INFO_REQUIRED' THEN 'MORE_INFO_REQUIRED'::"OrgApplicationStatus"
                                       WHEN 'REJECTED' THEN 'REJECTED'::"OrgApplicationStatus"
                                       WHEN 'APPROVED' THEN 'APPROVED'::"OrgApplicationStatus"
                                       ELSE 'SUBMITTED'::"OrgApplicationStatus" END END,
       v."id", v."is_featured", v."featured_order", v."created_at", CURRENT_TIMESTAMP
FROM "vendors" v
LEFT JOIN "users" u ON u."id" = v."owner_id"
LEFT JOIN "pincodes" p ON p."pincode" = v."pickup_pincode"
LEFT JOIN "vendor_kyc" k ON k."vendor_id" = v."id"
WHERE v."deleted_at" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "organizations" x WHERE x."vendor_id" = v."id")
`,
  `
INSERT INTO "memberships" ("id", "user_id", "organization_id", "created_at")
SELECT gen_random_uuid(), v."owner_id", o."id", CURRENT_TIMESTAMP
FROM "organizations" o JOIN "vendors" v ON v."id" = o."vendor_id"
WHERE v."owner_id" IS NOT NULL
ON CONFLICT DO NOTHING
`,
  `
INSERT INTO "memberships" ("id", "user_id", "organization_id", "created_at")
SELECT gen_random_uuid(), u."id", o."id", CURRENT_TIMESTAMP
FROM "users" u CROSS JOIN "organizations" o
WHERE o."org_type" = 'PLATFORM' AND u."deleted_at" IS NULL
  AND u."role"::text IN ('SUPER_ADMIN', 'MARKETING', 'FINANCE', 'SUPPORT', 'LOGISTICS', 'CA')
ON CONFLICT DO NOTHING
`,
];

/**
 * Organizations (panel design page 3): brand applications, all brands, all partners,
 * re-verification and suspensions. A brand or partner with a selling account is linked to its
 * vendor, and status changes keep both in step.
 */
@Injectable()
export class OrganizationsService implements OnApplicationBootstrap {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly approvals: ApprovalsService,
    private readonly events: EventEmitter2,
  ) {
    this.approvals.register('organization.approve', ({ entityId }, checker) =>
      this.applyApproval(entityId, checker),
    );
    this.approvals.register('signing_key.revoke', ({ entityId }, checker) =>
      this.applyRevoke(entityId, checker),
    );
  }

  async onApplicationBootstrap() {
    const platform = await this.prisma.organization.findFirst({
      where: { orgType: OrgType.PLATFORM },
    });
    if (!platform) return; // migration not applied yet
    for (const sql of SYNC_SQL) await this.prisma.$executeRawUnsafe(sql);
  }

  async list(query: OrgListQuery) {
    const q = query.q?.trim();
    const where: Prisma.OrganizationWhereInput = {
      orgType: query.orgType ?? { not: OrgType.PLATFORM },
      ...(query.partnerType ? { partnerType: query.partnerType } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.application === 'open'
        ? {
            applicationStatus: {
              in: [
                OrgApplicationStatus.SUBMITTED,
                OrgApplicationStatus.UNDER_REVIEW,
                OrgApplicationStatus.MORE_INFO_REQUIRED,
              ],
            },
          }
        : query.applicationStatus
          ? { applicationStatus: query.applicationStatus }
          : {}),
      ...(q
        ? {
            OR: [
              { trustlonId: { contains: q.replace(/[\s-]/g, '').toUpperCase() } },
              { name: { contains: q, mode: 'insensitive' } },
              { legalName: { contains: q, mode: 'insensitive' } },
              { gstin: { contains: q.toUpperCase() } },
              { contactEmail: { contains: q.toLowerCase() } },
            ],
          }
        : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.organization.findMany({
        where,
        orderBy:
          query.sort === 'featured'
            ? [{ featured: 'desc' }, { featuredOrder: 'asc' }]
            : { createdAt: 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        include: {
          plan: { select: { name: true } },
          _count: { select: { memberships: true, documents: true } },
        },
      }),
      this.prisma.organization.count({ where }),
    ]);
    return toPage(
      rows.map((o) => ({
        id: o.id,
        trustlonId: o.trustlonId,
        orgType: o.orgType,
        partnerType: o.partnerType,
        name: o.name,
        legalName: o.legalName,
        gstin: o.gstin,
        city: o.city,
        state: o.state,
        status: o.status,
        applicationStatus: o.applicationStatus,
        vendorId: o.vendorId,
        featured: o.featured,
        featuredOrder: o.featuredOrder,
        plan: o.plan?.name ?? null,
        members: o._count.memberships,
        documents: o._count.documents,
        createdAt: o.createdAt,
      })),
      total,
      query.page,
      query.pageSize,
    );
  }

  /** Finds an organization by its Trustlon ID (the header search in the admin panel). */
  async lookup(trustlonId: string) {
    const id = normaliseTrustlonId(trustlonId);
    if (!id) throw new BadRequestException('Enter a Trustlon ID like TLB100004');
    const org = await this.prisma.organization.findUnique({
      where: { trustlonId: id },
      select: { id: true, trustlonId: true, name: true, orgType: true, vendorId: true },
    });
    if (!org) throw new NotFoundException(`No organization has the Trustlon ID ${id}`);
    return org;
  }

  async detail(id: string) {
    const o = await this.prisma.organization.findUnique({
      where: { id },
      include: {
        plan: true,
        documents: { orderBy: { expiresAt: 'asc' } },
        signingKeys: { orderBy: { createdAt: 'desc' } },
        memberships: {
          include: {
            user: { select: { id: true, fullName: true, email: true, mobile: true, role: true } },
            grants: { include: { role: { select: { key: true, name: true } } } },
          },
        },
      },
    });
    if (!o || o.orgType === OrgType.PLATFORM) throw new NotFoundException('Organization not found');
    const [approvals, vendor] = await Promise.all([
      this.prisma.approvalRequest.findMany({
        where: { entity: 'organization', entityId: id },
        orderBy: { createdAt: 'desc' },
        take: 10,
      }),
      o.vendorId
        ? this.prisma.vendor.findUnique({
            where: { id: o.vendorId },
            select: { id: true, slug: true, status: true, kyc: { select: { status: true } } },
          })
        : null,
    ]);
    return {
      ...o,
      vendor: vendor
        ? {
            id: vendor.id,
            slug: vendor.slug,
            status: vendor.status,
            kycStatus: vendor.kyc?.status ?? null,
          }
        : null,
      members: o.memberships.map((m) => ({
        id: m.id,
        status: m.status,
        user: m.user,
        roles: m.grants.map((g) => g.role.name),
      })),
      memberships: undefined,
      approvals,
    };
  }

  /** Brand application taken in by the onboarding team (panel design: Brand applications). */
  async create(dto: CreateOrganizationDto, actor: Actor) {
    if (dto.orgType === OrgType.PARTNER && !dto.partnerType)
      throw new BadRequestException('Choose the partner type');
    const created = await this.prisma.organization.create({
      data: {
        trustlonId: await nextTrustlonId(this.prisma, dto.orgType),
        orgType: dto.orgType,
        partnerType: dto.orgType === OrgType.PARTNER ? dto.partnerType : null,
        name: dto.name,
        legalName: dto.legalName,
        gstin: dto.gstin?.toUpperCase(),
        pan: dto.pan?.toUpperCase(),
        contactName: dto.contactName,
        contactEmail: dto.contactEmail?.toLowerCase(),
        contactMobile: dto.contactMobile,
        city: dto.city,
        state: dto.state,
        status: OrgStatus.PAUSED,
        applicationStatus: OrgApplicationStatus.SUBMITTED,
      },
    });
    await this.audit.log(actor, {
      action: 'organization.create',
      entity: 'organization',
      entityId: created.id,
      summary: created.name,
      after: dto,
    });
    return this.detail(created.id);
  }

  async update(id: string, dto: UpdateOrganizationDto, actor: Actor) {
    const before = await this.org(id);
    if (dto.planId) {
      const plan = await this.prisma.plan.findUnique({ where: { id: dto.planId } });
      if (!plan?.active) throw new BadRequestException('Choose an active plan');
    }
    const data: Prisma.OrganizationUncheckedUpdateInput = {
      ...(dto.name !== undefined ? { name: dto.name } : {}),
      ...(dto.legalName !== undefined ? { legalName: dto.legalName } : {}),
      ...(dto.contactName !== undefined ? { contactName: dto.contactName } : {}),
      ...(dto.contactEmail !== undefined ? { contactEmail: dto.contactEmail?.toLowerCase() } : {}),
      ...(dto.contactMobile !== undefined ? { contactMobile: dto.contactMobile } : {}),
      ...(dto.city !== undefined ? { city: dto.city } : {}),
      ...(dto.state !== undefined ? { state: dto.state } : {}),
      ...(dto.partnerType !== undefined && before.orgType === OrgType.PARTNER
        ? { partnerType: dto.partnerType }
        : {}),
      ...(dto.featured !== undefined ? { featured: dto.featured } : {}),
      ...(dto.featuredOrder !== undefined ? { featuredOrder: dto.featuredOrder } : {}),
      ...(dto.planId !== undefined
        ? {
            planId: dto.planId,
            planRenewsAt: dto.planId ? new Date(Date.now() + 30 * DAY) : null,
          }
        : {}),
    };
    const after = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.organization.update({ where: { id }, data });
      if (dto.featured !== undefined && before.vendorId)
        await tx.vendor.update({
          where: { id: before.vendorId },
          data: {
            isFeatured: dto.featured,
            featuredOrder: dto.featuredOrder ?? before.featuredOrder,
          },
        });
      await this.audit.log(
        actor,
        {
          action: 'organization.update',
          entity: 'organization',
          entityId: id,
          summary: before.name,
          before: pick(before, Object.keys(data)),
          after: pick(updated, Object.keys(data)),
        },
        tx,
      );
      return updated;
    });
    return this.detail(after.id);
  }

  /**
   * Review a brand or partner application. Approving goes through maker-checker when the
   * "organization.approve" policy is on (KYC ops make it, Trust and safety approve).
   */
  async decide(id: string, dto: ApplicationDecisionDto, actor: Actor) {
    const org = await this.org(id);
    const open: OrgApplicationStatus[] = [
      OrgApplicationStatus.SUBMITTED,
      OrgApplicationStatus.UNDER_REVIEW,
      OrgApplicationStatus.MORE_INFO_REQUIRED,
    ];
    if (!open.includes(org.applicationStatus))
      throw new ConflictException('This application is already decided');
    if (dto.decision === 'APPROVE') {
      const policy = await this.approvals.policyFor('organization.approve');
      if (policy)
        return this.approvals.request(
          {
            action: 'organization.approve',
            entity: 'organization',
            entityId: id,
            summary: `Approve ${org.orgType.toLowerCase()} “${org.name}”`,
            oldValue: { applicationStatus: org.applicationStatus },
            newValue: { applicationStatus: OrgApplicationStatus.APPROVED },
            proof: dto.note,
          },
          actor,
        );
      await this.applyApproval(id, actor);
      return this.detail(id);
    }
    if (!dto.note?.trim()) throw new BadRequestException('Add a note for the applicant');
    const next =
      dto.decision === 'REJECT'
        ? OrgApplicationStatus.REJECTED
        : dto.decision === 'MORE_INFO'
          ? OrgApplicationStatus.MORE_INFO_REQUIRED
          : OrgApplicationStatus.UNDER_REVIEW;
    await this.prisma.organization.update({
      where: { id },
      data: { applicationStatus: next, applicationNote: dto.note.slice(0, 500) },
    });
    await this.audit.log(actor, {
      action: `organization.application_${dto.decision.toLowerCase()}`,
      entity: 'organization',
      entityId: id,
      summary: org.name,
      reason: dto.note,
      before: { applicationStatus: org.applicationStatus },
      after: { applicationStatus: next },
    });
    return this.detail(id);
  }

  private async applyApproval(id: string, actor: Actor) {
    const org = await this.org(id);
    await this.prisma.$transaction(async (tx) => {
      await tx.organization.update({
        where: { id },
        data: { applicationStatus: OrgApplicationStatus.APPROVED, status: OrgStatus.LIVE },
      });
      if (org.vendorId)
        await tx.vendor.updateMany({
          where: { id: org.vendorId, status: VendorStatus.PENDING },
          data: { status: VendorStatus.ACTIVE },
        });
      await this.audit.log(
        actor,
        {
          action: 'organization.approve',
          entity: 'organization',
          entityId: id,
          summary: org.name,
          before: { applicationStatus: org.applicationStatus },
          after: { applicationStatus: OrgApplicationStatus.APPROVED },
        },
        tx,
      );
    });
    if (org.vendorId)
      this.events.emit(VENDOR_EVENTS.STATUS_CHANGED, {
        vendorId: org.vendorId,
        status: VendorStatus.ACTIVE,
      });
  }

  /** Live, paused or suspended. A suspended or paused organization's products leave the store. */
  async setStatus(id: string, dto: OrgStatusDto, actor: Actor) {
    const org = await this.org(id);
    if (org.status === dto.status)
      throw new ConflictException(`Already ${dto.status.toLowerCase()}`);
    if (org.applicationStatus !== OrgApplicationStatus.APPROVED && dto.status === OrgStatus.LIVE)
      throw new ConflictException('Approve the application before making it live');
    let vendorStatus: VendorStatus | null = null;
    if (org.vendorId) {
      const vendor = await this.prisma.vendor.findUnique({
        where: { id: org.vendorId },
        select: { isPlatformOwned: true, kycApprovedAt: true, kyc: { select: { status: true } } },
      });
      if (vendor?.isPlatformOwned && dto.status !== OrgStatus.LIVE)
        throw new BadRequestException('The platform’s own brand can’t be paused or suspended');
      vendorStatus =
        dto.status === OrgStatus.SUSPENDED
          ? VendorStatus.SUSPENDED
          : dto.status === OrgStatus.PAUSED
            ? VendorStatus.PENDING
            : vendor?.kyc?.status === KycStatus.APPROVED || vendor?.kycApprovedAt
              ? VendorStatus.ACTIVE
              : VendorStatus.PENDING;
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.organization.update({
        where: { id },
        data: {
          status: dto.status,
          statusReason: dto.status === OrgStatus.LIVE ? null : dto.reason.slice(0, 300),
          ...(dto.status !== OrgStatus.LIVE ? { featured: false } : {}),
        },
      });
      if (org.vendorId && vendorStatus)
        await tx.vendor.update({
          where: { id: org.vendorId },
          data: {
            status: vendorStatus,
            ...(vendorStatus === VendorStatus.SUSPENDED
              ? { suspendedAt: new Date(), suspensionReason: dto.reason, isFeatured: false }
              : { suspendedAt: null, suspensionReason: null }),
          },
        });
      await this.audit.log(
        actor,
        {
          action: `organization.${dto.status.toLowerCase()}`,
          entity: 'organization',
          entityId: id,
          summary: org.name,
          reason: dto.reason,
          before: { status: org.status },
          after: { status: dto.status },
        },
        tx,
      );
    });
    if (org.vendorId && vendorStatus)
      this.events.emit(VENDOR_EVENTS.STATUS_CHANGED, {
        vendorId: org.vendorId,
        status: vendorStatus,
      });
    return this.detail(id);
  }

  /* Documents and re-verification */

  async addDocument(id: string, dto: OrgDocumentDto, actor: Actor) {
    const org = await this.org(id);
    const doc = await this.prisma.orgDocument.create({
      data: {
        organizationId: id,
        kind: dto.kind,
        number: dto.number,
        expiresAt: dto.expiresAt ? new Date(`${dto.expiresAt}T00:00:00Z`) : null,
        verifiedAt: dto.verified ? new Date() : null,
      },
    });
    await this.audit.log(actor, {
      action: 'organization.document_add',
      entity: 'organization',
      entityId: id,
      summary: `${org.name}: ${dto.kind}`,
      after: dto,
    });
    return doc;
  }

  async removeDocument(id: string, documentId: string, actor: Actor) {
    const doc = await this.prisma.orgDocument.findFirst({
      where: { id: documentId, organizationId: id },
    });
    if (!doc) throw new NotFoundException('Document not found');
    await this.prisma.orgDocument.delete({ where: { id: documentId } });
    await this.audit.log(actor, {
      action: 'organization.document_remove',
      entity: 'organization',
      entityId: id,
      summary: doc.kind,
      before: doc,
    });
  }

  /** Documents that expired or expire within `days` (panel design: Re-verification due). */
  async reverification(days: number) {
    const until = new Date(Date.now() + days * DAY);
    const docs = await this.prisma.orgDocument.findMany({
      where: { expiresAt: { not: null, lte: until } },
      orderBy: { expiresAt: 'asc' },
      take: 500,
      include: {
        organization: {
          select: {
            id: true,
            trustlonId: true,
            name: true,
            orgType: true,
            partnerType: true,
            status: true,
          },
        },
      },
    });
    const today = Date.now();
    return {
      days,
      items: docs.map((d) => ({
        id: d.id,
        kind: d.kind,
        number: d.number,
        expiresAt: d.expiresAt,
        expired: d.expiresAt!.getTime() < today,
        daysLeft: Math.ceil((d.expiresAt!.getTime() - today) / DAY),
        organization: d.organization,
      })),
    };
  }

  /* Brand signing keys (Trust and authenticity) */

  async addKey(id: string, actor: Actor) {
    const org = await this.org(id);
    if (org.orgType !== OrgType.BRAND)
      throw new BadRequestException('Only brands sign product codes');
    // The private half is generated and kept by the brand's signing service; we store the
    // public fingerprint only.
    const fingerprint = createHash('sha256').update(randomBytes(32)).digest('hex').slice(0, 40);
    const key = await this.prisma.$transaction(async (tx) => {
      await tx.brandSigningKey.updateMany({
        where: { organizationId: id, status: SigningKeyStatus.ACTIVE },
        data: { status: SigningKeyStatus.ROTATED, rotatedAt: new Date() },
      });
      return tx.brandSigningKey.create({ data: { organizationId: id, fingerprint } });
    });
    await this.audit.log(actor, {
      action: 'signing_key.rotate',
      entity: 'organization',
      entityId: id,
      summary: `${org.name}: new key ${fingerprint.slice(0, 12)}…`,
    });
    return key;
  }

  async revokeKey(id: string, keyId: string, reason: string, actor: Actor) {
    const key = await this.prisma.brandSigningKey.findFirst({
      where: { id: keyId, organizationId: id },
    });
    if (!key) throw new NotFoundException('Key not found');
    if (key.status === SigningKeyStatus.REVOKED) throw new ConflictException('Already revoked');
    const policy = await this.approvals.policyFor('signing_key.revoke');
    if (policy)
      return this.approvals.request(
        {
          action: 'signing_key.revoke',
          entity: 'organization',
          entityId: keyId,
          summary: `Revoke signing key ${key.fingerprint.slice(0, 12)}…`,
          proof: reason,
        },
        actor,
      );
    await this.applyRevoke(keyId, actor);
    return { revoked: true };
  }

  private async applyRevoke(keyId: string, actor: Actor) {
    const key = await this.prisma.brandSigningKey.update({
      where: { id: keyId },
      data: { status: SigningKeyStatus.REVOKED, revokedAt: new Date() },
    });
    await this.audit.log(actor, {
      action: 'signing_key.revoke',
      entity: 'organization',
      entityId: key.organizationId,
      summary: `Key ${key.fingerprint.slice(0, 12)}… revoked`,
    });
  }

  /** Signing keys across brands (Trust and authenticity). */
  async keys() {
    const brands = await this.prisma.organization.findMany({
      where: { orgType: OrgType.BRAND },
      orderBy: { name: 'asc' },
      select: {
        id: true,
        name: true,
        trustlonId: true,
        status: true,
        signingKeys: { orderBy: { createdAt: 'desc' }, take: 5 },
      },
    });
    return { items: brands };
  }

  private async org(id: string) {
    const org = await this.prisma.organization.findUnique({ where: { id } });
    if (!org || org.orgType === OrgType.PLATFORM)
      throw new NotFoundException('Organization not found');
    return org;
  }
}

function pick(obj: object, keys: string[]) {
  const source = obj as Record<string, unknown>;
  return Object.fromEntries(keys.map((k) => [k, source[k]]));
}
