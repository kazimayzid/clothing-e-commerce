-- Read-only. Run before manually applying migration.sql. Expect no output/errors.
DO $$
BEGIN
  IF to_regclass('public._prisma_migrations') IS NULL THEN
    RAISE EXCEPTION 'Preflight failed: Prisma migration history table is missing.';
  END IF;
  IF (SELECT count(*) FROM public._prisma_migrations WHERE migration_name='20261202130000_customer_account_tombstones') <> 1
     OR (SELECT count(*) FROM public._prisma_migrations WHERE migration_name='20261202130000_customer_account_tombstones' AND finished_at IS NOT NULL AND rolled_back_at IS NULL AND checksum='d107bab290d8025d25086cb1078d345dd4cb32d0df5126ef86765c72f41e0714') <> 1 THEN
    RAISE EXCEPTION 'Preflight failed: migration 20261202130000_customer_account_tombstones must have exactly one successful history row with the reviewed checksum.';
  END IF;
  IF EXISTS (SELECT 1 FROM public._prisma_migrations WHERE migration_name='20261202140000_customer_account_deletion_reauth') THEN
    RAISE EXCEPTION 'Preflight failed: this migration already appears in Prisma history.';
  END IF;
  IF to_regclass('public.customer_profiles') IS NULL OR to_regtype('public."CustomerStatus"') IS NULL THEN
    RAISE EXCEPTION 'Preflight failed: Migration 13 tombstone schema dependencies are missing.';
  END IF;
  IF (SELECT array_agg(enumlabel::text ORDER BY enumsortorder) FROM pg_enum WHERE enumtypid=to_regtype('public."CustomerStatus"')) IS DISTINCT FROM ARRAY['ACTIVE','BLOCKED','DELETED']::text[] THEN
    RAISE EXCEPTION 'Preflight failed: CustomerStatus does not match the reviewed tombstone enum.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_attribute a
    WHERE a.attrelid='public.customer_profiles'::regclass AND a.attname='deleted_at'
      AND format_type(a.atttypid,a.atttypmod)='timestamp(3) with time zone' AND NOT a.attnotnull
      AND NOT EXISTS (SELECT 1 FROM pg_attrdef d WHERE d.adrelid=a.attrelid AND d.adnum=a.attnum)
  ) THEN
    RAISE EXCEPTION 'Preflight failed: customer_profiles.deleted_at must be nullable TIMESTAMPTZ(3) without a default.';
  END IF;
  IF EXISTS (SELECT 1 FROM public._prisma_migrations WHERE finished_at IS NULL AND rolled_back_at IS NULL) THEN
    RAISE EXCEPTION 'Preflight failed: migration history contains an unfinished migration.';
  END IF;

  IF to_regclass('public."user"') IS NULL OR to_regclass('public.session') IS NULL THEN
    RAISE EXCEPTION 'Preflight failed: required Better Auth user/session tables are missing.';
  END IF;
  IF to_regclass('public.customer_account_deletion_proofs') IS NOT NULL
     OR to_regclass('public.customer_account_deletion_challenges') IS NOT NULL THEN
    RAISE EXCEPTION 'Preflight failed: a deletion reauthentication table already exists; inspect it before applying this migration.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = to_regclass('public."user"') AND attname = 'id' AND atttypid = 'text'::regtype AND attnotnull) THEN
    RAISE EXCEPTION 'Preflight failed: user.id must exist as TEXT NOT NULL.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = to_regclass('public.session') AND attname = 'id' AND atttypid = 'text'::regtype AND attnotnull) THEN
    RAISE EXCEPTION 'Preflight failed: session.id must exist as TEXT NOT NULL.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = to_regclass('public."user"') AND contype = 'p' AND conkey = ARRAY[(SELECT attnum::smallint FROM pg_attribute WHERE attrelid = to_regclass('public."user"') AND attname = 'id')]) THEN
    RAISE EXCEPTION 'Preflight failed: expected primary key on user(id) was not found.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = to_regclass('public.session') AND contype = 'p' AND conkey = ARRAY[(SELECT attnum::smallint FROM pg_attribute WHERE attrelid = to_regclass('public.session') AND attname = 'id')]) THEN
    RAISE EXCEPTION 'Preflight failed: expected primary key on session(id) was not found.';
  END IF;
END $$;
