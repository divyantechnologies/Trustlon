-- AlterTable
ALTER TABLE "payout_lines" ADD COLUMN "provider_payout_id" VARCHAR(60),
ADD COLUMN "transfer_status" VARCHAR(12),
ADD COLUMN "transfer_error" VARCHAR(300);
ALTER TABLE "chargebacks" ADD COLUMN "dispute_id" VARCHAR(60);

-- CreateTable
CREATE TABLE "finance_automation" (
    "id" VARCHAR(20) NOT NULL DEFAULT 'default',
    "settlement_sync" BOOLEAN NOT NULL DEFAULT true,
    "bank_sync" BOOLEAN NOT NULL DEFAULT true,
    "cod_id_match" BOOLEAN NOT NULL DEFAULT true,
    "auto_payout_run" BOOLEAN NOT NULL DEFAULT false,
    "payout_weekday" INTEGER NOT NULL DEFAULT 1,
    "auto_send_payouts" BOOLEAN NOT NULL DEFAULT false,
    "updated_by_id" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "finance_automation_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "automation_runs" (
    "id" UUID NOT NULL,
    "job" VARCHAR(20) NOT NULL,
    "trigger" VARCHAR(10) NOT NULL,
    "status" VARCHAR(10) NOT NULL,
    "summary" VARCHAR(500),
    "started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMP(3),

    CONSTRAINT "automation_runs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "payout_lines_provider_payout_id_key" ON "payout_lines"("provider_payout_id");
CREATE UNIQUE INDEX "chargebacks_dispute_id_key" ON "chargebacks"("dispute_id");
CREATE INDEX "automation_runs_job_started_at_idx" ON "automation_runs"("job", "started_at");

-- The settings row, with settlement and bank sync on and money movement off until finance turns it on.
INSERT INTO "finance_automation" ("id", "updated_at") VALUES ('default', CURRENT_TIMESTAMP) ON CONFLICT DO NOTHING;
