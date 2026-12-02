-- Read-only preflight. Run against the confirmed Neon project/branch and public schema.
-- Stops on unexpected schema/history. If coupon_assignments is absent, expected table
-- constraints and indexes are necessarily absent and the parent keys are verified.
DO $$
DECLARE
  target regclass := to_regclass('public.coupon_assignments');
  coupons regclass := to_regclass('public.coupons');
  users regclass := to_regclass('public."user"');
  migrations regclass := to_regclass('public._prisma_migrations');
  id_att smallint;
  key_count integer;
  applied_count integer;
  unexpected_name text;
  expected record;
  actual record;
  expected_count integer;
  actual_count integer;
  pk_coupon smallint;
  pk_user smallint;
  fk_count integer;
  index_count integer;
  candidate record;
BEGIN
  IF coupons IS NULL OR users IS NULL OR migrations IS NULL THEN
    RAISE EXCEPTION 'Required public.coupons, public.user, or public._prisma_migrations is missing; verify database target and migration history.';
  END IF;

  -- Verify both parent IDs are the expected non-null type and sole primary key.
  FOR expected IN SELECT * FROM (VALUES ('coupons'::text, 'uuid'::text), ('user'::text, 'text'::text)) AS v(table_name, id_type)
  LOOP
    SELECT attnum INTO id_att FROM pg_attribute
      WHERE attrelid = to_regclass(format('public.%I', expected.table_name))
        AND attname = 'id' AND NOT attisdropped;
    IF id_att IS NULL OR format_type((SELECT atttypid FROM pg_attribute WHERE attrelid = to_regclass(format('public.%I', expected.table_name)) AND attnum = id_att), (SELECT atttypmod FROM pg_attribute WHERE attrelid = to_regclass(format('public.%I', expected.table_name)) AND attnum = id_att)) <> expected.id_type
       OR NOT (SELECT attnotnull FROM pg_attribute WHERE attrelid = to_regclass(format('public.%I', expected.table_name)) AND attnum = id_att) THEN
      RAISE EXCEPTION 'public.%.id must be % NOT NULL; stop before recovery.', expected.table_name, upper(expected.id_type);
    END IF;
    SELECT count(*) INTO key_count FROM pg_constraint WHERE conrelid = to_regclass(format('public.%I', expected.table_name)) AND contype = 'p';
    IF key_count <> 1 OR NOT EXISTS (
      SELECT 1 FROM pg_constraint WHERE conrelid = to_regclass(format('public.%I', expected.table_name))
        AND contype = 'p' AND convalidated AND conkey = ARRAY[id_att]::smallint[]
    ) THEN
      RAISE EXCEPTION 'public.%.id is not the sole validated primary key; stop before recovery.', expected.table_name;
    END IF;
  END LOOP;

  -- Migration 12 must be recorded as successful. Its historical checksum is
  -- reported but deliberately not compared or changed in this recovery script.
  SELECT count(*) INTO applied_count
    FROM public._prisma_migrations
    WHERE migration_name = '20261201120000_coupon_discount_management'
      AND finished_at IS NOT NULL AND rolled_back_at IS NULL;
  IF applied_count <> 1 THEN
    RAISE EXCEPTION 'Expected exactly one successful migration-12 history row; found %. Stop and reconcile migration history.', applied_count;
  END IF;
  SELECT count(*) INTO applied_count FROM public._prisma_migrations
    WHERE migration_name = '20261201130000_coupon_security_data_integrity'
      AND finished_at IS NOT NULL AND rolled_back_at IS NULL AND checksum = '967fdf4f1bc65f5c68f852584763364d0c19ef1ae58e006aaae85bbca0b0fa43';
  IF applied_count <> 1 THEN
    RAISE EXCEPTION 'Migration 13 must have exactly one successful history row with the reviewed checksum; stop and reconcile migration history.';
  END IF;
  IF EXISTS (SELECT 1 FROM public._prisma_migrations WHERE migration_name = '20261202100000_coupon_assignment_storage_repair' AND finished_at IS NOT NULL AND rolled_back_at IS NULL) THEN
    RAISE EXCEPTION 'Migration 14 is already recorded as applied; run postflight instead of executing it again.';
  END IF;

  -- A differently named or structurally similar table may contain assignments.
  SELECT c.relname INTO unexpected_name
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relkind IN ('r','p') AND c.relname <> 'coupon_assignments'
    AND (c.relname ILIKE '%coupon%assign%' OR (
      (SELECT count(*) FROM pg_attribute a WHERE a.attrelid = c.oid AND NOT a.attisdropped
        AND a.attname IN ('coupon_id','user_id','assigned_by_id','assigned_at')) = 4
    ))
  LIMIT 1;
  IF unexpected_name IS NOT NULL THEN
    RAISE EXCEPTION 'Possible alternate coupon assignment table public.% exists; inspect and preserve it before recovery.', unexpected_name;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_class ix JOIN pg_namespace n ON n.oid=ix.relnamespace
    WHERE n.nspname='public' AND ix.relname='coupon_assignments_user_id_coupon_id_idx'
      AND (target IS NULL OR ix.oid NOT IN (SELECT indexrelid FROM pg_index WHERE indrelid=target))) THEN
    RAISE EXCEPTION 'Expected lookup-index name is already used by another relation; inspect before recovery.';
  END IF;

  IF target IS NULL THEN
    RAISE NOTICE 'coupon_assignments is absent. Parent IDs/primary keys and migration history passed; recovery may create the expected empty table.';
    RETURN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_class WHERE oid=target AND relkind='r') THEN
    RAISE EXCEPTION 'public.coupon_assignments exists but is not an ordinary table; stop and inspect.';
  END IF;

  -- Existing table must have exactly the expected four columns and no extras.
  SELECT count(*) INTO actual_count FROM pg_attribute WHERE attrelid = target AND attnum > 0 AND NOT attisdropped;
  IF actual_count <> 4 THEN RAISE EXCEPTION 'coupon_assignments has % live columns; expected exactly 4. Stop and inspect.', actual_count; END IF;
  FOR expected IN SELECT * FROM (VALUES
    ('coupon_id'::text, 'uuid'::text, true, NULL::text),
    ('user_id'::text, 'text'::text, true, NULL::text),
    ('assigned_by_id'::text, 'text'::text, false, NULL::text),
    ('assigned_at'::text, 'timestamp(3) with time zone'::text, true, 'time_default'::text)
  ) AS v(name, type_name, not_null, default_kind)
  LOOP
    SELECT format_type(a.atttypid,a.atttypmod) AS type_name, a.attnotnull AS not_null,
      CASE WHEN a.atthasdef THEN pg_get_expr(d.adbin,d.adrelid) END AS default_expr
      INTO actual FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum
      WHERE a.attrelid=target AND a.attname=expected.name AND a.attnum>0 AND NOT a.attisdropped;
    IF NOT FOUND OR actual.type_name <> expected.type_name OR actual.not_null <> expected.not_null THEN
      RAISE EXCEPTION 'coupon_assignments.% has an unexpected/missing type or nullability; expected % %.', expected.name, expected.type_name, CASE WHEN expected.not_null THEN 'NOT NULL' ELSE 'NULLABLE' END;
    END IF;
    IF expected.default_kind IS NULL AND actual.default_expr IS NOT NULL THEN
      RAISE EXCEPTION 'coupon_assignments.% has an unexpected default; expected none.', expected.name;
    ELSIF expected.default_kind = 'time_default' AND (actual.default_expr IS NULL OR lower(regexp_replace(actual.default_expr, '[[:space:]]', '', 'g')) NOT IN ('current_timestamp','now()')) THEN
      RAISE EXCEPTION 'coupon_assignments.assigned_at has unexpected default %; expected CURRENT_TIMESTAMP/now().', actual.default_expr;
    END IF;
  END LOOP;

  SELECT attnum INTO pk_coupon FROM pg_attribute WHERE attrelid=target AND attname='coupon_id' AND NOT attisdropped;
  SELECT attnum INTO pk_user FROM pg_attribute WHERE attrelid=target AND attname='user_id' AND NOT attisdropped;
  SELECT count(*) INTO actual_count FROM pg_constraint WHERE conrelid=target AND contype='p';
  IF actual_count <> 1 OR NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid=target AND contype='p' AND conname='coupon_assignments_pkey' AND convalidated AND conkey=ARRAY[pk_coupon,pk_user]::smallint[]) THEN
    RAISE EXCEPTION 'Existing coupon_assignments primary key is missing, duplicated, or not exactly (coupon_id,user_id).';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid=target AND contype IN ('u','c','x')) THEN
    RAISE EXCEPTION 'Unexpected UNIQUE, CHECK, or exclusion constraint exists on coupon_assignments; inspect before recovery.';
  END IF;

  -- Expected FK mappings/actions. Missing expected FKs are reported as a stop
  -- condition for an existing table; the migration will not rewrite that table.
  SELECT count(*) INTO fk_count FROM pg_constraint WHERE conrelid=target AND contype='f';
  IF fk_count <> 3 THEN RAISE EXCEPTION 'Existing coupon_assignments has % FKs; expected exactly 3. Stop and inspect.', fk_count; END IF;
  FOR expected IN SELECT * FROM (VALUES
    ('coupon_assignments_coupon_id_fkey'::text,'coupon_id'::text,'coupons'::text,'id'::text,'c'::"char"),
    ('coupon_assignments_user_id_fkey'::text,'user_id'::text,'user'::text,'id'::text,'r'::"char"),
    ('coupon_assignments_assigned_by_id_fkey'::text,'assigned_by_id'::text,'user'::text,'id'::text,'n'::"char")
  ) AS v(constraint_name, child_name, parent_name, parent_column, delete_action)
  LOOP
    SELECT child.attnum INTO id_att FROM pg_attribute child WHERE child.attrelid=target AND child.attname=expected.child_name AND NOT child.attisdropped;
    SELECT parent.attnum INTO key_count FROM pg_attribute parent WHERE parent.attrelid=to_regclass(format('public.%I',expected.parent_name)) AND parent.attname=expected.parent_column AND NOT parent.attisdropped;
    SELECT count(*) INTO actual_count FROM pg_constraint f
      WHERE f.conrelid=target AND f.contype='f' AND f.conname=expected.constraint_name
        AND f.confrelid=to_regclass(format('public.%I',expected.parent_name))
        AND f.conkey=ARRAY[id_att]::smallint[] AND f.confkey=ARRAY[key_count]::smallint[]
        AND f.confdeltype=expected.delete_action AND f.confupdtype='c' AND f.convalidated;
    IF actual_count <> 1 THEN RAISE EXCEPTION 'Expected FK % with correct columns/actions is missing or incorrect.', expected.constraint_name; END IF;
  END LOOP;
  IF (SELECT count(*) FROM pg_constraint WHERE conrelid=target) <> 4 THEN
    RAISE EXCEPTION 'Unexpected additional constraint exists on coupon_assignments.';
  END IF;

  SELECT count(*) INTO index_count FROM pg_index WHERE indrelid=target;
  IF index_count <> 2 THEN RAISE EXCEPTION 'coupon_assignments has % indexes; expected exactly the primary-key index and one lookup index.', index_count; END IF;
  SELECT attnum INTO pk_coupon FROM pg_attribute WHERE attrelid=target AND attname='coupon_id' AND NOT attisdropped;
  SELECT attnum INTO pk_user FROM pg_attribute WHERE attrelid=target AND attname='user_id' AND NOT attisdropped;
  SELECT attnum INTO id_att FROM pg_attribute WHERE attrelid=target AND attname='assigned_by_id' AND NOT attisdropped;
  IF NOT EXISTS (SELECT 1 FROM pg_index i JOIN pg_class ix ON ix.oid=i.indexrelid JOIN pg_am am ON am.oid=ix.relam WHERE i.indrelid=target AND ix.relname='coupon_assignments_pkey' AND i.indisprimary AND i.indisunique AND i.indisvalid AND i.indisready AND i.indnatts=2 AND am.amname='btree' AND i.indkey[0]=pk_coupon AND i.indkey[1]=pk_user AND i.indpred IS NULL AND i.indexprs IS NULL)
     OR NOT EXISTS (SELECT 1 FROM pg_index i JOIN pg_class ix ON ix.oid=i.indexrelid JOIN pg_am am ON am.oid=ix.relam WHERE i.indrelid=target AND ix.relname='coupon_assignments_user_id_coupon_id_idx' AND NOT i.indisprimary AND NOT i.indisunique AND i.indisvalid AND i.indisready AND i.indnatts=2 AND am.amname='btree' AND i.indkey[0]=pk_user AND i.indkey[1]=pk_coupon AND i.indpred IS NULL AND i.indexprs IS NULL) THEN
    RAISE EXCEPTION 'coupon_assignments indexes do not exactly match the expected primary and user/coupon lookup indexes.';
  END IF;

  -- FK additions/replacements are intentionally not attempted on an existing table.
  RAISE NOTICE 'Existing coupon_assignments exactly matches the recovery schema; migration may safely no-op.';
END $$;
