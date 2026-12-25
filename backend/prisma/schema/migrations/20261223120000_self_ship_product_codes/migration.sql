-- Warehouse and Logistics, part 4: self-ship (seller packs and ships), product SKU and
-- TUIN (Trustlon Unique Identification Number).

-- TUIN: "TU" and 8 characters from an alphabet without look-alikes (no I, L, O, U, 0, 1).
CREATE OR REPLACE FUNCTION trustlon_tuin() RETURNS VARCHAR(10) AS $$
DECLARE
  alphabet CONSTANT TEXT := '23456789ABCDEFGHJKMNPQRSTVWXYZ';
  result TEXT := 'TU';
BEGIN
  FOR i IN 1..8 LOOP
    result := result || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1);
  END LOOP;
  RETURN result;
END;
$$ LANGUAGE plpgsql VOLATILE;

-- CreateEnum
CREATE TYPE "FulfilledBy" AS ENUM ('TRUSTLON', 'SELLER');
CREATE TYPE "SelfShipMethod" AS ENUM ('TRUSTLON_COURIER', 'OWN_COURIER');
CREATE TYPE "SelfShipStage" AS ENUM ('NEW', 'ACCEPTED', 'PACKED', 'PICKUP_SCHEDULED', 'SHIPPED', 'OUT_FOR_DELIVERY', 'DELIVERED', 'FAILED_ATTEMPT', 'RTO_IN_TRANSIT', 'RTO_DELIVERED', 'LOST', 'CANCELLED');

-- Products: SKU (per seller) and TUIN (platform-wide).
ALTER TABLE "products" ADD COLUMN "sku" VARCHAR(64),
ADD COLUMN "tuin" VARCHAR(10);
CREATE UNIQUE INDEX "products_tuin_key" ON "products"("tuin");
CREATE UNIQUE INDEX "products_vendor_id_sku_key" ON "products"("vendor_id", "sku");

DO $$
DECLARE
  p RECORD;
BEGIN
  FOR p IN SELECT "id" FROM "products" WHERE "tuin" IS NULL LOOP
    LOOP
      BEGIN
        UPDATE "products" SET "tuin" = trustlon_tuin() WHERE "id" = p."id";
        EXIT;
      EXCEPTION WHEN unique_violation THEN
        -- Drew a TUIN already in use; draw again.
      END;
    END LOOP;
  END LOOP;
END $$;

ALTER TABLE "products" ALTER COLUMN "tuin" SET DEFAULT trustlon_tuin(),
ALTER COLUMN "tuin" SET NOT NULL;

-- Vendors: self-ship settings.
ALTER TABLE "vendors" ADD COLUMN "self_ship" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "handling_days" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN "accept_within_hours" INTEGER NOT NULL DEFAULT 24,
ADD COLUMN "self_ship_cod" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN "self_ship_method" "SelfShipMethod" NOT NULL DEFAULT 'TRUSTLON_COURIER',
ADD COLUMN "pickup_contact_name" VARCHAR(80),
ADD COLUMN "pickup_phone" VARCHAR(16);

-- Sub-orders: who ships.
ALTER TABLE "sub_orders" ADD COLUMN "fulfilled_by" "FulfilledBy" NOT NULL DEFAULT 'TRUSTLON';
CREATE INDEX "sub_orders_fulfilled_by_status_idx" ON "sub_orders"("fulfilled_by", "status");

-- CreateTable
CREATE TABLE "seller_shipments" (
    "sub_order_id" UUID NOT NULL,
    "vendor_id" UUID NOT NULL,
    "stage" "SelfShipStage" NOT NULL DEFAULT 'NEW',
    "accept_by" TIMESTAMP(3) NOT NULL,
    "dispatch_by" TIMESTAMP(3) NOT NULL,
    "accepted_at" TIMESTAMP(3),
    "late_accept" BOOLEAN NOT NULL DEFAULT false,
    "packed_at" TIMESTAMP(3),
    "weight_grams" INTEGER,
    "length_cm" INTEGER,
    "width_cm" INTEGER,
    "height_cm" INTEGER,
    "boxes" INTEGER NOT NULL DEFAULT 1,
    "method" "SelfShipMethod",
    "courier_id" UUID,
    "courier_name" VARCHAR(60),
    "awb" VARCHAR(40),
    "tracking_url" VARCHAR(300),
    "freight_paise" INTEGER,
    "pickup_on" DATE,
    "shipped_at" TIMESTAMP(3),
    "late_dispatch" BOOLEAN NOT NULL DEFAULT false,
    "last_tracking_at" TIMESTAMP(3),
    "tracking_updates" INTEGER NOT NULL DEFAULT 0,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "failure_reason" VARCHAR(300),
    "delivered_at" TIMESTAMP(3),
    "received_by" VARCHAR(80),
    "promised_by" TIMESTAMP(3),
    "rto_at" TIMESTAMP(3),
    "payment_mode" VARCHAR(7) NOT NULL DEFAULT 'PREPAID',
    "cod_paise" INTEGER NOT NULL DEFAULT 0,
    "cod_status" "CodStatus" NOT NULL DEFAULT 'NONE',
    "cod_collected_at" TIMESTAMP(3),
    "cod_remitted_at" TIMESTAMP(3),
    "cod_remittance_ref" VARCHAR(60),
    "cancel_reason" VARCHAR(300),
    "cancelled_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "seller_shipments_pkey" PRIMARY KEY ("sub_order_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "seller_shipments_awb_key" ON "seller_shipments"("awb");
CREATE INDEX "seller_shipments_vendor_id_stage_idx" ON "seller_shipments"("vendor_id", "stage");
CREATE INDEX "seller_shipments_stage_dispatch_by_idx" ON "seller_shipments"("stage", "dispatch_by");
CREATE INDEX "seller_shipments_cod_status_idx" ON "seller_shipments"("cod_status");

-- AddForeignKey
ALTER TABLE "seller_shipments" ADD CONSTRAINT "seller_shipments_sub_order_id_fkey" FOREIGN KEY ("sub_order_id") REFERENCES "sub_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "seller_shipments" ADD CONSTRAINT "seller_shipments_vendor_id_fkey" FOREIGN KEY ("vendor_id") REFERENCES "vendors"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "seller_shipments" ADD CONSTRAINT "seller_shipments_courier_id_fkey" FOREIGN KEY ("courier_id") REFERENCES "courier_partners"("id") ON DELETE SET NULL ON UPDATE CASCADE;
