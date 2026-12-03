-- Read-only. Run before migration.sql. Expect no output/errors.
DO $$
DECLARE
  migration14_count integer;
BEGIN
  IF to_regclass('public._prisma_migrations') IS NULL THEN
    RAISE EXCEPTION 'Preflight failed: Prisma migration history is missing.';
  END IF;
  SELECT count(*) INTO migration14_count FROM public._prisma_migrations
   WHERE migration_name='20261202140000_customer_account_deletion_reauth'
     AND finished_at IS NOT NULL AND rolled_back_at IS NULL
     AND checksum='82031c0e2c9faa66dadf02132c1254cb2e19a61789c51064aacbdfb3083b55bd';
  IF migration14_count <> 1 OR (SELECT count(*) FROM public._prisma_migrations WHERE migration_name='20261202140000_customer_account_deletion_reauth') <> 1 THEN
    RAISE EXCEPTION 'Preflight failed: migration 14 must have exactly one successful history row with the reviewed checksum.';
  END IF;
  IF EXISTS (SELECT 1 FROM public._prisma_migrations WHERE migration_name='20261203100000_customer_deletion_email_otp') THEN
    RAISE EXCEPTION 'Preflight failed: this migration already appears in Prisma history.';
  END IF;
  IF EXISTS (SELECT 1 FROM public._prisma_migrations WHERE finished_at IS NULL AND rolled_back_at IS NULL) THEN
    RAISE EXCEPTION 'Preflight failed: migration history contains an unfinished migration.';
  END IF;
  IF to_regclass('public."user"') IS NULL OR to_regclass('public.session') IS NULL THEN
    RAISE EXCEPTION 'Preflight failed: required Better Auth user/session tables are missing.';
  END IF;
  IF to_regtype('public."CustomerAccountDeletionOtpStatus"') IS NOT NULL
     OR to_regclass('public.customer_account_deletion_otp_challenges') IS NOT NULL THEN
    RAISE EXCEPTION 'Preflight failed: the OTP enum or table already exists; inspect the existing structure before proceeding.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_class WHERE relnamespace='public'::regnamespace AND relname LIKE 'customer_account_deletion_otp_challenges%') THEN
    RAISE EXCEPTION 'Preflight failed: an unexpected object already uses the OTP table/index naming prefix.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid=to_regclass('public."user"') AND attname='id' AND atttypid='text'::regtype AND attnotnull AND NOT attisdropped)
     OR NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid=to_regclass('public.session') AND attname='id' AND atttypid='text'::regtype AND attnotnull AND NOT attisdropped) THEN
    RAISE EXCEPTION 'Preflight failed: user.id and session.id must both be TEXT NOT NULL.';
  END IF;
  IF (SELECT count(*) FROM pg_constraint WHERE conrelid=to_regclass('public."user"') AND contype='p') <> 1
     OR NOT EXISTS (SELECT 1 FROM pg_constraint c WHERE c.conrelid=to_regclass('public."user"') AND c.contype='p' AND c.conkey=ARRAY[(SELECT attnum::smallint FROM pg_attribute WHERE attrelid=to_regclass('public."user"') AND attname='id')]) THEN
    RAISE EXCEPTION 'Preflight failed: user(id) primary key is missing or ambiguous.';
  END IF;
  IF (SELECT count(*) FROM pg_constraint WHERE conrelid=to_regclass('public.session') AND contype='p') <> 1
     OR NOT EXISTS (SELECT 1 FROM pg_constraint c WHERE c.conrelid=to_regclass('public.session') AND c.contype='p' AND c.conkey=ARRAY[(SELECT attnum::smallint FROM pg_attribute WHERE attrelid=to_regclass('public.session') AND attname='id')]) THEN
    RAISE EXCEPTION 'Preflight failed: session(id) primary key is missing or ambiguous.';
  END IF;
END $$;
