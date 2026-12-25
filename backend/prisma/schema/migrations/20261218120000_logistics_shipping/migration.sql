-- Warehouse and Logistics, part 2: courier partners, shipments, manifests, riders, return inspection.

-- AlterEnum
ALTER TYPE "OtpPurpose" ADD VALUE IF NOT EXISTS 'DELIVERY';

-- CreateEnum
CREATE TYPE "CourierKind" AS ENUM ('COURIER', 'HYPERLOCAL');
CREATE TYPE "RateZone" AS ENUM ('LOCAL', 'REGIONAL', 'METRO', 'NATIONAL', 'SPECIAL');
CREATE TYPE "ShipmentMode" AS ENUM ('COURIER', 'HYPERLOCAL');
CREATE TYPE "ShipmentDirection" AS ENUM ('FORWARD', 'REVERSE');
CREATE TYPE "ShipmentStatus" AS ENUM ('BOOKED', 'MANIFESTED', 'READY_FOR_RIDER', 'ASSIGNED', 'PICKED_UP', 'IN_TRANSIT', 'OUT_FOR_DELIVERY', 'DELIVERED', 'FAILED_ATTEMPT', 'RTO_INITIATED', 'RTO_DELIVERED', 'LOST', 'CANCELLED');
CREATE TYPE "ManifestStatus" AS ENUM ('OPEN', 'HANDED_OVER');

-- CreateTable
CREATE TABLE "courier_partners" (
    "id" UUID NOT NULL,
    "code" VARCHAR(20) NOT NULL,
    "name" VARCHAR(60) NOT NULL,
    "kind" "CourierKind" NOT NULL DEFAULT 'COURIER',
    "tracking_url" VARCHAR(300),
    "supports_cod" BOOLEAN NOT NULL DEFAULT true,
    "priority" INTEGER NOT NULL DEFAULT 1,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "webhook_secret_enc" TEXT,
    "webhook_secret_set_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "courier_partners_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "rate_cards" (
    "id" UUID NOT NULL,
    "courier_id" UUID NOT NULL,
    "zone" "RateZone" NOT NULL,
    "base_weight_grams" INTEGER NOT NULL DEFAULT 500,
    "base_paise" INTEGER NOT NULL,
    "extra_per_slab_paise" INTEGER NOT NULL,
    "cod_flat_paise" INTEGER NOT NULL DEFAULT 0,
    "cod_percent_bps" INTEGER NOT NULL DEFAULT 0,
    "rto_percent" INTEGER NOT NULL DEFAULT 100,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "rate_cards_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "courier_pincodes" (
    "courier_id" UUID NOT NULL,
    "pincode" CHAR(6) NOT NULL,
    "prepaid" BOOLEAN NOT NULL DEFAULT true,
    "cod" BOOLEAN NOT NULL DEFAULT true,
    "pickup" BOOLEAN NOT NULL DEFAULT false,
    "tat_days" INTEGER NOT NULL DEFAULT 4,
    CONSTRAINT "courier_pincodes_pkey" PRIMARY KEY ("courier_id", "pincode")
);

CREATE TABLE "shipments" (
    "id" UUID NOT NULL,
    "shipment_number" VARCHAR(24) NOT NULL,
    "direction" "ShipmentDirection" NOT NULL DEFAULT 'FORWARD',
    "mode" "ShipmentMode" NOT NULL,
    "status" "ShipmentStatus" NOT NULL,
    "warehouse_id" UUID NOT NULL,
    "courier_id" UUID,
    "awb" VARCHAR(40),
    "pick_list_id" UUID,
    "return_id" UUID,
    "source_type" VARCHAR(6) NOT NULL,
    "source_id" UUID NOT NULL,
    "source_number" VARCHAR(30) NOT NULL,
    "ship_to" VARCHAR(200),
    "to_pincode" CHAR(6),
    "to_city" VARCHAR(80),
    "contact_phone" VARCHAR(20),
    "packages" INTEGER NOT NULL DEFAULT 1,
    "weight_grams" INTEGER,
    "value_paise" INTEGER NOT NULL DEFAULT 0,
    "cod_paise" INTEGER NOT NULL DEFAULT 0,
    "freight_paise" INTEGER,
    "eway_bill" VARCHAR(12),
    "eway_closed_at" TIMESTAMP(3),
    "manifest_id" UUID,
    "rider_id" UUID,
    "otp_enc" TEXT,
    "otp_attempts" INTEGER NOT NULL DEFAULT 0,
    "pod_key" VARCHAR(200),
    "pod_name" VARCHAR(80),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "failure_reason" VARCHAR(300),
    "next_attempt_on" DATE,
    "expected_by" TIMESTAMP(3),
    "picked_up_at" TIMESTAMP(3),
    "delivered_at" TIMESTAMP(3),
    "rto_at" TIMESTAMP(3),
    "last_event_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "shipments_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "shipment_tracking" (
    "id" UUID NOT NULL,
    "shipment_id" UUID NOT NULL,
    "status" "ShipmentStatus" NOT NULL,
    "note" VARCHAR(300),
    "location" VARCHAR(120),
    "source" VARCHAR(10) NOT NULL,
    "external_id" VARCHAR(80),
    "actor_name" VARCHAR(100),
    "occurred_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "shipment_tracking_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "pickup_manifests" (
    "id" UUID NOT NULL,
    "manifest_number" VARCHAR(24) NOT NULL,
    "warehouse_id" UUID NOT NULL,
    "courier_id" UUID NOT NULL,
    "status" "ManifestStatus" NOT NULL DEFAULT 'OPEN',
    "handed_to" VARCHAR(80),
    "vehicle_number" VARCHAR(20),
    "handed_over_at" TIMESTAMP(3),
    "created_by_name" VARCHAR(100),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "pickup_manifests_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "riders" (
    "id" UUID NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "mobile" VARCHAR(20) NOT NULL,
    "user_id" UUID,
    "warehouse_id" UUID,
    "vehicle" VARCHAR(40),
    "active" BOOLEAN NOT NULL DEFAULT true,
    "online" BOOLEAN NOT NULL DEFAULT false,
    "last_lat" DOUBLE PRECISION,
    "last_lng" DOUBLE PRECISION,
    "last_seen_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "riders_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "return_inspections" (
    "id" UUID NOT NULL,
    "return_id" UUID NOT NULL,
    "warehouse_id" UUID NOT NULL,
    "lines" JSONB NOT NULL,
    "restocked" INTEGER NOT NULL DEFAULT 0,
    "refurbish" INTEGER NOT NULL DEFAULT 0,
    "scrapped" INTEGER NOT NULL DEFAULT 0,
    "note" VARCHAR(300),
    "inspected_by" VARCHAR(100),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "return_inspections_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "courier_partners_code_key" ON "courier_partners"("code");
CREATE UNIQUE INDEX "rate_cards_courier_id_zone_key" ON "rate_cards"("courier_id", "zone");
CREATE INDEX "courier_pincodes_pincode_idx" ON "courier_pincodes"("pincode");
CREATE UNIQUE INDEX "shipments_shipment_number_key" ON "shipments"("shipment_number");
CREATE UNIQUE INDEX "shipments_pick_list_id_key" ON "shipments"("pick_list_id");
CREATE UNIQUE INDEX "shipments_courier_id_awb_key" ON "shipments"("courier_id", "awb");
CREATE INDEX "shipments_status_last_event_at_idx" ON "shipments"("status", "last_event_at");
CREATE INDEX "shipments_warehouse_id_status_idx" ON "shipments"("warehouse_id", "status");
CREATE INDEX "shipments_rider_id_status_idx" ON "shipments"("rider_id", "status");
CREATE INDEX "shipments_source_type_source_id_idx" ON "shipments"("source_type", "source_id");
CREATE INDEX "shipments_return_id_idx" ON "shipments"("return_id");
CREATE UNIQUE INDEX "shipment_tracking_shipment_id_external_id_key" ON "shipment_tracking"("shipment_id", "external_id");
CREATE INDEX "shipment_tracking_shipment_id_occurred_at_idx" ON "shipment_tracking"("shipment_id", "occurred_at");
CREATE UNIQUE INDEX "pickup_manifests_manifest_number_key" ON "pickup_manifests"("manifest_number");
CREATE INDEX "pickup_manifests_warehouse_id_status_idx" ON "pickup_manifests"("warehouse_id", "status");
CREATE UNIQUE INDEX "riders_mobile_key" ON "riders"("mobile");
CREATE UNIQUE INDEX "riders_user_id_key" ON "riders"("user_id");
CREATE INDEX "riders_warehouse_id_active_idx" ON "riders"("warehouse_id", "active");
CREATE UNIQUE INDEX "return_inspections_return_id_key" ON "return_inspections"("return_id");

-- AddForeignKey
ALTER TABLE "rate_cards" ADD CONSTRAINT "rate_cards_courier_id_fkey" FOREIGN KEY ("courier_id") REFERENCES "courier_partners"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "courier_pincodes" ADD CONSTRAINT "courier_pincodes_courier_id_fkey" FOREIGN KEY ("courier_id") REFERENCES "courier_partners"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "shipments" ADD CONSTRAINT "shipments_warehouse_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "warehouses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "shipments" ADD CONSTRAINT "shipments_courier_id_fkey" FOREIGN KEY ("courier_id") REFERENCES "courier_partners"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "shipments" ADD CONSTRAINT "shipments_manifest_id_fkey" FOREIGN KEY ("manifest_id") REFERENCES "pickup_manifests"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "shipments" ADD CONSTRAINT "shipments_rider_id_fkey" FOREIGN KEY ("rider_id") REFERENCES "riders"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "shipment_tracking" ADD CONSTRAINT "shipment_tracking_shipment_id_fkey" FOREIGN KEY ("shipment_id") REFERENCES "shipments"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "pickup_manifests" ADD CONSTRAINT "pickup_manifests_courier_id_fkey" FOREIGN KEY ("courier_id") REFERENCES "courier_partners"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Couriers from Settings › Shipping, plus Trustlon's own rider fleet. Rate cards start as a
-- sensible default (edit them in Courier partners).
INSERT INTO "courier_partners" ("id", "code", "name", "kind", "tracking_url", "supports_cod", "priority", "updated_at") VALUES
  (gen_random_uuid(), 'DELHIVERY', 'Delhivery', 'COURIER', 'https://www.delhivery.com/track/package/{awb}', true, 1, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'BLUEDART', 'Blue Dart', 'COURIER', 'https://www.bluedart.com/tracking?awb={awb}', true, 2, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'XPRESSBEES', 'Xpressbees', 'COURIER', 'https://www.xpressbees.com/shipment/tracking?awbNo={awb}', true, 3, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'TRUSTLON_RIDERS', 'Trustlon riders', 'HYPERLOCAL', NULL, true, 1, CURRENT_TIMESTAMP)
ON CONFLICT ("code") DO NOTHING;

INSERT INTO "rate_cards" ("id", "courier_id", "zone", "base_weight_grams", "base_paise", "extra_per_slab_paise", "cod_flat_paise", "cod_percent_bps", "rto_percent", "updated_at")
SELECT gen_random_uuid(), c."id", z.zone::"RateZone", 500, z.base + c.priority * 200, z.extra, 3500, 150, 100, CURRENT_TIMESTAMP
FROM "courier_partners" c
CROSS JOIN (VALUES ('LOCAL', 3500, 2500), ('REGIONAL', 4500, 3500), ('METRO', 5500, 4500), ('NATIONAL', 6500, 5500), ('SPECIAL', 9000, 7500)) AS z(zone, base, extra)
WHERE c."kind" = 'COURIER'
ON CONFLICT ("courier_id", "zone") DO NOTHING;

INSERT INTO "rate_cards" ("id", "courier_id", "zone", "base_weight_grams", "base_paise", "extra_per_slab_paise", "cod_flat_paise", "cod_percent_bps", "rto_percent", "updated_at")
SELECT gen_random_uuid(), c."id", 'LOCAL', 5000, 4000, 1000, 0, 0, 50, CURRENT_TIMESTAMP
FROM "courier_partners" c WHERE c."code" = 'TRUSTLON_RIDERS'
ON CONFLICT ("courier_id", "zone") DO NOTHING;

-- Section permissions for the warehouse roles (SRS Module 5 role table), and the rider role.
UPDATE "roles" SET "permissions" = ARRAY['dashboard:view', 'logistics:view', 'logistics:create', 'logistics:edit', 'logistics:approve', 'logistics:export', 'shipments:view', 'shipments:create', 'shipments:edit', 'shipments:export', 'couriers:view', 'orders:view']::TEXT[], "updated_at" = CURRENT_TIMESTAMP WHERE "key" = 'warehouse_manager' AND "is_system";
UPDATE "roles" SET "permissions" = ARRAY['dashboard:view', 'logistics:view', 'logistics:create', 'logistics:edit', 'couriers:view']::TEXT[], "updated_at" = CURRENT_TIMESTAMP WHERE "key" = 'inbound_operator' AND "is_system";
UPDATE "roles" SET "permissions" = ARRAY['dashboard:view', 'logistics:view', 'logistics:edit']::TEXT[], "updated_at" = CURRENT_TIMESTAMP WHERE "key" = 'picker_packer' AND "is_system";
UPDATE "roles" SET "permissions" = ARRAY['dashboard:view', 'logistics:view', 'logistics:edit', 'shipments:view', 'shipments:create', 'shipments:edit', 'couriers:view', 'orders:view']::TEXT[], "updated_at" = CURRENT_TIMESTAMP WHERE "key" = 'dispatch_coordinator' AND "is_system";
UPDATE "roles" SET "permissions" = ARRAY['dashboard:view', 'logistics:view', 'logistics:export', 'shipments:view', 'shipments:export', 'couriers:view', 'couriers:create', 'couriers:edit', 'couriers:export']::TEXT[], "updated_at" = CURRENT_TIMESTAMP WHERE "key" = 'logistics_admin' AND "is_system";

INSERT INTO "roles" ("id", "key", "name", "description", "panel", "is_system", "permissions", "updated_at")
SELECT gen_random_uuid(), 'rider', 'Rider', 'Own trips in the rider app: pickup scan, OTP and proof of delivery.', 'WAREHOUSE_LOGISTICS', true, ARRAY['trips:view', 'trips:edit']::TEXT[], CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM "roles" x WHERE x."key" = 'rider');
