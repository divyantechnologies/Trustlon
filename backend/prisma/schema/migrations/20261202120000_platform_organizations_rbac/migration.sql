-- Organizations and access control (panel design "brand to retail panels and RBAC", pages 3, 9, 10).

-- CreateEnum
CREATE TYPE "OrgType" AS ENUM ('PLATFORM', 'BRAND', 'PARTNER');

-- CreateEnum
CREATE TYPE "PartnerType" AS ENUM ('DEALER', 'FRANCHISE', 'DISTRIBUTOR', 'AFFILIATE');

-- CreateEnum
CREATE TYPE "OrgStatus" AS ENUM ('LIVE', 'PAUSED', 'SUSPENDED');

-- CreateEnum
CREATE TYPE "OrgApplicationStatus" AS ENUM ('SUBMITTED', 'UNDER_REVIEW', 'MORE_INFO_REQUIRED', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "PanelApp" AS ENUM ('PLATFORM_ADMIN', 'BRAND_ADMIN', 'PARTNER_PORTAL', 'WAREHOUSE_LOGISTICS', 'SUPPORT_FINANCE', 'STOREFRONT');

-- CreateEnum
CREATE TYPE "ScopeLevel" AS ENUM ('PLATFORM', 'ORGANIZATION', 'TERRITORY', 'BRANCH_OR_WAREHOUSE', 'OWN_RECORDS');

-- CreateEnum
CREATE TYPE "MembershipStatus" AS ENUM ('ACTIVE', 'INVITED', 'REMOVED');

-- CreateEnum
CREATE TYPE "ApprovalStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "DataRequestType" AS ENUM ('ACCESS', 'CORRECTION', 'ERASURE');

-- CreateEnum
CREATE TYPE "DataRequestStatus" AS ENUM ('OPEN', 'DONE', 'REJECTED');

-- CreateEnum
CREATE TYPE "SigningKeyStatus" AS ENUM ('ACTIVE', 'ROTATED', 'REVOKED');

-- CreateTable
CREATE TABLE "organizations" (
    "id" UUID NOT NULL,
    "org_type" "OrgType" NOT NULL,
    "partner_type" "PartnerType",
    "name" VARCHAR(160) NOT NULL,
    "legal_name" VARCHAR(200),
    "gstin" VARCHAR(15),
    "pan" VARCHAR(10),
    "contact_name" VARCHAR(120),
    "contact_email" VARCHAR(254),
    "contact_mobile" VARCHAR(16),
    "city" VARCHAR(80),
    "state" VARCHAR(60),
    "status" "OrgStatus" NOT NULL DEFAULT 'LIVE',
    "status_reason" VARCHAR(300),
    "application_status" "OrgApplicationStatus" NOT NULL DEFAULT 'APPROVED',
    "application_note" VARCHAR(500),
    "vendor_id" UUID,
    "featured" BOOLEAN NOT NULL DEFAULT false,
    "featured_order" INTEGER NOT NULL DEFAULT 0,
    "plan_id" UUID,
    "plan_renews_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "organizations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "memberships" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "status" "MembershipStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "memberships_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "roles" (
    "id" UUID NOT NULL,
    "key" VARCHAR(60) NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "description" VARCHAR(300),
    "panel" "PanelApp" NOT NULL,
    "is_system" BOOLEAN NOT NULL DEFAULT false,
    "organization_id" UUID,
    "permissions" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "created_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "roles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "role_grants" (
    "id" UUID NOT NULL,
    "membership_id" UUID NOT NULL,
    "role_id" UUID NOT NULL,
    "scope" "ScopeLevel" NOT NULL DEFAULT 'ORGANIZATION',
    "scope_ref" VARCHAR(80),
    "expires_at" TIMESTAMP(3),
    "granted_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "role_grants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "approval_policies" (
    "id" UUID NOT NULL,
    "action" VARCHAR(60) NOT NULL,
    "label" VARCHAR(120) NOT NULL,
    "threshold_paise" INTEGER,
    "maker_role_key" VARCHAR(60),
    "checker_role_key" VARCHAR(60) NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "approval_policies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "approval_requests" (
    "id" UUID NOT NULL,
    "action" VARCHAR(60) NOT NULL,
    "entity" VARCHAR(40) NOT NULL,
    "entity_id" VARCHAR(120) NOT NULL,
    "summary" VARCHAR(300) NOT NULL,
    "old_value" JSONB,
    "new_value" JSONB,
    "proof" VARCHAR(500),
    "status" "ApprovalStatus" NOT NULL DEFAULT 'PENDING',
    "maker_id" UUID NOT NULL,
    "maker_name" VARCHAR(100),
    "checker_id" UUID,
    "checker_name" VARCHAR(100),
    "decision_note" VARCHAR(500),
    "decided_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "approval_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "org_documents" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "kind" VARCHAR(40) NOT NULL,
    "number" VARCHAR(60),
    "expires_at" DATE,
    "verified_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "org_documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "category_compliance_rules" (
    "id" UUID NOT NULL,
    "category_id" UUID NOT NULL,
    "requirement" VARCHAR(40) NOT NULL,
    "declarations" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "hold_listings" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "category_compliance_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "plans" (
    "id" UUID NOT NULL,
    "code" VARCHAR(30) NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "monthly_paise" INTEGER NOT NULL,
    "serialized_units_included" INTEGER NOT NULL DEFAULT 0,
    "api_calls_included" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "data_requests" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "type" "DataRequestType" NOT NULL,
    "status" "DataRequestStatus" NOT NULL DEFAULT 'OPEN',
    "details" VARCHAR(500),
    "due_at" TIMESTAMP(3) NOT NULL,
    "resolution" VARCHAR(500),
    "resolved_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "data_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "label_vendors" (
    "id" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "gstin" VARCHAR(15),
    "contact" VARCHAR(160),
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "label_vendors_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "brand_signing_keys" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "fingerprint" VARCHAR(100) NOT NULL,
    "status" "SigningKeyStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "rotated_at" TIMESTAMP(3),
    "revoked_at" TIMESTAMP(3),

    CONSTRAINT "brand_signing_keys_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "organizations_vendor_id_key" ON "organizations"("vendor_id");

-- CreateIndex
CREATE INDEX "organizations_org_type_status_idx" ON "organizations"("org_type", "status");

-- CreateIndex
CREATE INDEX "organizations_application_status_idx" ON "organizations"("application_status");

-- CreateIndex
CREATE INDEX "memberships_organization_id_idx" ON "memberships"("organization_id");

-- CreateIndex
CREATE UNIQUE INDEX "memberships_user_id_organization_id_key" ON "memberships"("user_id", "organization_id");

-- CreateIndex
CREATE UNIQUE INDEX "roles_key_key" ON "roles"("key");

-- CreateIndex
CREATE INDEX "roles_panel_idx" ON "roles"("panel");

-- CreateIndex
CREATE INDEX "role_grants_role_id_idx" ON "role_grants"("role_id");

-- CreateIndex
CREATE UNIQUE INDEX "role_grants_membership_id_role_id_key" ON "role_grants"("membership_id", "role_id");

-- CreateIndex
CREATE UNIQUE INDEX "approval_policies_action_key" ON "approval_policies"("action");

-- CreateIndex
CREATE INDEX "approval_requests_status_created_at_idx" ON "approval_requests"("status", "created_at");

-- CreateIndex
CREATE INDEX "approval_requests_entity_entity_id_idx" ON "approval_requests"("entity", "entity_id");

-- CreateIndex
CREATE INDEX "org_documents_expires_at_idx" ON "org_documents"("expires_at");

-- CreateIndex
CREATE INDEX "org_documents_organization_id_idx" ON "org_documents"("organization_id");

-- CreateIndex
CREATE UNIQUE INDEX "category_compliance_rules_category_id_requirement_key" ON "category_compliance_rules"("category_id", "requirement");

-- CreateIndex
CREATE UNIQUE INDEX "plans_code_key" ON "plans"("code");

-- CreateIndex
CREATE INDEX "data_requests_status_due_at_idx" ON "data_requests"("status", "due_at");

-- CreateIndex
CREATE INDEX "brand_signing_keys_organization_id_idx" ON "brand_signing_keys"("organization_id");

-- AddForeignKey
ALTER TABLE "organizations" ADD CONSTRAINT "organizations_vendor_id_fkey" FOREIGN KEY ("vendor_id") REFERENCES "vendors"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "organizations" ADD CONSTRAINT "organizations_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "plans"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "roles" ADD CONSTRAINT "roles_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_grants" ADD CONSTRAINT "role_grants_membership_id_fkey" FOREIGN KEY ("membership_id") REFERENCES "memberships"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_grants" ADD CONSTRAINT "role_grants_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "org_documents" ADD CONSTRAINT "org_documents_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "category_compliance_rules" ADD CONSTRAINT "category_compliance_rules_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "brand_signing_keys" ADD CONSTRAINT "brand_signing_keys_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Data: one PLATFORM organization, one organization per existing seller account.
INSERT INTO "organizations" ("id", "org_type", "name", "updated_at")
VALUES (gen_random_uuid(), 'PLATFORM', 'Trustlon Marketplace', CURRENT_TIMESTAMP);

INSERT INTO "organizations" (
    "id", "org_type", "partner_type", "name", "legal_name", "gstin", "contact_email", "contact_mobile",
    "city", "state", "status", "status_reason", "application_status", "vendor_id", "featured",
    "featured_order", "created_at", "updated_at"
)
SELECT gen_random_uuid(),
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
WHERE v."deleted_at" IS NULL;

-- Seller owners belong to their organization; staff belong to the platform.
INSERT INTO "memberships" ("id", "user_id", "organization_id", "created_at")
SELECT gen_random_uuid(), v."owner_id", o."id", CURRENT_TIMESTAMP
FROM "organizations" o JOIN "vendors" v ON v."id" = o."vendor_id"
WHERE v."owner_id" IS NOT NULL
ON CONFLICT DO NOTHING;

INSERT INTO "memberships" ("id", "user_id", "organization_id", "created_at")
SELECT gen_random_uuid(), u."id", o."id", CURRENT_TIMESTAMP
FROM "users" u CROSS JOIN "organizations" o
WHERE o."org_type" = 'PLATFORM' AND u."deleted_at" IS NULL
  AND u."role"::text IN ('SUPER_ADMIN', 'MARKETING', 'FINANCE', 'SUPPORT', 'LOGISTICS', 'CA')
ON CONFLICT DO NOTHING;

-- System roles of the Platform Super Admin panel (panel design pages 3 and 10).
INSERT INTO "roles" ("id", "key", "name", "description", "panel", "is_system", "permissions", "updated_at") VALUES
  (gen_random_uuid(), 'platform_owner', 'Platform owner', 'Top of the hierarchy. Creates staff roles and approves new brands.', 'PLATFORM_ADMIN', true, ARRAY['dashboard:view', 'vendors:view', 'vendors:create', 'vendors:edit', 'vendors:approve', 'vendors:export', 'catalog:view', 'catalog:create', 'catalog:edit', 'catalog:delete', 'products:view', 'products:edit', 'products:approve', 'products:export', 'orders:view', 'orders:edit', 'orders:approve', 'orders:export', 'trust:view', 'trust:edit', 'trust:approve', 'compliance:view', 'compliance:edit', 'compliance:approve', 'compliance:export', 'customers:view', 'customers:edit', 'customers:approve', 'customers:export', 'marketing:view', 'marketing:create', 'marketing:edit', 'marketing:delete', 'settings:view', 'settings:edit', 'staff:view', 'staff:create', 'staff:edit', 'staff:delete', 'billing:view', 'billing:create', 'billing:edit', 'finance:view', 'finance:approve', 'audit:view']::TEXT[], CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'onboarding_kyc_ops', 'Onboarding and KYC ops', 'Reviews brand applications and KYC.', 'PLATFORM_ADMIN', true, ARRAY['dashboard:view', 'vendors:view', 'vendors:approve', 'catalog:view', 'products:view', 'orders:view', 'trust:view', 'finance:view', 'customers:view']::TEXT[], CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'trust_safety', 'Trust and safety', 'Owns authenticity and counterfeit work; can suspend organizations.', 'PLATFORM_ADMIN', true, ARRAY['dashboard:view', 'trust:view', 'trust:edit', 'trust:approve', 'catalog:view', 'products:view', 'orders:view', 'customers:view', 'audit:view', 'vendors:view', 'vendors:edit']::TEXT[], CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'finance_controller', 'Finance controller', 'Approves payout runs and write-offs.', 'PLATFORM_ADMIN', true, ARRAY['dashboard:view', 'finance:view', 'finance:approve', 'vendors:view', 'orders:view', 'compliance:view', 'audit:view']::TEXT[], CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'finance_executive', 'Finance executive', 'Works on reconciliation and prepares payout runs.', 'PLATFORM_ADMIN', true, ARRAY['dashboard:view', 'finance:view', 'finance:edit', 'orders:view', 'compliance:view', 'finance:export']::TEXT[], CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'tax_compliance_officer', 'Tax and compliance officer', 'Owns tax registers and filings; the named grievance officer.', 'PLATFORM_ADMIN', true, ARRAY['dashboard:view', 'compliance:view', 'compliance:edit', 'compliance:approve', 'compliance:export', 'customers:view', 'customers:edit', 'vendors:view', 'catalog:view', 'products:view', 'orders:view', 'trust:view', 'finance:view', 'audit:view']::TEXT[], CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'catalog_moderator', 'Catalog moderator', 'Owns catalog governance and listing moderation.', 'PLATFORM_ADMIN', true, ARRAY['dashboard:view', 'catalog:view', 'catalog:create', 'catalog:edit', 'catalog:delete', 'products:view', 'products:edit', 'products:approve', 'products:export', 'orders:view']::TEXT[], CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'growth_marketing', 'Growth and marketing', 'Runs platform campaigns, templates and the referral programme.', 'PLATFORM_ADMIN', true, ARRAY['dashboard:view', 'marketing:view', 'marketing:create', 'marketing:edit', 'marketing:delete', 'vendors:view', 'catalog:view', 'products:view', 'orders:view']::TEXT[], CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'integrations_engineer', 'Integrations engineer', 'Looks after integrations, API keys and feature flags.', 'PLATFORM_ADMIN', true, ARRAY['dashboard:view', 'settings:view', 'settings:edit', 'audit:view']::TEXT[], CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'auditor', 'Auditor', 'Sees every section, read-only. Can’t export customer data.', 'PLATFORM_ADMIN', true, ARRAY['dashboard:view', 'vendors:view', 'catalog:view', 'products:view', 'orders:view', 'customers:view', 'marketing:view', 'trust:view', 'settings:view', 'staff:view', 'audit:view', 'finance:view', 'compliance:view', 'billing:view', 'audit:export', 'finance:export', 'compliance:export']::TEXT[], CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'support_lead', 'Support lead', 'Owns support and disputes; approves refunds above the limit.', 'PLATFORM_ADMIN', true, ARRAY['dashboard:view', 'customers:view', 'customers:edit', 'customers:approve', 'customers:export', 'orders:view', 'orders:edit', 'vendors:view', 'trust:view', 'finance:view']::TEXT[], CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'support_agent', 'Support agent', 'Works on tickets, returns and disputes.', 'PLATFORM_ADMIN', true, ARRAY['dashboard:view', 'customers:view', 'customers:edit', 'vendors:view', 'orders:view', 'trust:view']::TEXT[], CURRENT_TIMESTAMP);

-- Maker-checker policies (panel design page 9).
INSERT INTO "approval_policies" ("id", "action", "label", "threshold_paise", "maker_role_key", "checker_role_key", "enabled", "updated_at") VALUES
  (gen_random_uuid(), 'organization.approve', 'New brand approval', NULL, 'onboarding_kyc_ops', 'trust_safety', true, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'signing_key.revoke', 'Signing-key revocation', NULL, 'trust_safety', 'platform_owner', true, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'refund.above_limit', 'Refund above limit', 500000, 'support_agent', 'support_lead', true, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'payout.run', 'Payout run', NULL, 'finance_executive', 'finance_controller', true, CURRENT_TIMESTAMP);

-- Existing staff start with the platform role that matches their old role.
INSERT INTO "role_grants" ("id", "membership_id", "role_id", "scope", "created_at")
SELECT gen_random_uuid(), m."id", r."id", 'PLATFORM', CURRENT_TIMESTAMP
FROM "memberships" m
JOIN "users" u ON u."id" = m."user_id"
JOIN "organizations" o ON o."id" = m."organization_id" AND o."org_type" = 'PLATFORM'
JOIN "roles" r ON r."key" = CASE u."role"::text
    WHEN 'SUPER_ADMIN' THEN 'platform_owner'
    WHEN 'MARKETING' THEN 'growth_marketing'
    WHEN 'FINANCE' THEN 'finance_controller'
    WHEN 'SUPPORT' THEN 'support_lead'
    WHEN 'LOGISTICS' THEN 'support_agent'
    WHEN 'CA' THEN 'tax_compliance_officer'
  END;
