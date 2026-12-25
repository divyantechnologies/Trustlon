-- Warehouse and Logistics, part 3: Fulfilled by Trustlon (multi-channel fulfilment), product
-- fulfilment badges, store stock sync and cash-on-delivery tracking.

-- CreateEnum
CREATE TYPE "FulfilmentChannel" AS ENUM ('OWN_WEBSITE', 'AMAZON', 'FLIPKART', 'MEESHO', 'OFFLINE', 'OTHER');
CREATE TYPE "FulfilmentSpeed" AS ENUM ('STANDARD', 'EXPEDITED', 'PRIORITY');
CREATE TYPE "FulfilmentStatus" AS ENUM ('ON_HOLD', 'PROCESSING', 'UNFULFILLABLE', 'SHIPPED', 'DELIVERED', 'RETURNED', 'CANCELLED');
CREATE TYPE "BadgeStatus" AS ENUM ('ACTIVE', 'NOT_APPLICABLE', 'EXPIRED');
CREATE TYPE "CodStatus" AS ENUM ('NONE', 'PENDING', 'COLLECTED', 'REMITTED');

-- AlterTable
ALTER TABLE "shipments" ADD COLUMN "payment_mode" VARCHAR(7) NOT NULL DEFAULT 'PREPAID',
ADD COLUMN "cod_status" "CodStatus" NOT NULL DEFAULT 'NONE',
ADD COLUMN "cod_collected_at" TIMESTAMP(3),
ADD COLUMN "cod_remitted_at" TIMESTAMP(3),
ADD COLUMN "cod_remittance_ref" VARCHAR(60);

-- Shipments booked before this change: cash on delivery if there was cash to collect.
UPDATE "shipments" SET "payment_mode" = 'COD',
  "cod_status" = CASE WHEN "status" = 'DELIVERED' THEN 'COLLECTED'::"CodStatus" ELSE 'PENDING'::"CodStatus" END,
  "cod_collected_at" = CASE WHEN "status" = 'DELIVERED' THEN "delivered_at" ELSE NULL END
WHERE "cod_paise" > 0;

-- CreateTable
CREATE TABLE "fulfilment_orders" (
    "id" UUID NOT NULL,
    "order_number" VARCHAR(24) NOT NULL,
    "organization_id" UUID NOT NULL,
    "channel" "FulfilmentChannel" NOT NULL,
    "channel_order_ref" VARCHAR(60) NOT NULL,
    "speed" "FulfilmentSpeed" NOT NULL DEFAULT 'STANDARD',
    "status" "FulfilmentStatus" NOT NULL,
    "payment_mode" VARCHAR(7) NOT NULL,
    "cod_paise" INTEGER NOT NULL DEFAULT 0,
    "value_paise" INTEGER NOT NULL DEFAULT 0,
    "fee_paise" INTEGER NOT NULL DEFAULT 0,
    "warehouse_id" UUID,
    "ship_to_name" VARCHAR(100) NOT NULL,
    "ship_to_phone" VARCHAR(20) NOT NULL,
    "ship_to_line1" VARCHAR(200) NOT NULL,
    "ship_to_line2" VARCHAR(200),
    "ship_to_city" VARCHAR(80) NOT NULL,
    "ship_to_state" VARCHAR(60) NOT NULL,
    "ship_to_pincode" CHAR(6) NOT NULL,
    "hold_reason" VARCHAR(300),
    "cancel_reason" VARCHAR(300),
    "created_by_name" VARCHAR(100),
    "shipped_at" TIMESTAMP(3),
    "delivered_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "fulfilment_orders_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "fulfilment_lines" (
    "id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "product_name" VARCHAR(200) NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unit_price_paise" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "fulfilment_lines_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "fulfilment_skus" (
    "product_id" UUID NOT NULL,
    "sync_enabled" BOOLEAN NOT NULL DEFAULT true,
    "safety_stock" INTEGER NOT NULL DEFAULT 0,
    "last_synced_stock" INTEGER,
    "last_synced_at" TIMESTAMP(3),
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "fulfilment_skus_pkey" PRIMARY KEY ("product_id")
);

CREATE TABLE "product_badges" (
    "id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "badge" VARCHAR(30) NOT NULL,
    "status" "BadgeStatus" NOT NULL,
    "reason" VARCHAR(200) NOT NULL,
    "valid_until" TIMESTAMP(3),
    "activated_at" TIMESTAMP(3),
    "expired_at" TIMESTAMP(3),
    "checked_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "product_badges_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "shipments_cod_status_idx" ON "shipments"("cod_status");
CREATE UNIQUE INDEX "fulfilment_orders_order_number_key" ON "fulfilment_orders"("order_number");
CREATE UNIQUE INDEX "fulfilment_orders_organization_id_channel_channel_order_ref_key" ON "fulfilment_orders"("organization_id", "channel", "channel_order_ref");
CREATE INDEX "fulfilment_orders_status_created_at_idx" ON "fulfilment_orders"("status", "created_at");
CREATE INDEX "fulfilment_orders_warehouse_id_status_idx" ON "fulfilment_orders"("warehouse_id", "status");
CREATE INDEX "fulfilment_lines_order_id_idx" ON "fulfilment_lines"("order_id");
CREATE INDEX "fulfilment_lines_product_id_idx" ON "fulfilment_lines"("product_id");
CREATE UNIQUE INDEX "product_badges_product_id_badge_key" ON "product_badges"("product_id", "badge");
CREATE INDEX "product_badges_badge_status_idx" ON "product_badges"("badge", "status");

-- AddForeignKey
ALTER TABLE "fulfilment_lines" ADD CONSTRAINT "fulfilment_lines_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "fulfilment_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Products already in a warehouse get a fulfilment record so their store stock can follow it.
INSERT INTO "fulfilment_skus" ("product_id", "updated_at")
SELECT DISTINCT l."product_id", CURRENT_TIMESTAMP FROM "stock_lots" l WHERE l."product_id" IS NOT NULL
ON CONFLICT DO NOTHING;
