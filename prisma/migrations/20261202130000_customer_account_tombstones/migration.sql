-- Add a distinct terminal customer state. Existing orders keep their user_id
-- relation to the anonymized User tombstone and are not modified.
ALTER TYPE "CustomerStatus" ADD VALUE IF NOT EXISTS 'DELETED';

ALTER TABLE "customer_profiles"
ADD COLUMN IF NOT EXISTS "deleted_at" TIMESTAMPTZ(3);
