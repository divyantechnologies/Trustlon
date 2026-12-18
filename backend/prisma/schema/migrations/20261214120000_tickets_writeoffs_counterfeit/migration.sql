-- CreateEnum
CREATE TYPE "TicketChannel" AS ENUM ('APP', 'WHATSAPP', 'EMAIL', 'PHONE');
CREATE TYPE "WriteOffStatus" AS ENUM ('PENDING_APPROVAL', 'APPROVED', 'REJECTED');
CREATE TYPE "CounterfeitSource" AS ENUM ('VERIFY_PAGE', 'SCAN_ALERT', 'REPORT', 'STAFF');
CREATE TYPE "CounterfeitStatus" AS ENUM ('NEW', 'INVESTIGATING', 'WITH_BRAND', 'DECIDED');
CREATE TYPE "CounterfeitDecision" AS ENUM ('COUNTERFEIT', 'GENUINE', 'INCONCLUSIVE');

-- AlterEnum
ALTER TYPE "CodRemittanceMethod" ADD VALUE 'WRITTEN_OFF';

-- AlterTable
ALTER TABLE "support_tickets" ADD COLUMN "channel" "TicketChannel" NOT NULL DEFAULT 'APP',
ADD COLUMN "assignee_id" UUID,
ADD COLUMN "assignee_name" VARCHAR(100),
ADD COLUMN "escalated_to" VARCHAR(10),
ADD COLUMN "escalation_note" VARCHAR(500),
ADD COLUMN "escalated_at" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "write_offs" (
    "id" UUID NOT NULL,
    "kind" VARCHAR(12) NOT NULL,
    "vendor_id" UUID,
    "vendor_name" VARCHAR(120),
    "bank_line_id" UUID,
    "amount_paise" INTEGER NOT NULL,
    "reason" VARCHAR(300) NOT NULL,
    "status" "WriteOffStatus" NOT NULL DEFAULT 'PENDING_APPROVAL',
    "requested_by_id" UUID,
    "requested_by_name" VARCHAR(100),
    "decided_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "write_offs_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "counterfeit_cases" (
    "id" UUID NOT NULL,
    "case_number" VARCHAR(20) NOT NULL,
    "source" "CounterfeitSource" NOT NULL,
    "status" "CounterfeitStatus" NOT NULL DEFAULT 'NEW',
    "code" VARCHAR(64),
    "organization_id" UUID,
    "brand_name" VARCHAR(160),
    "product_id" UUID,
    "product_name" VARCHAR(200),
    "vendor_id" UUID,
    "vendor_name" VARCHAR(120),
    "purchased_from" VARCHAR(200),
    "description" VARCHAR(1000) NOT NULL,
    "reporter_name" VARCHAR(100),
    "reporter_contact" VARCHAR(120),
    "user_id" UUID,
    "scan_alert_id" UUID,
    "report_id" UUID,
    "assignee_name" VARCHAR(100),
    "routed_at" TIMESTAMP(3),
    "route_note" VARCHAR(500),
    "decision" "CounterfeitDecision",
    "decision_note" VARCHAR(1000),
    "decided_by_name" VARCHAR(100),
    "decided_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "counterfeit_cases_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "counterfeit_evidence" (
    "id" UUID NOT NULL,
    "case_id" UUID NOT NULL,
    "kind" VARCHAR(8) NOT NULL,
    "body" VARCHAR(1000),
    "storage_key" VARCHAR(200),
    "content_type" VARCHAR(40),
    "added_by" VARCHAR(10) NOT NULL,
    "author_name" VARCHAR(100),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "counterfeit_evidence_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "support_tickets_assignee_id_status_idx" ON "support_tickets"("assignee_id", "status");
CREATE INDEX "support_tickets_channel_status_idx" ON "support_tickets"("channel", "status");
CREATE INDEX "write_offs_status_created_at_idx" ON "write_offs"("status", "created_at");
CREATE INDEX "write_offs_vendor_id_idx" ON "write_offs"("vendor_id");
CREATE UNIQUE INDEX "counterfeit_cases_case_number_key" ON "counterfeit_cases"("case_number");
CREATE UNIQUE INDEX "counterfeit_cases_scan_alert_id_key" ON "counterfeit_cases"("scan_alert_id");
CREATE UNIQUE INDEX "counterfeit_cases_report_id_key" ON "counterfeit_cases"("report_id");
CREATE INDEX "counterfeit_cases_status_created_at_idx" ON "counterfeit_cases"("status", "created_at");
CREATE INDEX "counterfeit_cases_code_idx" ON "counterfeit_cases"("code");
CREATE INDEX "counterfeit_cases_organization_id_idx" ON "counterfeit_cases"("organization_id");
CREATE UNIQUE INDEX "counterfeit_evidence_storage_key_key" ON "counterfeit_evidence"("storage_key");
CREATE INDEX "counterfeit_evidence_case_id_created_at_idx" ON "counterfeit_evidence"("case_id", "created_at");

-- AddForeignKey
ALTER TABLE "counterfeit_evidence" ADD CONSTRAINT "counterfeit_evidence_case_id_fkey" FOREIGN KEY ("case_id") REFERENCES "counterfeit_cases"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Maker-checker: a finance controller approves write-offs (panel design page 7).
INSERT INTO "approval_policies" ("id", "action", "label", "threshold_paise", "maker_role_key", "checker_role_key", "enabled", "updated_at") VALUES
  (gen_random_uuid(), 'finance.write_off', 'Write-off', NULL, 'finance_executive', 'finance_controller', true, CURRENT_TIMESTAMP)
ON CONFLICT ("action") DO NOTHING;
