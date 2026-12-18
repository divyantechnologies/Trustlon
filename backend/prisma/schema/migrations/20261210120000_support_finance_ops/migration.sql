-- CreateEnum
CREATE TYPE "ReassignmentKind" AS ENUM ('MANUAL', 'TO_OFFICIAL_STORE', 'AUTO');
CREATE TYPE "PayoutRunStatus" AS ENUM ('PENDING_APPROVAL', 'APPROVED', 'PAID', 'CANCELLED');
CREATE TYPE "ChargebackStatus" AS ENUM ('OPEN', 'EVIDENCE_SUBMITTED', 'WON', 'LOST');

-- CreateTable
CREATE TABLE "order_reassignments" (
    "id" UUID NOT NULL,
    "sub_order_id" UUID NOT NULL,
    "sub_order_number" VARCHAR(24) NOT NULL,
    "kind" "ReassignmentKind" NOT NULL,
    "from_vendor_id" UUID NOT NULL,
    "from_vendor_name" VARCHAR(120) NOT NULL,
    "to_vendor_id" UUID NOT NULL,
    "to_vendor_name" VARCHAR(120) NOT NULL,
    "reason" VARCHAR(300) NOT NULL,
    "by_id" UUID,
    "by_name" VARCHAR(100),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "order_reassignments_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "canned_replies" (
    "id" UUID NOT NULL,
    "title" VARCHAR(80) NOT NULL,
    "body" VARCHAR(2000) NOT NULL,
    "category" VARCHAR(20),
    "uses" INTEGER NOT NULL DEFAULT 0,
    "created_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "canned_replies_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "payout_runs" (
    "id" UUID NOT NULL,
    "run_number" VARCHAR(24) NOT NULL,
    "status" "PayoutRunStatus" NOT NULL DEFAULT 'PENDING_APPROVAL',
    "cutoff_on" DATE NOT NULL,
    "partners" INTEGER NOT NULL,
    "sub_orders" INTEGER NOT NULL,
    "gross_paise" INTEGER NOT NULL,
    "deductions_paise" INTEGER NOT NULL,
    "net_paise" INTEGER NOT NULL,
    "note" VARCHAR(300),
    "created_by_id" UUID,
    "created_by_name" VARCHAR(100),
    "approved_at" TIMESTAMP(3),
    "paid_at" TIMESTAMP(3),
    "cancelled_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "payout_runs_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "payout_lines" (
    "id" UUID NOT NULL,
    "run_id" UUID NOT NULL,
    "vendor_id" UUID NOT NULL,
    "vendor_name" VARCHAR(120) NOT NULL,
    "sub_orders" INTEGER NOT NULL,
    "gross_paise" INTEGER NOT NULL,
    "commission_paise" INTEGER NOT NULL,
    "gateway_fee_paise" INTEGER NOT NULL,
    "gst_on_fees_paise" INTEGER NOT NULL,
    "tcs_paise" INTEGER NOT NULL,
    "tds_paise" INTEGER NOT NULL,
    "net_paise" INTEGER NOT NULL,
    "utr" VARCHAR(40),
    "paid_at" TIMESTAMP(3),

    CONSTRAINT "payout_lines_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "payout_items" (
    "id" UUID NOT NULL,
    "run_id" UUID NOT NULL,
    "line_id" UUID NOT NULL,
    "sub_order_id" UUID NOT NULL,
    "net_paise" INTEGER NOT NULL,

    CONSTRAINT "payout_items_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "chargebacks" (
    "id" UUID NOT NULL,
    "payment_id" VARCHAR(60) NOT NULL,
    "order_id" UUID,
    "order_number" VARCHAR(20),
    "amount_paise" INTEGER NOT NULL,
    "reason" VARCHAR(300) NOT NULL,
    "status" "ChargebackStatus" NOT NULL DEFAULT 'OPEN',
    "respond_by" DATE NOT NULL,
    "evidence" VARCHAR(1000),
    "outcome_note" VARCHAR(300),
    "created_by_id" UUID,
    "closed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "chargebacks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "order_reassignments_created_at_idx" ON "order_reassignments"("created_at");
CREATE INDEX "order_reassignments_sub_order_id_idx" ON "order_reassignments"("sub_order_id");
CREATE INDEX "canned_replies_category_idx" ON "canned_replies"("category");
CREATE UNIQUE INDEX "payout_runs_run_number_key" ON "payout_runs"("run_number");
CREATE INDEX "payout_runs_status_created_at_idx" ON "payout_runs"("status", "created_at");
CREATE INDEX "payout_lines_run_id_idx" ON "payout_lines"("run_id");
CREATE INDEX "payout_lines_vendor_id_idx" ON "payout_lines"("vendor_id");
CREATE UNIQUE INDEX "payout_items_sub_order_id_key" ON "payout_items"("sub_order_id");
CREATE INDEX "payout_items_run_id_idx" ON "payout_items"("run_id");
CREATE INDEX "payout_items_line_id_idx" ON "payout_items"("line_id");
CREATE INDEX "chargebacks_status_respond_by_idx" ON "chargebacks"("status", "respond_by");
CREATE INDEX "chargebacks_payment_id_idx" ON "chargebacks"("payment_id");

-- AddForeignKey
ALTER TABLE "payout_lines" ADD CONSTRAINT "payout_lines_run_id_fkey" FOREIGN KEY ("run_id") REFERENCES "payout_runs"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "payout_items" ADD CONSTRAINT "payout_items_run_id_fkey" FOREIGN KEY ("run_id") REFERENCES "payout_runs"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "payout_items" ADD CONSTRAINT "payout_items_line_id_fkey" FOREIGN KEY ("line_id") REFERENCES "payout_lines"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Starter replies for the support team.
INSERT INTO "canned_replies" ("id", "title", "body", "category", "updated_at") VALUES
  (gen_random_uuid(), 'Order delayed', 'Sorry your order is taking longer than promised. We have asked the seller for an update and will write back within 24 hours.', 'DELIVERY', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'Refund started', 'Your refund has been started. It reaches your original payment method within 5 to 7 working days.', 'RETURN_REFUND', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'Need a photo', 'Could you share a clear photo of the product and its label? It helps us sort this out quickly.', 'PRODUCT', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'Payment debited, no order', 'If money was taken but the order was not placed, it is refunded automatically within 5 working days. Please share the transaction ID if it is not.', 'PAYMENT', CURRENT_TIMESTAMP);
