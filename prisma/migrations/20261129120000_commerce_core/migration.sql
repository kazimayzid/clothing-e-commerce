-- Commerce tables absent from the existing migration history.

-- CreateEnum
CREATE TYPE "OrderStatus" AS ENUM ('PENDING', 'CONFIRMED', 'PROCESSING', 'SHIPPED', 'DELIVERED', 'CANCELLED', 'RETURNED');

-- CreateEnum
CREATE TYPE "OrderPaymentStatus" AS ENUM ('UNPAID', 'PENDING', 'PAID', 'FAILED', 'PARTIALLY_REFUNDED', 'REFUNDED');

-- CreateEnum
CREATE TYPE "ProductImageAssetStatus" AS ENUM ('UPLOAD_PENDING', 'AVAILABLE', 'CLEANUP_PENDING', 'CLEANUP_PROCESSING', 'CLEANUP_FAILED', 'DELETED');

-- CreateEnum
CREATE TYPE "StockReservationStatus" AS ENUM ('NOT_RESERVED', 'RESERVED', 'RELEASED', 'CONSUMED');

-- CreateTable
CREATE TABLE "cart_items" (
    "id" UUID NOT NULL,
    "cart_id" UUID NOT NULL,
    "variant_id" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "cart_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "carts" (
    "id" UUID NOT NULL,
    "user_id" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "carts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guest_checkout_sessions" (
    "id" UUID NOT NULL,
    "token_hash" VARCHAR(64),
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "revoked_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "guest_checkout_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guest_order_access" (
    "id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "token_hash" VARCHAR(64) NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "consumed_at" TIMESTAMPTZ(3),
    "revoked_at" TIMESTAMPTZ(3),
    "view_token_hash" VARCHAR(64),
    "view_expires_at" TIMESTAMPTZ(3),
    "view_revoked_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "guest_order_access_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_items" (
    "id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "product_id" VARCHAR(30),
    "variant_id" UUID,
    "product_title" VARCHAR(200) NOT NULL,
    "product_slug" VARCHAR(220) NOT NULL,
    "product_image_url" TEXT,
    "product_image_id" UUID,
    "sku" VARCHAR(100),
    "variant_name" VARCHAR(120) NOT NULL,
    "selected_options" JSONB NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unit_price" DECIMAL(10,2) NOT NULL,
    "item_discount_amount" DECIMAL(12,2) NOT NULL,
    "line_total" DECIMAL(12,2) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "order_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "orders" (
    "id" UUID NOT NULL,
    "order_number" VARCHAR(32) NOT NULL,
    "checkout_idempotency_key" VARCHAR(128) NOT NULL,
    "checkout_request_hash" VARCHAR(64) NOT NULL,
    "user_id" TEXT,
    "guest_session_id" UUID,
    "source_address_id" UUID,
    "status" "OrderStatus" NOT NULL DEFAULT 'PENDING',
    "payment_status" "OrderPaymentStatus" NOT NULL DEFAULT 'UNPAID',
    "payment_method" VARCHAR(40),
    "contact_name" VARCHAR(200) NOT NULL,
    "contact_email" VARCHAR(320) NOT NULL,
    "contact_phone" VARCHAR(40) NOT NULL,
    "shipping_name" VARCHAR(200) NOT NULL,
    "shipping_phone" VARCHAR(40) NOT NULL,
    "shipping_country" VARCHAR(100) NOT NULL,
    "shipping_state" VARCHAR(100),
    "shipping_city" VARCHAR(100) NOT NULL,
    "shipping_postal_code" VARCHAR(30) NOT NULL,
    "shipping_address_line_1" VARCHAR(250) NOT NULL,
    "shipping_address_line_2" VARCHAR(250),
    "currency" CHAR(3) NOT NULL,
    "items_subtotal" DECIMAL(12,2) NOT NULL,
    "item_discount_total" DECIMAL(12,2) NOT NULL,
    "order_discount_amount" DECIMAL(12,2) NOT NULL,
    "shipping_amount" DECIMAL(12,2) NOT NULL,
    "tax_amount" DECIMAL(12,2) NOT NULL,
    "total" DECIMAL(12,2) NOT NULL,
    "stock_reservation_status" "StockReservationStatus" NOT NULL DEFAULT 'NOT_RESERVED',
    "stock_reserved_at" TIMESTAMPTZ(3),
    "stock_reservation_expires_at" TIMESTAMPTZ(3),
    "stock_released_at" TIMESTAMPTZ(3),
    "stock_consumed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_image_assets" (
    "id" UUID NOT NULL,
    "public_id" VARCHAR(255) NOT NULL,
    "uploaded_by_id" TEXT NOT NULL,
    "upload_idempotency_key" VARCHAR(128),
    "status" "ProductImageAssetStatus" NOT NULL DEFAULT 'UPLOAD_PENDING',
    "upload_expires_at" TIMESTAMPTZ(3),
    "uploaded_at" TIMESTAMPTZ(3),
    "cleanup_attempts" INTEGER NOT NULL DEFAULT 0,
    "cleanup_next_attempt_at" TIMESTAMPTZ(3),
    "cleanup_last_attempt_at" TIMESTAMPTZ(3),
    "cleanup_claimed_at" TIMESTAMPTZ(3),
    "last_error_code" VARCHAR(100),
    "cleanup_completed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "product_image_assets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wishlist_items" (
    "id" UUID NOT NULL,
    "wishlist_id" UUID NOT NULL,
    "product_id" VARCHAR(30) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "wishlist_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wishlists" (
    "id" UUID NOT NULL,
    "user_id" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "wishlists_pkey" PRIMARY KEY ("id")
);

-- Backfill a durable asset row for each legacy product image. Keep legacy image IDs,
-- public IDs, uploader IDs, URLs, and created timestamps unchanged.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "product_images" GROUP BY "public_id" HAVING COUNT(*) > 1) THEN
    RAISE EXCEPTION 'Cannot backfill product image assets: duplicate public_id values exist';
  END IF;
  IF EXISTS (SELECT 1 FROM "product_images" WHERE "uploaded_by_id" IS NULL OR "public_id" IS NULL) THEN
    RAISE EXCEPTION 'Cannot backfill product image assets: uploader or public_id is missing';
  END IF;
END $$;

ALTER TABLE "product_images" ADD COLUMN "asset_id" UUID;
INSERT INTO "product_image_assets" (
  "id", "public_id", "uploaded_by_id", "upload_idempotency_key", "status",
  "upload_expires_at", "uploaded_at", "cleanup_attempts", "created_at", "updated_at"
)
SELECT gen_random_uuid(), image."public_id", image."uploaded_by_id", NULL,
       'AVAILABLE'::"ProductImageAssetStatus", NULL, NULL, 0, image."created_at", image."created_at"
FROM "product_images" AS image;
UPDATE "product_images" AS image
SET "asset_id" = asset."id"
FROM "product_image_assets" AS asset
WHERE asset."public_id" = image."public_id";
ALTER TABLE "product_images" ALTER COLUMN "asset_id" SET NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "carts_user_id_key" ON "carts"("user_id");

-- CreateIndex
CREATE INDEX "cart_items_variant_id_idx" ON "cart_items"("variant_id");

-- CreateIndex
CREATE UNIQUE INDEX "cart_items_cart_id_variant_id_key" ON "cart_items"("cart_id", "variant_id");

-- CreateIndex
CREATE UNIQUE INDEX "wishlists_user_id_key" ON "wishlists"("user_id");

-- CreateIndex
CREATE INDEX "wishlist_items_product_id_idx" ON "wishlist_items"("product_id");

-- CreateIndex
CREATE UNIQUE INDEX "wishlist_items_wishlist_id_product_id_key" ON "wishlist_items"("wishlist_id", "product_id");

-- CreateIndex
CREATE UNIQUE INDEX "guest_checkout_sessions_token_hash_key" ON "guest_checkout_sessions"("token_hash");

-- CreateIndex
CREATE INDEX "guest_checkout_sessions_expires_at_idx" ON "guest_checkout_sessions"("expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "orders_order_number_key" ON "orders"("order_number");

-- CreateIndex
CREATE UNIQUE INDEX "orders_checkout_idempotency_key_key" ON "orders"("checkout_idempotency_key");

-- CreateIndex
CREATE INDEX "orders_user_id_created_at_idx" ON "orders"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "orders_guest_session_id_created_at_idx" ON "orders"("guest_session_id", "created_at");

-- CreateIndex
CREATE INDEX "orders_status_created_at_idx" ON "orders"("status", "created_at");

-- CreateIndex
CREATE INDEX "orders_payment_status_created_at_idx" ON "orders"("payment_status", "created_at");

-- CreateIndex
CREATE INDEX "orders_contact_email_created_at_idx" ON "orders"("contact_email", "created_at");

-- CreateIndex
CREATE INDEX "orders_stock_reservation_status_stock_reservation_expires_a_idx" ON "orders"("stock_reservation_status", "stock_reservation_expires_at");

-- CreateIndex
CREATE INDEX "order_items_order_id_idx" ON "order_items"("order_id");

-- CreateIndex
CREATE INDEX "order_items_product_id_idx" ON "order_items"("product_id");

-- CreateIndex
CREATE INDEX "order_items_variant_id_idx" ON "order_items"("variant_id");

-- CreateIndex
CREATE INDEX "order_items_product_image_id_idx" ON "order_items"("product_image_id");

-- CreateIndex
CREATE UNIQUE INDEX "guest_order_access_order_id_key" ON "guest_order_access"("order_id");

-- CreateIndex
CREATE UNIQUE INDEX "guest_order_access_token_hash_key" ON "guest_order_access"("token_hash");

-- CreateIndex
CREATE UNIQUE INDEX "guest_order_access_view_token_hash_key" ON "guest_order_access"("view_token_hash");

-- CreateIndex
CREATE INDEX "guest_order_access_expires_at_consumed_at_revoked_at_idx" ON "guest_order_access"("expires_at", "consumed_at", "revoked_at");

-- CreateIndex
CREATE UNIQUE INDEX "product_images_asset_id_key" ON "product_images"("asset_id");

-- CreateIndex

-- CreateIndex
CREATE UNIQUE INDEX "product_image_assets_public_id_key" ON "product_image_assets"("public_id");

-- CreateIndex
CREATE INDEX "product_image_assets_status_upload_expires_at_idx" ON "product_image_assets"("status", "upload_expires_at");

-- CreateIndex
CREATE INDEX "product_image_assets_status_cleanup_next_attempt_at_idx" ON "product_image_assets"("status", "cleanup_next_attempt_at");

-- CreateIndex
CREATE INDEX "product_image_assets_uploaded_by_id_created_at_idx" ON "product_image_assets"("uploaded_by_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "product_image_assets_uploaded_by_id_upload_idempotency_key_key" ON "product_image_assets"("uploaded_by_id", "upload_idempotency_key");

-- AddForeignKey
ALTER TABLE "carts" ADD CONSTRAINT "carts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cart_items" ADD CONSTRAINT "cart_items_cart_id_fkey" FOREIGN KEY ("cart_id") REFERENCES "carts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cart_items" ADD CONSTRAINT "cart_items_variant_id_fkey" FOREIGN KEY ("variant_id") REFERENCES "product_variants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wishlists" ADD CONSTRAINT "wishlists_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wishlist_items" ADD CONSTRAINT "wishlist_items_wishlist_id_fkey" FOREIGN KEY ("wishlist_id") REFERENCES "wishlists"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wishlist_items" ADD CONSTRAINT "wishlist_items_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_guest_session_id_fkey" FOREIGN KEY ("guest_session_id") REFERENCES "guest_checkout_sessions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_source_address_id_fkey" FOREIGN KEY ("source_address_id") REFERENCES "customer_addresses"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_variant_id_fkey" FOREIGN KEY ("variant_id") REFERENCES "product_variants"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_product_image_id_fkey" FOREIGN KEY ("product_image_id") REFERENCES "product_images"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guest_order_access" ADD CONSTRAINT "guest_order_access_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_image_assets" ADD CONSTRAINT "product_image_assets_uploaded_by_id_fkey" FOREIGN KEY ("uploaded_by_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Preserve historical image rows; order-item references prevent image deletion.
ALTER TABLE "product_images"
  ADD CONSTRAINT "product_images_asset_id_fkey"
  FOREIGN KEY ("asset_id") REFERENCES "product_image_assets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "orders" ADD CONSTRAINT "orders_exactly_one_owner_check"
  CHECK (("user_id" IS NOT NULL AND "guest_session_id" IS NULL) OR ("user_id" IS NULL AND "guest_session_id" IS NOT NULL));
ALTER TABLE "orders" ADD CONSTRAINT "orders_currency_code_check" CHECK ("currency" ~ '^[A-Z]{3}$');
ALTER TABLE "orders" ADD CONSTRAINT "orders_amount_bounds_check"
  CHECK ("items_subtotal" >= 0 AND "item_discount_total" >= 0 AND "order_discount_amount" >= 0 AND "shipping_amount" >= 0 AND "tax_amount" >= 0 AND "total" >= 0 AND "total" <= 9999999999.99);
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_quantity_bounds_check" CHECK ("quantity" BETWEEN 1 AND 100);
ALTER TABLE "cart_items" ADD CONSTRAINT "cart_items_quantity_bounds_check" CHECK ("quantity" BETWEEN 1 AND 100);
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_price_bounds_check" CHECK ("unit_price" BETWEEN 0 AND 99999999.99);
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_amount_bounds_check" CHECK ("item_discount_amount" >= 0 AND "line_total" >= 0 AND "line_total" <= 9999999999.99);
ALTER TABLE "orders" ADD CONSTRAINT "orders_stock_reservation_state_check" CHECK (
  ("stock_reservation_status" = 'NOT_RESERVED' AND "stock_reserved_at" IS NULL AND "stock_released_at" IS NULL AND "stock_consumed_at" IS NULL)
  OR ("stock_reservation_status" = 'RESERVED' AND "stock_reserved_at" IS NOT NULL AND "stock_released_at" IS NULL AND "stock_consumed_at" IS NULL)
  OR ("stock_reservation_status" = 'RELEASED' AND "stock_reserved_at" IS NOT NULL AND "stock_released_at" IS NOT NULL AND "stock_consumed_at" IS NULL)
  OR ("stock_reservation_status" = 'CONSUMED' AND "stock_reserved_at" IS NOT NULL AND "stock_released_at" IS NULL AND "stock_consumed_at" IS NOT NULL)
);
ALTER TABLE "product_image_assets" ADD CONSTRAINT "product_image_assets_upload_intent_check" CHECK (
  "status" <> 'UPLOAD_PENDING' OR ("upload_idempotency_key" IS NOT NULL AND "upload_expires_at" IS NOT NULL)
);
