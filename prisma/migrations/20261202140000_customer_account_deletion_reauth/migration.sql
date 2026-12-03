BEGIN;

CREATE TABLE "customer_account_deletion_proofs" (
    "id" UUID NOT NULL,
    "token_hash" CHAR(64) NOT NULL,
    "user_id" TEXT NOT NULL,
    "session_id" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "customer_account_deletion_proofs_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "customer_account_deletion_challenges" (
    "id" UUID NOT NULL,
    "state_hash" CHAR(64) NOT NULL,
    "nonce_hash" CHAR(64) NOT NULL,
    "code_verifier" VARCHAR(128) NOT NULL,
    "google_subject" VARCHAR(255) NOT NULL,
    "user_id" TEXT NOT NULL,
    "session_id" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "customer_account_deletion_challenges_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "customer_account_deletion_proofs_token_hash_key"
    ON "customer_account_deletion_proofs"("token_hash");
CREATE INDEX "customer_account_deletion_proofs_user_id_session_id_idx"
    ON "customer_account_deletion_proofs"("user_id", "session_id");
CREATE INDEX "customer_account_deletion_proofs_expires_at_idx"
    ON "customer_account_deletion_proofs"("expires_at");

CREATE UNIQUE INDEX "customer_account_deletion_challenges_state_hash_key"
    ON "customer_account_deletion_challenges"("state_hash");
CREATE INDEX "customer_account_deletion_challenges_user_id_session_id_idx"
    ON "customer_account_deletion_challenges"("user_id", "session_id");
CREATE INDEX "customer_account_deletion_challenges_expires_at_idx"
    ON "customer_account_deletion_challenges"("expires_at");

ALTER TABLE "customer_account_deletion_proofs"
    ADD CONSTRAINT "customer_account_deletion_proofs_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "customer_account_deletion_proofs"
    ADD CONSTRAINT "customer_account_deletion_proofs_session_id_fkey"
    FOREIGN KEY ("session_id") REFERENCES "session"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "customer_account_deletion_challenges"
    ADD CONSTRAINT "customer_account_deletion_challenges_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "customer_account_deletion_challenges"
    ADD CONSTRAINT "customer_account_deletion_challenges_session_id_fkey"
    FOREIGN KEY ("session_id") REFERENCES "session"("id") ON DELETE CASCADE ON UPDATE CASCADE;

COMMIT;
