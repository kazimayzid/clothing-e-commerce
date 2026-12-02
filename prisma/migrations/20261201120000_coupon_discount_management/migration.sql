-- Coupon configuration and immutable order redemption snapshots.
CREATE TYPE "CouponDiscountType" AS ENUM ('PERCENTAGE', 'FIXED_AMOUNT', 'FREE_SHIPPING');
CREATE TYPE "CouponRuleType" AS ENUM ('INCLUDE', 'EXCLUDE');

ALTER TABLE "orders"
  ADD COLUMN "coupon_id" UUID,
  ADD COLUMN "coupon_code" VARCHAR(32),
  ADD COLUMN "coupon_discount_type" "CouponDiscountType",
  ADD COLUMN "coupon_eligible_subtotal" DECIMAL(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN "coupon_discount_amount" DECIMAL(12,2) NOT NULL DEFAULT 0,
  ADD CONSTRAINT "orders_coupon_amounts_nonnegative_check" CHECK ("coupon_eligible_subtotal" >= 0 AND "coupon_discount_amount" >= 0 AND "order_discount_amount" >= 0);

CREATE TABLE "coupons" (
  "id" UUID NOT NULL,
  "code" VARCHAR(32) NOT NULL,
  "name" VARCHAR(120) NOT NULL,
  "description" TEXT,
  "discount_type" "CouponDiscountType" NOT NULL,
  "discount_value" DECIMAL(10,2) NOT NULL,
  "currency" CHAR(3),
  "minimum_subtotal" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "maximum_discount_amount" DECIMAL(12,2),
  "starts_at" TIMESTAMPTZ(3) NOT NULL,
  "expires_at" TIMESTAMPTZ(3) NOT NULL,
  "usage_limit" INTEGER,
  "usage_count" INTEGER NOT NULL DEFAULT 0,
  "per_customer_usage_limit" INTEGER,
  "first_order_only" BOOLEAN NOT NULL DEFAULT false,
  "allow_guest_customers" BOOLEAN NOT NULL DEFAULT true,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "archived_at" TIMESTAMPTZ(3),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "coupons_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "coupons_code_normalized_check" CHECK ("code" = upper("code") AND "code" ~ '^[A-Z0-9][A-Z0-9_-]{2,31}$'),
  CONSTRAINT "coupons_discount_value_check" CHECK (
    ("discount_type" = 'PERCENTAGE' AND "discount_value" > 0 AND "discount_value" <= 100 AND (("maximum_discount_amount" IS NOT NULL OR "minimum_subtotal" > 0) = ("currency" IS NOT NULL))) OR
    ("discount_type" = 'FIXED_AMOUNT' AND "discount_value" > 0 AND "currency" IS NOT NULL) OR
    ("discount_type" = 'FREE_SHIPPING' AND "discount_value" = 0 AND (("minimum_subtotal" > 0) = ("currency" IS NOT NULL)))
  ),
  CONSTRAINT "coupons_money_nonnegative_check" CHECK (
    "minimum_subtotal" >= 0 AND ("maximum_discount_amount" IS NULL OR "maximum_discount_amount" >= 0) AND
    ("discount_type" = 'PERCENTAGE' OR "maximum_discount_amount" IS NULL)
  ),
  CONSTRAINT "coupons_currency_format_check" CHECK ("currency" IS NULL OR "currency" ~ '^[A-Z]{3}$'),
  CONSTRAINT "coupons_usage_limits_check" CHECK (
    "usage_count" >= 0 AND ("usage_limit" IS NULL OR "usage_limit" >= 1) AND
    ("per_customer_usage_limit" IS NULL OR "per_customer_usage_limit" >= 1) AND
    ("usage_limit" IS NULL OR "usage_count" <= "usage_limit")
  ),
  CONSTRAINT "coupons_validity_window_check" CHECK ("expires_at" > "starts_at")
);

CREATE TABLE "coupon_products" (
  "coupon_id" UUID NOT NULL,
  "product_id" VARCHAR(30) NOT NULL,
  "rule_type" "CouponRuleType" NOT NULL,
  CONSTRAINT "coupon_products_pkey" PRIMARY KEY ("coupon_id", "product_id", "rule_type")
);

CREATE TABLE "coupon_categories" (
  "coupon_id" UUID NOT NULL,
  "category_id" UUID NOT NULL,
  "rule_type" "CouponRuleType" NOT NULL,
  CONSTRAINT "coupon_categories_pkey" PRIMARY KEY ("coupon_id", "category_id", "rule_type")
);

CREATE TABLE "coupon_redemptions" (
  "id" UUID NOT NULL,
  "coupon_id" UUID NOT NULL,
  "order_id" UUID NOT NULL,
  "customer_id" TEXT,
  "guest_session_id" UUID,
  "coupon_code" VARCHAR(32) NOT NULL,
  "discount_type" "CouponDiscountType" NOT NULL,
  "discount_amount" DECIMAL(12,2) NOT NULL,
  "eligible_subtotal" DECIMAL(12,2) NOT NULL,
  "currency" CHAR(3) NOT NULL,
  "redeemed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "coupon_redemptions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "coupon_redemptions_identity_check" CHECK (("customer_id" IS NOT NULL) <> ("guest_session_id" IS NOT NULL)),
  CONSTRAINT "coupon_redemptions_amount_check" CHECK ("discount_amount" >= 0 AND "eligible_subtotal" >= 0)
);

CREATE TABLE "coupon_customer_usage" (
  "id" UUID NOT NULL,
  "coupon_id" UUID NOT NULL,
  "customer_id" TEXT,
  "guest_session_id" UUID,
  "redemption_count" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "coupon_customer_usage_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "coupon_customer_usage_identity_check" CHECK (("customer_id" IS NOT NULL) <> ("guest_session_id" IS NOT NULL)),
  CONSTRAINT "coupon_customer_usage_count_check" CHECK ("redemption_count" >= 0)
);

CREATE TABLE "coupon_assignments" (
  "coupon_id" UUID NOT NULL,
  "user_id" TEXT NOT NULL,
  "assigned_by_id" TEXT,
  "assigned_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "coupon_assignments_pkey" PRIMARY KEY ("coupon_id", "user_id")
);

CREATE UNIQUE INDEX "coupons_code_key" ON "coupons"("code");
CREATE INDEX "coupons_is_active_archived_at_starts_at_expires_at_idx" ON "coupons"("is_active", "archived_at", "starts_at", "expires_at");
CREATE INDEX "coupons_discount_type_is_active_idx" ON "coupons"("discount_type", "is_active");
CREATE INDEX "coupon_products_product_id_rule_type_idx" ON "coupon_products"("product_id", "rule_type");
CREATE INDEX "coupon_categories_category_id_rule_type_idx" ON "coupon_categories"("category_id", "rule_type");
CREATE UNIQUE INDEX "coupon_redemptions_order_id_key" ON "coupon_redemptions"("order_id");
CREATE INDEX "coupon_redemptions_coupon_id_redeemed_at_idx" ON "coupon_redemptions"("coupon_id", "redeemed_at");
CREATE INDEX "coupon_redemptions_coupon_id_customer_id_redeemed_at_idx" ON "coupon_redemptions"("coupon_id", "customer_id", "redeemed_at");
CREATE INDEX "coupon_redemptions_coupon_id_guest_session_id_redeemed_at_idx" ON "coupon_redemptions"("coupon_id", "guest_session_id", "redeemed_at");
CREATE UNIQUE INDEX "coupon_customer_usage_coupon_id_customer_id_key" ON "coupon_customer_usage"("coupon_id", "customer_id");
CREATE UNIQUE INDEX "coupon_customer_usage_coupon_id_guest_session_id_key" ON "coupon_customer_usage"("coupon_id", "guest_session_id");
CREATE INDEX "coupon_customer_usage_coupon_id_redemption_count_idx" ON "coupon_customer_usage"("coupon_id", "redemption_count");
CREATE INDEX "coupon_assignments_user_id_coupon_id_idx" ON "coupon_assignments"("user_id", "coupon_id");
CREATE INDEX "orders_coupon_id_created_at_idx" ON "orders"("coupon_id", "created_at");

ALTER TABLE "coupon_products" ADD CONSTRAINT "coupon_products_coupon_id_fkey" FOREIGN KEY ("coupon_id") REFERENCES "coupons"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "coupon_products" ADD CONSTRAINT "coupon_products_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "coupon_categories" ADD CONSTRAINT "coupon_categories_coupon_id_fkey" FOREIGN KEY ("coupon_id") REFERENCES "coupons"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "coupon_categories" ADD CONSTRAINT "coupon_categories_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "product_categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "coupon_redemptions" ADD CONSTRAINT "coupon_redemptions_coupon_id_fkey" FOREIGN KEY ("coupon_id") REFERENCES "coupons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "coupon_redemptions" ADD CONSTRAINT "coupon_redemptions_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "coupon_redemptions" ADD CONSTRAINT "coupon_redemptions_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "coupon_redemptions" ADD CONSTRAINT "coupon_redemptions_guest_session_id_fkey" FOREIGN KEY ("guest_session_id") REFERENCES "guest_checkout_sessions"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "coupon_customer_usage" ADD CONSTRAINT "coupon_customer_usage_coupon_id_fkey" FOREIGN KEY ("coupon_id") REFERENCES "coupons"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "coupon_customer_usage" ADD CONSTRAINT "coupon_customer_usage_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "coupon_customer_usage" ADD CONSTRAINT "coupon_customer_usage_guest_session_id_fkey" FOREIGN KEY ("guest_session_id") REFERENCES "guest_checkout_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "coupon_assignments" ADD CONSTRAINT "coupon_assignments_coupon_id_fkey" FOREIGN KEY ("coupon_id") REFERENCES "coupons"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "coupon_assignments" ADD CONSTRAINT "coupon_assignments_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "coupon_assignments" ADD CONSTRAINT "coupon_assignments_assigned_by_id_fkey" FOREIGN KEY ("assigned_by_id") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "orders" ADD CONSTRAINT "orders_coupon_id_fkey" FOREIGN KEY ("coupon_id") REFERENCES "coupons"("id") ON DELETE SET NULL ON UPDATE CASCADE;
