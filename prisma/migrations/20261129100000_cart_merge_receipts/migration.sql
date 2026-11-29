CREATE TABLE "cart_merge_receipts" (
    "id" UUID NOT NULL,
    "user_id" TEXT NOT NULL,
    "operation_id" VARCHAR(36) NOT NULL,
    "request_hash" CHAR(64) NOT NULL,
    "result" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cart_merge_receipts_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "cart_merge_receipts_user_id_operation_id_key"
    ON "cart_merge_receipts"("user_id", "operation_id");
CREATE INDEX "cart_merge_receipts_created_at_idx"
    ON "cart_merge_receipts"("created_at");

ALTER TABLE "cart_merge_receipts"
    ADD CONSTRAINT "cart_merge_receipts_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "user"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
