BEGIN;

CREATE TYPE "CustomerAccountDeletionOtpStatus" AS ENUM (
    'PENDING_DELIVERY',
    'ACTIVE',
    'CONSUMED',
    'INVALIDATED'
);

CREATE TABLE "customer_account_deletion_otp_challenges" (
    "id" UUID NOT NULL,
    "user_id" TEXT NOT NULL,
    "session_id" TEXT NOT NULL,
    "email_hash" CHAR(64) NOT NULL,
    "code_hash" CHAR(64) NOT NULL,
    "status" "CustomerAccountDeletionOtpStatus" NOT NULL DEFAULT 'PENDING_DELIVERY',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "consumed_at" TIMESTAMPTZ(3),
    "invalidated_at" TIMESTAMPTZ(3),
    CONSTRAINT "customer_account_deletion_otp_challenges_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "customer_account_deletion_otp_challenges_attempts_check" CHECK ("attempts" BETWEEN 0 AND 5),
    CONSTRAINT "customer_account_deletion_otp_challenges_expiry_check" CHECK ("expires_at" > "created_at"),
    CONSTRAINT "customer_account_deletion_otp_challenges_state_check" CHECK (
        ("status" IN ('PENDING_DELIVERY', 'ACTIVE') AND "consumed_at" IS NULL AND "invalidated_at" IS NULL)
        OR ("status" = 'CONSUMED' AND "consumed_at" IS NOT NULL AND "invalidated_at" IS NULL)
        OR ("status" = 'INVALIDATED' AND "invalidated_at" IS NOT NULL AND "consumed_at" IS NULL)
    )
);

CREATE INDEX "customer_account_deletion_otp_challenges_user_id_session_id_created_at_idx"
    ON "customer_account_deletion_otp_challenges" ("user_id", "session_id", "created_at");
CREATE INDEX "customer_account_deletion_otp_challenges_status_expires_at_idx"
    ON "customer_account_deletion_otp_challenges" ("status", "expires_at");
CREATE UNIQUE INDEX "customer_account_deletion_otp_challenges_one_pending_per_user_key"
    ON "customer_account_deletion_otp_challenges" ("user_id") WHERE "status" = 'PENDING_DELIVERY';
CREATE UNIQUE INDEX "customer_account_deletion_otp_challenges_one_active_per_user_key"
    ON "customer_account_deletion_otp_challenges" ("user_id") WHERE "status" = 'ACTIVE';

ALTER TABLE "customer_account_deletion_otp_challenges"
    ADD CONSTRAINT "customer_account_deletion_otp_challenges_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "customer_account_deletion_otp_challenges"
    ADD CONSTRAINT "customer_account_deletion_otp_challenges_session_id_fkey"
    FOREIGN KEY ("session_id") REFERENCES "session"("id") ON DELETE CASCADE ON UPDATE CASCADE;

COMMIT;
