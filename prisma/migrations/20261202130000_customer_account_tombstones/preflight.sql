-- Read-only. Run before migration.sql. Any exception means stop and inspect.
DO $$
DECLARE
  profile_table regclass := to_regclass('public.customer_profiles');
  expected_columns text[] := ARRAY[
    'blocked_at','blocked_by_id','block_reason','created_at','id','phone',
    'status','updated_at','user_id'
  ];
  actual_column_count integer;
  status_type oid := to_regtype('public."CustomerStatus"');
BEGIN
  IF to_regclass('public."user"') IS NULL OR to_regclass('public.user_roles') IS NULL OR to_regclass('public.roles') IS NULL THEN
    RAISE EXCEPTION 'Preflight failed: required user, user_roles, or roles table is missing.';
  END IF;
  IF profile_table IS NULL THEN
    RAISE EXCEPTION 'Preflight failed: customer_profiles is missing; apply the Customer Management migration first.';
  END IF;
  IF to_regclass('public.customer_account_deletion_proofs') IS NOT NULL OR to_regclass('public.customer_account_deletion_challenges') IS NOT NULL THEN
    RAISE EXCEPTION 'Preflight failed: a later account-deletion reauthentication table already exists; inspect migration order.';
  END IF;
  IF status_type IS NULL OR NOT EXISTS (SELECT 1 FROM pg_type WHERE oid = status_type AND typtype = 'e') THEN
    RAISE EXCEPTION 'Preflight failed: public.CustomerStatus enum is missing or is not an enum.';
  END IF;
  IF (SELECT array_agg(enumlabel::text ORDER BY enumsortorder) FROM pg_enum WHERE enumtypid = status_type) IS DISTINCT FROM ARRAY['ACTIVE','BLOCKED']::text[] THEN
    RAISE EXCEPTION 'Preflight failed: CustomerStatus must contain exactly ACTIVE and BLOCKED before this migration.';
  END IF;

  SELECT count(*) INTO actual_column_count
  FROM pg_attribute WHERE attrelid = profile_table AND attnum > 0 AND NOT attisdropped;
  IF actual_column_count <> cardinality(expected_columns)
     OR EXISTS (
       SELECT 1 FROM pg_attribute a
       WHERE a.attrelid = profile_table AND a.attnum > 0 AND NOT a.attisdropped
         AND NOT (a.attname::text = ANY(expected_columns))
     )
     OR EXISTS (
       SELECT 1 FROM unnest(expected_columns) AS expected(column_name)
       WHERE NOT EXISTS (
         SELECT 1 FROM pg_attribute a
         WHERE a.attrelid = profile_table AND a.attnum > 0 AND NOT a.attisdropped
           AND a.attname::text = expected.column_name
       )
     ) THEN
    RAISE EXCEPTION 'Preflight failed: customer_profiles has unexpected or missing columns.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_attribute a
    WHERE a.attrelid = profile_table AND a.attnum > 0 AND NOT a.attisdropped
      AND CASE a.attname
        WHEN 'id' THEN format_type(a.atttypid,a.atttypmod) <> 'uuid' OR NOT a.attnotnull
        WHEN 'user_id' THEN format_type(a.atttypid,a.atttypmod) <> 'text' OR NOT a.attnotnull
        WHEN 'phone' THEN format_type(a.atttypid,a.atttypmod) <> 'character varying(40)' OR a.attnotnull
        WHEN 'status' THEN a.atttypid <> status_type OR NOT a.attnotnull
        WHEN 'blocked_at' THEN format_type(a.atttypid,a.atttypmod) <> 'timestamp(3) with time zone' OR a.attnotnull
        WHEN 'blocked_by_id' THEN format_type(a.atttypid,a.atttypmod) <> 'text' OR a.attnotnull
        WHEN 'block_reason' THEN format_type(a.atttypid,a.atttypmod) <> 'character varying(500)' OR a.attnotnull
        WHEN 'created_at' THEN format_type(a.atttypid,a.atttypmod) <> 'timestamp(3) with time zone' OR NOT a.attnotnull
        WHEN 'updated_at' THEN format_type(a.atttypid,a.atttypmod) <> 'timestamp(3) with time zone' OR NOT a.attnotnull
        ELSE true END
  ) THEN RAISE EXCEPTION 'Preflight failed: customer_profiles contains a column with an incompatible type or nullability.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_attribute a JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum WHERE a.attrelid=profile_table AND a.attname='deleted_at') THEN
    RAISE EXCEPTION 'Preflight failed: deleted_at already has a default; expected the column to be absent.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_attribute a JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum WHERE a.attrelid=profile_table AND a.attname <> 'status' AND a.attname <> 'created_at') THEN
    RAISE EXCEPTION 'Preflight failed: customer_profiles has an unexpected column default.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_attrdef d JOIN pg_attribute a ON a.attrelid=d.adrelid AND a.attnum=d.adnum WHERE d.adrelid=profile_table AND a.attname='status' AND pg_get_expr(d.adbin,d.adrelid) LIKE '''ACTIVE''::%')
     OR NOT EXISTS (SELECT 1 FROM pg_attrdef d JOIN pg_attribute a ON a.attrelid=d.adrelid AND a.attnum=d.adnum WHERE d.adrelid=profile_table AND a.attname='created_at' AND pg_get_expr(d.adbin,d.adrelid)='CURRENT_TIMESTAMP') THEN
    RAISE EXCEPTION 'Preflight failed: customer_profiles status or created_at default is unexpected.';
  END IF;
  IF (SELECT count(*) FROM pg_constraint WHERE conrelid=profile_table AND contype='p') <> 1
     OR (SELECT count(*) FROM pg_constraint WHERE conrelid=profile_table AND contype='f') <> 2
     OR (SELECT count(*) FROM pg_constraint WHERE conrelid=profile_table AND contype NOT IN ('p','f','n')) <> 0 THEN
    RAISE EXCEPTION 'Preflight failed: customer_profiles has unexpected structural constraints.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid=profile_table AND conname='customer_profiles_pkey' AND contype='p' AND pg_get_constraintdef(oid)='PRIMARY KEY (id)')
     OR NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid=profile_table AND conname='customer_profiles_user_id_fkey' AND contype='f' AND conkey=ARRAY[(SELECT attnum::smallint FROM pg_attribute WHERE attrelid=profile_table AND attname='user_id')] AND confrelid='public."user"'::regclass AND confkey=ARRAY[(SELECT attnum::smallint FROM pg_attribute WHERE attrelid='public."user"'::regclass AND attname='id')] AND confdeltype='r' AND confupdtype='c' AND convalidated)
     OR NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid=profile_table AND conname='customer_profiles_blocked_by_id_fkey' AND contype='f' AND conkey=ARRAY[(SELECT attnum::smallint FROM pg_attribute WHERE attrelid=profile_table AND attname='blocked_by_id')] AND confrelid='public."user"'::regclass AND confkey=ARRAY[(SELECT attnum::smallint FROM pg_attribute WHERE attrelid='public."user"'::regclass AND attname='id')] AND confdeltype='n' AND confupdtype='c' AND convalidated) THEN
    RAISE EXCEPTION 'Preflight failed: customer_profiles primary/foreign-key mappings or actions are unexpected.';
  END IF;
  IF (SELECT count(*) FROM pg_index WHERE indrelid=profile_table) <> 4 THEN
    RAISE EXCEPTION 'Preflight failed: customer_profiles has unexpected or missing indexes.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_index WHERE indexrelid='public.customer_profiles_pkey'::regclass AND indisprimary AND replace(pg_get_indexdef(indexrelid),chr(34),'') LIKE '%(id)%')
     OR NOT EXISTS (SELECT 1 FROM pg_index WHERE indexrelid='public.customer_profiles_user_id_key'::regclass AND indisunique AND replace(pg_get_indexdef(indexrelid),chr(34),'') LIKE '%(user_id)%')
     OR NOT EXISTS (SELECT 1 FROM pg_index WHERE indexrelid='public.customer_profiles_status_created_at_idx'::regclass AND NOT indisunique AND replace(pg_get_indexdef(indexrelid),chr(34),'') LIKE '%(status, created_at)%')
     OR NOT EXISTS (SELECT 1 FROM pg_index WHERE indexrelid='public.customer_profiles_blocked_by_id_idx'::regclass AND NOT indisunique AND replace(pg_get_indexdef(indexrelid),chr(34),'') LIKE '%(blocked_by_id)%') THEN
    RAISE EXCEPTION 'Preflight failed: customer_profiles index definitions are unexpected.';
  END IF;

  IF to_regclass('public._prisma_migrations') IS NULL THEN
    RAISE EXCEPTION 'Preflight failed: Prisma migration history table is missing; verify migration history manually.';
  END IF;
  IF (SELECT count(*) FROM public._prisma_migrations WHERE migration_name='20261128143000_customer_management_module') <> 1
     OR NOT EXISTS (SELECT 1 FROM public._prisma_migrations WHERE migration_name='20261128143000_customer_management_module' AND finished_at IS NOT NULL AND rolled_back_at IS NULL) THEN
    RAISE EXCEPTION 'Preflight failed: Customer Management migration must have exactly one successful history row.';
  END IF;
  IF (SELECT count(*) FROM public._prisma_migrations WHERE migration_name='20261202100000_coupon_assignment_storage_repair') <> 1
     OR NOT EXISTS (SELECT 1 FROM public._prisma_migrations WHERE migration_name='20261202100000_coupon_assignment_storage_repair' AND finished_at IS NOT NULL AND rolled_back_at IS NULL) THEN
    RAISE EXCEPTION 'Preflight failed: the immediately preceding migration must have exactly one successful history row.';
  END IF;
  IF EXISTS (SELECT 1 FROM public._prisma_migrations WHERE finished_at IS NULL AND rolled_back_at IS NULL) THEN
    RAISE EXCEPTION 'Preflight failed: Prisma migration history contains an unfinished migration; reconcile it before continuing.';
  END IF;
  IF EXISTS (SELECT 1 FROM public._prisma_migrations WHERE migration_name IN ('20261202130000_customer_account_tombstones','20261202140000_customer_account_deletion_reauth')) THEN
    RAISE EXCEPTION 'Preflight failed: this migration or a later deletion migration already appears in Prisma history.';
  END IF;
END $$;
