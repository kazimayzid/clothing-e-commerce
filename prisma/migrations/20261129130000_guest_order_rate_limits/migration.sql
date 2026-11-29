CREATE TABLE "guest_order_rate_limit_buckets" (
    "key_hash" CHAR(64) NOT NULL,
    "hit_count" INTEGER NOT NULL DEFAULT 0,
    "window_expires_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "guest_order_rate_limit_buckets_pkey" PRIMARY KEY ("key_hash"),
    CONSTRAINT "guest_order_rate_limit_buckets_hit_count_check" CHECK ("hit_count" >= 0)
);

CREATE INDEX "guest_order_rate_limit_buckets_window_expires_at_idx"
    ON "guest_order_rate_limit_buckets"("window_expires_at");
