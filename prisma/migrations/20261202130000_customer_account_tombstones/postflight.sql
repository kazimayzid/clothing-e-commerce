-- Read-only. Run after migration.sql and before reconciling Prisma migration history.
DO $$
DECLARE
  profile_table regclass := to_regclass('public.customer_profiles');
  status_type oid := to_regtype('public."CustomerStatus"');
  expected_columns text[] := ARRAY[
    'blocked_at','blocked_by_id','block_reason','created_at','deleted_at','id',
    'phone','status','updated_at','user_id'
  ];
  actual_column_count integer;
BEGIN
  IF profile_table IS NULL OR status_type IS NULL THEN RAISE EXCEPTION 'Postflight failed: customer_profiles or CustomerStatus is missing.'; END IF;
  IF (SELECT array_agg(enumlabel::text ORDER BY enumsortorder) FROM pg_enum WHERE enumtypid=status_type) IS DISTINCT FROM ARRAY['ACTIVE','BLOCKED','DELETED']::text[] THEN
    RAISE EXCEPTION 'Postflight failed: CustomerStatus does not exactly match ACTIVE, BLOCKED, DELETED.';
  END IF;
  SELECT count(*) INTO actual_column_count FROM pg_attribute WHERE attrelid=profile_table AND attnum>0 AND NOT attisdropped;
  IF actual_column_count <> cardinality(expected_columns)
     OR EXISTS (
       SELECT 1 FROM pg_attribute a
       WHERE a.attrelid=profile_table AND a.attnum>0 AND NOT a.attisdropped
         AND NOT (a.attname::text = ANY(expected_columns))
     )
     OR EXISTS (
       SELECT 1 FROM unnest(expected_columns) AS expected(column_name)
       WHERE NOT EXISTS (
         SELECT 1 FROM pg_attribute a
         WHERE a.attrelid=profile_table AND a.attnum>0 AND NOT a.attisdropped
           AND a.attname::text=expected.column_name
       )
     ) THEN RAISE EXCEPTION 'Postflight failed: customer_profiles has unexpected or missing columns.'; END IF;
  IF EXISTS (
    SELECT 1 FROM pg_attribute a
    WHERE a.attrelid=profile_table AND a.attnum>0 AND NOT a.attisdropped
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
        WHEN 'deleted_at' THEN format_type(a.atttypid,a.atttypmod) <> 'timestamp(3) with time zone' OR a.attnotnull
        ELSE true END
  ) THEN RAISE EXCEPTION 'Postflight failed: customer_profiles has a column with an unexpected type or nullability.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_attrdef d JOIN pg_attribute a ON a.attrelid=d.adrelid AND a.attnum=d.adnum WHERE a.attrelid=profile_table AND a.attname='deleted_at') THEN
    RAISE EXCEPTION 'Postflight failed: deleted_at must have no default.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_attrdef d JOIN pg_attribute a ON a.attrelid=d.adrelid AND a.attnum=d.adnum WHERE a.attrelid=profile_table AND a.attname NOT IN ('status','created_at')) THEN
    RAISE EXCEPTION 'Postflight failed: unexpected column default exists.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_attrdef d JOIN pg_attribute a ON a.attrelid=d.adrelid AND a.attnum=d.adnum WHERE a.attrelid=profile_table AND a.attname='status' AND pg_get_expr(d.adbin,d.adrelid) LIKE '''ACTIVE''::%')
     OR NOT EXISTS (SELECT 1 FROM pg_attrdef d JOIN pg_attribute a ON a.attrelid=d.adrelid AND a.attnum=d.adnum WHERE a.attrelid=profile_table AND a.attname='created_at' AND pg_get_expr(d.adbin,d.adrelid)='CURRENT_TIMESTAMP') THEN
    RAISE EXCEPTION 'Postflight failed: status or created_at default is unexpected.';
  END IF;
  IF (SELECT count(*) FROM pg_constraint WHERE conrelid=profile_table AND contype='p') <> 1
     OR (SELECT count(*) FROM pg_constraint WHERE conrelid=profile_table AND contype='f') <> 2
     OR (SELECT count(*) FROM pg_constraint WHERE conrelid=profile_table AND contype NOT IN ('p','f','n')) <> 0
     OR NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid=profile_table AND conname='customer_profiles_pkey' AND contype='p' AND pg_get_constraintdef(oid)='PRIMARY KEY (id)')
     OR NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid=profile_table AND conname='customer_profiles_user_id_fkey' AND contype='f' AND conkey=ARRAY[(SELECT attnum::smallint FROM pg_attribute WHERE attrelid=profile_table AND attname='user_id')] AND confrelid='public."user"'::regclass AND confkey=ARRAY[(SELECT attnum::smallint FROM pg_attribute WHERE attrelid='public."user"'::regclass AND attname='id')] AND confdeltype='r' AND confupdtype='c' AND convalidated)
     OR NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid=profile_table AND conname='customer_profiles_blocked_by_id_fkey' AND contype='f' AND conkey=ARRAY[(SELECT attnum::smallint FROM pg_attribute WHERE attrelid=profile_table AND attname='blocked_by_id')] AND confrelid='public."user"'::regclass AND confkey=ARRAY[(SELECT attnum::smallint FROM pg_attribute WHERE attrelid='public."user"'::regclass AND attname='id')] AND confdeltype='n' AND confupdtype='c' AND convalidated) THEN
    RAISE EXCEPTION 'Postflight failed: customer_profiles key or foreign-key constraints differ from the expected definitions.';
  END IF;
  IF (SELECT count(*) FROM pg_index WHERE indrelid=profile_table) <> 4
     OR NOT EXISTS (SELECT 1 FROM pg_index WHERE indexrelid='public.customer_profiles_pkey'::regclass AND indisprimary AND replace(pg_get_indexdef(indexrelid),chr(34),'') LIKE '%(id)%')
     OR NOT EXISTS (SELECT 1 FROM pg_index WHERE indexrelid='public.customer_profiles_user_id_key'::regclass AND indisunique AND replace(pg_get_indexdef(indexrelid),chr(34),'') LIKE '%(user_id)%')
     OR NOT EXISTS (SELECT 1 FROM pg_index WHERE indexrelid='public.customer_profiles_status_created_at_idx'::regclass AND NOT indisunique AND replace(pg_get_indexdef(indexrelid),chr(34),'') LIKE '%(status, created_at)%')
     OR NOT EXISTS (SELECT 1 FROM pg_index WHERE indexrelid='public.customer_profiles_blocked_by_id_idx'::regclass AND NOT indisunique AND replace(pg_get_indexdef(indexrelid),chr(34),'') LIKE '%(blocked_by_id)%') THEN
    RAISE EXCEPTION 'Postflight failed: customer_profiles indexes differ from the expected definitions.';
  END IF;
END $$;
