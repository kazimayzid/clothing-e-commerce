-- CreateEnum
CREATE TYPE "CustomerStatus" AS ENUM ('ACTIVE', 'BLOCKED');

-- CreateEnum
CREATE TYPE "CustomerAddressLabel" AS ENUM ('HOME', 'OFFICE', 'OTHER');

-- CreateTable
CREATE TABLE "customer_profiles" (
    "id" UUID NOT NULL,
    "user_id" TEXT NOT NULL,
    "phone" VARCHAR(40),
    "status" "CustomerStatus" NOT NULL DEFAULT 'ACTIVE',
    "blocked_at" TIMESTAMPTZ(3),
    "blocked_by_id" TEXT,
    "block_reason" VARCHAR(500),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "customer_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_addresses" (
    "id" UUID NOT NULL,
    "user_id" TEXT NOT NULL,
    "label" "CustomerAddressLabel" NOT NULL DEFAULT 'OTHER',
    "full_name" VARCHAR(200) NOT NULL,
    "phone" VARCHAR(40) NOT NULL,
    "country" VARCHAR(100) NOT NULL,
    "state" VARCHAR(100),
    "city" VARCHAR(100) NOT NULL,
    "postal_code" VARCHAR(30) NOT NULL,
    "address_line_1" VARCHAR(250) NOT NULL,
    "address_line_2" VARCHAR(250),
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "customer_addresses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_notes" (
    "id" UUID NOT NULL,
    "customer_id" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "created_by_id" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "customer_notes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "customer_profiles_user_id_key" ON "customer_profiles"("user_id");
CREATE INDEX "customer_profiles_status_created_at_idx" ON "customer_profiles"("status", "created_at");
CREATE INDEX "customer_profiles_blocked_by_id_idx" ON "customer_profiles"("blocked_by_id");
CREATE INDEX "customer_addresses_user_id_is_default_idx" ON "customer_addresses"("user_id", "is_default");
CREATE INDEX "customer_notes_customer_id_created_at_idx" ON "customer_notes"("customer_id", "created_at");
CREATE INDEX "customer_notes_created_by_id_idx" ON "customer_notes"("created_by_id");

-- Backfill the profile row for existing Customer-only users. Admin-scoped and dual-scope accounts stay excluded.
INSERT INTO "customer_profiles" ("id", "user_id", "status", "created_at", "updated_at")
SELECT gen_random_uuid(), u."id", 'ACTIVE', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "user" AS u
WHERE EXISTS (
    SELECT 1
    FROM "user_roles" AS ur
    INNER JOIN "roles" AS r ON r."id" = ur."role_id"
    WHERE ur."user_id" = u."id" AND r."scope" = 'CUSTOMER'
)
AND NOT EXISTS (
    SELECT 1
    FROM "user_roles" AS ur
    INNER JOIN "roles" AS r ON r."id" = ur."role_id"
    WHERE ur."user_id" = u."id" AND r."scope" = 'ADMIN'
)
AND NOT EXISTS (
    SELECT 1 FROM "customer_profiles" AS cp WHERE cp."user_id" = u."id"
);

-- AddForeignKey
ALTER TABLE "customer_profiles" ADD CONSTRAINT "customer_profiles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "customer_profiles" ADD CONSTRAINT "customer_profiles_blocked_by_id_fkey" FOREIGN KEY ("blocked_by_id") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "customer_addresses" ADD CONSTRAINT "customer_addresses_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "customer_notes" ADD CONSTRAINT "customer_notes_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "customer_notes" ADD CONSTRAINT "customer_notes_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
