-- CreateEnum
CREATE TYPE "BinKind" AS ENUM ('RECEIVING', 'STORAGE', 'PICK', 'QUARANTINE', 'DISPATCH');
CREATE TYPE "StockLotStatus" AS ENUM ('AVAILABLE', 'QUALITY_HOLD', 'QUARANTINE', 'RECALL_HOLD');
CREATE TYPE "InboundStatus" AS ENUM ('EXPECTED', 'RECEIVING', 'RECEIVED', 'PUT_AWAY', 'CANCELLED');
CREATE TYPE "InboundSource" AS ENUM ('FACTORY', 'SUPPLIER', 'TRANSFER', 'RETURN');
CREATE TYPE "QcStatus" AS ENUM ('PENDING', 'PASSED', 'HELD', 'REJECTED');
CREATE TYPE "AdjustmentStatus" AS ENUM ('PENDING_APPROVAL', 'APPROVED', 'REJECTED');
CREATE TYPE "PickStatus" AS ENUM ('OPEN', 'PICKING', 'PICKED', 'PACKED', 'DISPATCHED', 'CANCELLED');

-- CreateTable
CREATE TABLE "warehouses" (
    "id" UUID NOT NULL,
    "code" VARCHAR(12) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "organization_id" UUID,
    "address" VARCHAR(300),
    "city" VARCHAR(80),
    "pincode" VARCHAR(6),
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "warehouses_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "bins" (
    "id" UUID NOT NULL,
    "warehouse_id" UUID NOT NULL,
    "code" VARCHAR(20) NOT NULL,
    "zone" VARCHAR(20) NOT NULL,
    "kind" "BinKind" NOT NULL DEFAULT 'STORAGE',
    "capacity" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "bins_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "stock_lots" (
    "id" UUID NOT NULL,
    "lot_code" VARCHAR(20) NOT NULL,
    "warehouse_id" UUID NOT NULL,
    "bin_id" UUID NOT NULL,
    "product_id" UUID,
    "product_name" VARCHAR(200) NOT NULL,
    "batch" VARCHAR(60),
    "expiry_on" DATE,
    "quantity" INTEGER NOT NULL,
    "status" "StockLotStatus" NOT NULL DEFAULT 'AVAILABLE',
    "hold_reason" VARCHAR(300),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "stock_lots_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "stock_movements" (
    "id" UUID NOT NULL,
    "warehouse_id" UUID NOT NULL,
    "lot_id" UUID,
    "kind" VARCHAR(12) NOT NULL,
    "quantity" INTEGER NOT NULL,
    "from_bin" VARCHAR(20),
    "to_bin" VARCHAR(20),
    "reference" VARCHAR(40),
    "note" VARCHAR(300),
    "actor_id" UUID,
    "actor_name" VARCHAR(100),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "stock_movements_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "inbound_receipts" (
    "id" UUID NOT NULL,
    "receipt_number" VARCHAR(20) NOT NULL,
    "warehouse_id" UUID NOT NULL,
    "source" "InboundSource" NOT NULL DEFAULT 'SUPPLIER',
    "supplier_name" VARCHAR(160) NOT NULL,
    "reference" VARCHAR(60),
    "expected_on" DATE NOT NULL,
    "status" "InboundStatus" NOT NULL DEFAULT 'EXPECTED',
    "note" VARCHAR(500),
    "created_by_name" VARCHAR(100),
    "received_at" TIMESTAMP(3),
    "received_by" VARCHAR(100),
    "put_away_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "inbound_receipts_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "inbound_lines" (
    "id" UUID NOT NULL,
    "receipt_id" UUID NOT NULL,
    "product_id" UUID,
    "product_name" VARCHAR(200) NOT NULL,
    "batch" VARCHAR(60),
    "expiry_on" DATE,
    "expected_qty" INTEGER NOT NULL,
    "received_qty" INTEGER NOT NULL DEFAULT 0,
    "damaged_qty" INTEGER NOT NULL DEFAULT 0,
    "qc_status" "QcStatus" NOT NULL DEFAULT 'PENDING',
    "qc_note" VARCHAR(300),
    "lot_id" UUID,
    CONSTRAINT "inbound_lines_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "cycle_counts" (
    "id" UUID NOT NULL,
    "warehouse_id" UUID NOT NULL,
    "bin_id" UUID NOT NULL,
    "bin_code" VARCHAR(20) NOT NULL,
    "lines" JSONB NOT NULL,
    "variance" INTEGER NOT NULL DEFAULT 0,
    "counted_by" VARCHAR(100),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "cycle_counts_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "stock_adjustments" (
    "id" UUID NOT NULL,
    "warehouse_id" UUID NOT NULL,
    "lot_id" UUID NOT NULL,
    "lot_code" VARCHAR(20) NOT NULL,
    "product_name" VARCHAR(200) NOT NULL,
    "delta" INTEGER NOT NULL,
    "reason" VARCHAR(300) NOT NULL,
    "source" VARCHAR(8) NOT NULL DEFAULT 'MANUAL',
    "status" "AdjustmentStatus" NOT NULL DEFAULT 'PENDING_APPROVAL',
    "requested_by_id" UUID,
    "requested_by_name" VARCHAR(100),
    "decided_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "stock_adjustments_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "pick_lists" (
    "id" UUID NOT NULL,
    "pick_number" VARCHAR(20) NOT NULL,
    "warehouse_id" UUID NOT NULL,
    "source_type" VARCHAR(6) NOT NULL,
    "source_id" UUID NOT NULL,
    "source_number" VARCHAR(30) NOT NULL,
    "ship_to" VARCHAR(200),
    "value_paise" INTEGER NOT NULL DEFAULT 0,
    "status" "PickStatus" NOT NULL DEFAULT 'OPEN',
    "eway_bill" VARCHAR(20),
    "picker_name" VARCHAR(100),
    "picked_at" TIMESTAMP(3),
    "packed_at" TIMESTAMP(3),
    "dispatched_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "pick_lists_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "pick_lines" (
    "id" UUID NOT NULL,
    "pick_list_id" UUID NOT NULL,
    "product_id" UUID,
    "product_name" VARCHAR(200) NOT NULL,
    "lot_id" UUID,
    "lot_code" VARCHAR(20),
    "bin_code" VARCHAR(20),
    "quantity" INTEGER NOT NULL,
    "picked_qty" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "pick_lines_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "packages" (
    "id" UUID NOT NULL,
    "pick_list_id" UUID NOT NULL,
    "sscc" VARCHAR(18) NOT NULL,
    "kind" VARCHAR(6) NOT NULL,
    "units" INTEGER NOT NULL,
    "weight_grams" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "packages_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "sscc_counter" (
    "id" VARCHAR(20) NOT NULL DEFAULT 'default',
    "next" BIGINT NOT NULL DEFAULT 1,
    CONSTRAINT "sscc_counter_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "warehouses_code_key" ON "warehouses"("code");
CREATE UNIQUE INDEX "bins_warehouse_id_code_key" ON "bins"("warehouse_id", "code");
CREATE UNIQUE INDEX "stock_lots_lot_code_key" ON "stock_lots"("lot_code");
CREATE INDEX "stock_lots_warehouse_id_product_id_status_idx" ON "stock_lots"("warehouse_id", "product_id", "status");
CREATE INDEX "stock_lots_bin_id_idx" ON "stock_lots"("bin_id");
CREATE INDEX "stock_lots_expiry_on_idx" ON "stock_lots"("expiry_on");
CREATE INDEX "stock_movements_warehouse_id_created_at_idx" ON "stock_movements"("warehouse_id", "created_at");
CREATE INDEX "stock_movements_lot_id_idx" ON "stock_movements"("lot_id");
CREATE UNIQUE INDEX "inbound_receipts_receipt_number_key" ON "inbound_receipts"("receipt_number");
CREATE INDEX "inbound_receipts_warehouse_id_status_expected_on_idx" ON "inbound_receipts"("warehouse_id", "status", "expected_on");
CREATE INDEX "inbound_lines_receipt_id_idx" ON "inbound_lines"("receipt_id");
CREATE INDEX "cycle_counts_warehouse_id_created_at_idx" ON "cycle_counts"("warehouse_id", "created_at");
CREATE INDEX "stock_adjustments_warehouse_id_status_idx" ON "stock_adjustments"("warehouse_id", "status");
CREATE UNIQUE INDEX "pick_lists_pick_number_key" ON "pick_lists"("pick_number");
CREATE INDEX "pick_lists_source_type_source_id_idx" ON "pick_lists"("source_type", "source_id");
CREATE INDEX "pick_lists_warehouse_id_status_created_at_idx" ON "pick_lists"("warehouse_id", "status", "created_at");
CREATE INDEX "pick_lines_pick_list_id_idx" ON "pick_lines"("pick_list_id");
CREATE UNIQUE INDEX "packages_sscc_key" ON "packages"("sscc");
CREATE INDEX "packages_pick_list_id_idx" ON "packages"("pick_list_id");

-- AddForeignKey
ALTER TABLE "bins" ADD CONSTRAINT "bins_warehouse_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "warehouses"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "stock_lots" ADD CONSTRAINT "stock_lots_warehouse_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "warehouses"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "stock_lots" ADD CONSTRAINT "stock_lots_bin_id_fkey" FOREIGN KEY ("bin_id") REFERENCES "bins"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "inbound_receipts" ADD CONSTRAINT "inbound_receipts_warehouse_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "warehouses"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "inbound_lines" ADD CONSTRAINT "inbound_lines_receipt_id_fkey" FOREIGN KEY ("receipt_id") REFERENCES "inbound_receipts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "pick_lists" ADD CONSTRAINT "pick_lists_warehouse_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "warehouses"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "pick_lines" ADD CONSTRAINT "pick_lines_pick_list_id_fkey" FOREIGN KEY ("pick_list_id") REFERENCES "pick_lists"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "packages" ADD CONSTRAINT "packages_pick_list_id_fkey" FOREIGN KEY ("pick_list_id") REFERENCES "pick_lists"("id") ON DELETE CASCADE ON UPDATE CASCADE;

INSERT INTO "sscc_counter" ("id", "next") VALUES ('default', 1) ON CONFLICT DO NOTHING;

-- Warehouse and Logistics roles (panel design section 6).
INSERT INTO "roles" ("id", "key", "name", "description", "panel", "is_system", "permissions", "updated_at")
SELECT gen_random_uuid(), r.key, r.name, r.description, 'WAREHOUSE_LOGISTICS', true, r.permissions, CURRENT_TIMESTAMP
FROM (VALUES
  ('warehouse_manager', 'Warehouse manager', 'Runs inbound, outbound and shipments; approves stock adjustments.', ARRAY['dashboard:view', 'logistics:view', 'logistics:create', 'logistics:edit', 'logistics:approve', 'logistics:export', 'orders:view']::TEXT[]),
  ('inbound_operator', 'Inbound operator', 'Receives goods, checks quality and puts stock away.', ARRAY['dashboard:view', 'logistics:view', 'logistics:create', 'logistics:edit']::TEXT[]),
  ('picker_packer', 'Picker and packer', 'Picks and packs orders; sees inventory.', ARRAY['dashboard:view', 'logistics:view', 'logistics:edit']::TEXT[]),
  ('dispatch_coordinator', 'Dispatch coordinator', 'Owns outbound dispatch and manifests.', ARRAY['dashboard:view', 'logistics:view', 'logistics:edit', 'orders:view']::TEXT[]),
  ('logistics_admin', 'Logistics admin', 'Sets up warehouses, bins and couriers; sees every section.', ARRAY['dashboard:view', 'logistics:view', 'logistics:create', 'logistics:edit', 'logistics:export']::TEXT[])
) AS r(key, name, description, permissions)
WHERE NOT EXISTS (SELECT 1 FROM "roles" x WHERE x."key" = r.key);

-- Maker-checker: a warehouse manager approves stock adjustments.
INSERT INTO "approval_policies" ("id", "action", "label", "threshold_paise", "maker_role_key", "checker_role_key", "enabled", "updated_at") VALUES
  (gen_random_uuid(), 'stock.adjustment', 'Stock adjustment', NULL, 'inbound_operator', 'warehouse_manager', true, CURRENT_TIMESTAMP)
ON CONFLICT ("action") DO NOTHING;
