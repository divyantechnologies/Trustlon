-- CreateEnum
CREATE TYPE "CallStatus" AS ENUM ('CONNECTED', 'NO_ANSWER', 'BUSY', 'FAILED');
CREATE TYPE "CodRemittanceMethod" AS ENUM ('BANK_TRANSFER', 'UPI', 'CASH_DEPOSIT', 'NETTED_FROM_PAYOUT');

-- AlterTable
ALTER TABLE "payout_lines" ADD COLUMN "cod_netted_paise" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "masked_calls" (
    "id" UUID NOT NULL,
    "ticket_id" UUID,
    "order_id" UUID,
    "reference" VARCHAR(24) NOT NULL,
    "party" VARCHAR(10) NOT NULL,
    "party_name" VARCHAR(120) NOT NULL,
    "masked_to" VARCHAR(20) NOT NULL,
    "provider" VARCHAR(20) NOT NULL DEFAULT 'MANUAL',
    "status" "CallStatus" NOT NULL,
    "duration_sec" INTEGER NOT NULL DEFAULT 0,
    "outcome" VARCHAR(500) NOT NULL,
    "agent_id" UUID,
    "agent_name" VARCHAR(100),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "masked_calls_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "csat_surveys" (
    "id" UUID NOT NULL,
    "ticket_id" UUID NOT NULL,
    "token" VARCHAR(48) NOT NULL,
    "rating" INTEGER,
    "comment" VARCHAR(500),
    "sent_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "answered_at" TIMESTAMP(3),

    CONSTRAINT "csat_surveys_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "cod_remittances" (
    "id" UUID NOT NULL,
    "vendor_id" UUID NOT NULL,
    "vendor_name" VARCHAR(120) NOT NULL,
    "amount_paise" INTEGER NOT NULL,
    "method" "CodRemittanceMethod" NOT NULL,
    "utr" VARCHAR(40),
    "received_on" DATE NOT NULL,
    "payout_run_id" UUID,
    "note" VARCHAR(300),
    "recorded_by_id" UUID,
    "recorded_by_name" VARCHAR(100),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cod_remittances_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "bank_statement_lines" (
    "id" UUID NOT NULL,
    "fingerprint" VARCHAR(64) NOT NULL,
    "statement_name" VARCHAR(120),
    "txn_on" DATE NOT NULL,
    "narration" VARCHAR(300) NOT NULL,
    "reference" VARCHAR(60),
    "credit_paise" INTEGER NOT NULL DEFAULT 0,
    "debit_paise" INTEGER NOT NULL DEFAULT 0,
    "match_kind" VARCHAR(12),
    "match_ref" VARCHAR(80),
    "match_note" VARCHAR(300),
    "matched_at" TIMESTAMP(3),
    "imported_by_id" UUID,
    "imported_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "bank_statement_lines_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "masked_calls_created_at_idx" ON "masked_calls"("created_at");
CREATE INDEX "masked_calls_ticket_id_idx" ON "masked_calls"("ticket_id");
CREATE INDEX "masked_calls_order_id_idx" ON "masked_calls"("order_id");
CREATE UNIQUE INDEX "csat_surveys_ticket_id_key" ON "csat_surveys"("ticket_id");
CREATE UNIQUE INDEX "csat_surveys_token_key" ON "csat_surveys"("token");
CREATE INDEX "csat_surveys_answered_at_idx" ON "csat_surveys"("answered_at");
CREATE INDEX "cod_remittances_vendor_id_received_on_idx" ON "cod_remittances"("vendor_id", "received_on");
CREATE INDEX "cod_remittances_payout_run_id_idx" ON "cod_remittances"("payout_run_id");
CREATE INDEX "cod_remittances_utr_idx" ON "cod_remittances"("utr");
CREATE UNIQUE INDEX "bank_statement_lines_fingerprint_key" ON "bank_statement_lines"("fingerprint");
CREATE INDEX "bank_statement_lines_txn_on_idx" ON "bank_statement_lines"("txn_on");
CREATE INDEX "bank_statement_lines_match_kind_idx" ON "bank_statement_lines"("match_kind");
CREATE INDEX "bank_statement_lines_reference_idx" ON "bank_statement_lines"("reference");
