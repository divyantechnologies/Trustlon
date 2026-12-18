-- Trustlon ID for every organization (TLB… brand, TLP… partner, TLA… platform).
CREATE SEQUENCE "organization_trustlon_id_seq" START WITH 100000;

ALTER TABLE "organizations" ADD COLUMN "trustlon_id" VARCHAR(12);

UPDATE "organizations" o
SET "trustlon_id" = x."trustlon_id"
FROM (
    SELECT "id",
           CASE "org_type" WHEN 'BRAND' THEN 'TLB' WHEN 'PARTNER' THEN 'TLP' ELSE 'TLA' END
             || nextval('organization_trustlon_id_seq')::text AS "trustlon_id"
    FROM (SELECT "id", "org_type" FROM "organizations"
          ORDER BY CASE WHEN "org_type" = 'PLATFORM' THEN 0 ELSE 1 END, "created_at", "id") ordered
) x
WHERE x."id" = o."id";

ALTER TABLE "organizations" ALTER COLUMN "trustlon_id" SET NOT NULL;

CREATE UNIQUE INDEX "organizations_trustlon_id_key" ON "organizations"("trustlon_id");

-- CreateEnum
CREATE TYPE "PurchaseOrderStatus" AS ENUM ('PLACED', 'ACCEPTED', 'DISPATCHED', 'RECEIVED', 'CANCELLED');
CREATE TYPE "ScanResult" AS ENUM ('GENUINE', 'UNKNOWN_CODE', 'DUPLICATE', 'RECALLED', 'REVOKED_KEY');
CREATE TYPE "ScanAlertReason" AS ENUM ('MANY_SCANS', 'MANY_CITIES', 'UNKNOWN_CODE', 'RECALLED_UNIT', 'REVOKED_KEY');
CREATE TYPE "ScanAlertStatus" AS ENUM ('OPEN', 'INVESTIGATING', 'CLOSED');
CREATE TYPE "RecallSeverity" AS ENUM ('LOW', 'MEDIUM', 'HIGH');
CREATE TYPE "RecallStatus" AS ENUM ('ACTIVE', 'CLOSED');
CREATE TYPE "PlatformInvoiceStatus" AS ENUM ('ISSUED', 'PAID', 'VOID');

-- CreateTable
CREATE TABLE "purchase_orders" (
    "id" UUID NOT NULL,
    "po_number" VARCHAR(24) NOT NULL,
    "brand_id" UUID NOT NULL,
    "partner_id" UUID NOT NULL,
    "status" "PurchaseOrderStatus" NOT NULL DEFAULT 'PLACED',
    "total_paise" INTEGER NOT NULL,
    "units" INTEGER NOT NULL,
    "expected_on" DATE,
    "note" VARCHAR(500),
    "cancel_reason" VARCHAR(300),
    "accepted_at" TIMESTAMP(3),
    "dispatched_at" TIMESTAMP(3),
    "received_at" TIMESTAMP(3),
    "cancelled_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "purchase_orders_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "purchase_order_items" (
    "id" UUID NOT NULL,
    "purchase_order_id" UUID NOT NULL,
    "product_id" UUID,
    "name" VARCHAR(200) NOT NULL,
    "sku" VARCHAR(64),
    "quantity" INTEGER NOT NULL,
    "received_quantity" INTEGER NOT NULL DEFAULT 0,
    "unit_price_paise" INTEGER NOT NULL,

    CONSTRAINT "purchase_order_items_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "serialized_units" (
    "id" UUID NOT NULL,
    "code" VARCHAR(64) NOT NULL,
    "organization_id" UUID NOT NULL,
    "product_id" UUID,
    "product_name" VARCHAR(200),
    "batch" VARCHAR(60),
    "key_fingerprint" VARCHAR(64),
    "label_vendor_id" UUID,
    "issued_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "first_scanned_at" TIMESTAMP(3),

    CONSTRAINT "serialized_units_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "product_scans" (
    "id" UUID NOT NULL,
    "code" VARCHAR(64) NOT NULL,
    "organization_id" UUID,
    "product_id" UUID,
    "result" "ScanResult" NOT NULL,
    "pincode" VARCHAR(6),
    "city" VARCHAR(80),
    "state" VARCHAR(60),
    "latitude" DOUBLE PRECISION,
    "longitude" DOUBLE PRECISION,
    "device_hash" VARCHAR(64),
    "user_id" UUID,
    "scanned_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "product_scans_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "scan_alerts" (
    "id" UUID NOT NULL,
    "code" VARCHAR(64) NOT NULL,
    "reason" "ScanAlertReason" NOT NULL,
    "organization_id" UUID,
    "product_id" UUID,
    "scan_count" INTEGER NOT NULL DEFAULT 1,
    "city_count" INTEGER NOT NULL DEFAULT 1,
    "cities" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "first_scan_at" TIMESTAMP(3) NOT NULL,
    "last_scan_at" TIMESTAMP(3) NOT NULL,
    "status" "ScanAlertStatus" NOT NULL DEFAULT 'OPEN',
    "note" VARCHAR(500),
    "handled_by_id" UUID,
    "handled_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "scan_alerts_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "recalls" (
    "id" UUID NOT NULL,
    "recall_number" VARCHAR(24) NOT NULL,
    "organization_id" UUID NOT NULL,
    "product_id" UUID,
    "product_name" VARCHAR(200),
    "batch" VARCHAR(60),
    "title" VARCHAR(160) NOT NULL,
    "reason" VARCHAR(1000) NOT NULL,
    "severity" "RecallSeverity" NOT NULL DEFAULT 'MEDIUM',
    "status" "RecallStatus" NOT NULL DEFAULT 'ACTIVE',
    "stop_sales" BOOLEAN NOT NULL DEFAULT true,
    "paused_product" BOOLEAN NOT NULL DEFAULT false,
    "started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closed_at" TIMESTAMP(3),
    "close_note" VARCHAR(500),
    "created_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "recalls_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "gateway_settlements" (
    "id" UUID NOT NULL,
    "gateway" VARCHAR(20) NOT NULL DEFAULT 'RAZORPAY',
    "payment_id" VARCHAR(60) NOT NULL,
    "amount_paise" INTEGER NOT NULL,
    "fee_paise" INTEGER NOT NULL DEFAULT 0,
    "tax_paise" INTEGER NOT NULL DEFAULT 0,
    "settled_paise" INTEGER NOT NULL,
    "utr" VARCHAR(40),
    "settled_at" TIMESTAMP(3),
    "batch_name" VARCHAR(120),
    "imported_by_id" UUID,
    "imported_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "gateway_settlements_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "platform_invoices" (
    "id" UUID NOT NULL,
    "invoice_number" VARCHAR(24) NOT NULL,
    "organization_id" UUID NOT NULL,
    "period" VARCHAR(7) NOT NULL,
    "lines" JSONB NOT NULL,
    "subtotal_paise" INTEGER NOT NULL,
    "gst_paise" INTEGER NOT NULL,
    "total_paise" INTEGER NOT NULL,
    "status" "PlatformInvoiceStatus" NOT NULL DEFAULT 'ISSUED',
    "issued_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "due_on" DATE NOT NULL,
    "paid_at" TIMESTAMP(3),
    "payment_reference" VARCHAR(80),
    "void_reason" VARCHAR(300),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "platform_invoices_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "purchase_orders_po_number_key" ON "purchase_orders"("po_number");
CREATE INDEX "purchase_orders_status_created_at_idx" ON "purchase_orders"("status", "created_at");
CREATE INDEX "purchase_orders_brand_id_created_at_idx" ON "purchase_orders"("brand_id", "created_at");
CREATE INDEX "purchase_orders_partner_id_created_at_idx" ON "purchase_orders"("partner_id", "created_at");
CREATE INDEX "purchase_order_items_purchase_order_id_idx" ON "purchase_order_items"("purchase_order_id");
CREATE UNIQUE INDEX "serialized_units_code_key" ON "serialized_units"("code");
CREATE INDEX "serialized_units_organization_id_issued_at_idx" ON "serialized_units"("organization_id", "issued_at");
CREATE INDEX "serialized_units_product_id_batch_idx" ON "serialized_units"("product_id", "batch");
CREATE INDEX "product_scans_scanned_at_idx" ON "product_scans"("scanned_at");
CREATE INDEX "product_scans_code_scanned_at_idx" ON "product_scans"("code", "scanned_at");
CREATE INDEX "product_scans_organization_id_scanned_at_idx" ON "product_scans"("organization_id", "scanned_at");
CREATE UNIQUE INDEX "scan_alerts_code_reason_key" ON "scan_alerts"("code", "reason");
CREATE INDEX "scan_alerts_status_last_scan_at_idx" ON "scan_alerts"("status", "last_scan_at");
CREATE UNIQUE INDEX "recalls_recall_number_key" ON "recalls"("recall_number");
CREATE INDEX "recalls_status_started_at_idx" ON "recalls"("status", "started_at");
CREATE INDEX "recalls_product_id_batch_idx" ON "recalls"("product_id", "batch");
CREATE UNIQUE INDEX "gateway_settlements_payment_id_key" ON "gateway_settlements"("payment_id");
CREATE INDEX "gateway_settlements_settled_at_idx" ON "gateway_settlements"("settled_at");
CREATE UNIQUE INDEX "platform_invoices_invoice_number_key" ON "platform_invoices"("invoice_number");
CREATE INDEX "platform_invoices_organization_id_period_idx" ON "platform_invoices"("organization_id", "period");
CREATE INDEX "platform_invoices_status_issued_at_idx" ON "platform_invoices"("status", "issued_at");

-- AddForeignKey
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_brand_id_fkey" FOREIGN KEY ("brand_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_partner_id_fkey" FOREIGN KEY ("partner_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "purchase_order_items" ADD CONSTRAINT "purchase_order_items_purchase_order_id_fkey" FOREIGN KEY ("purchase_order_id") REFERENCES "purchase_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "serialized_units" ADD CONSTRAINT "serialized_units_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "product_scans" ADD CONSTRAINT "product_scans_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "scan_alerts" ADD CONSTRAINT "scan_alerts_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "recalls" ADD CONSTRAINT "recalls_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "platform_invoices" ADD CONSTRAINT "platform_invoices_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
