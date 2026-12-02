-- Recover only the missing coupon_assignments storage. This is intentionally
-- strict: an existing table must already match the expected structure exactly.
-- No application rows are inserted, updated, deleted, or truncated.
BEGIN;

DO $$
DECLARE
  target regclass := to_regclass('public.coupon_assignments');
  coupons regclass := to_regclass('public.coupons');
  users regclass := to_regclass('public."user"');
  migrations regclass := to_regclass('public._prisma_migrations');
  parent record;
  id_att smallint;
  key_count integer;
  count_found integer;
  unexpected_name text;
  table_column_count integer;
  constraint_count integer;
  index_count integer;
  spec record;
  child_att smallint;
  parent_att smallint;
BEGIN
  IF coupons IS NULL OR users IS NULL OR migrations IS NULL THEN
    RAISE EXCEPTION 'Required public.coupons, public.user, or migration history is missing; recovery stopped.';
  END IF;
  SELECT count(*) INTO count_found FROM public._prisma_migrations
    WHERE migration_name='20261201120000_coupon_discount_management' AND finished_at IS NOT NULL AND rolled_back_at IS NULL;
  IF count_found <> 1 THEN RAISE EXCEPTION 'Expected one successful coupon migration 12 history row; recovery stopped.'; END IF;
  SELECT count(*) INTO count_found FROM public._prisma_migrations
    WHERE migration_name='20261201130000_coupon_security_data_integrity' AND finished_at IS NOT NULL AND rolled_back_at IS NULL
      AND checksum='967fdf4f1bc65f5c68f852584763364d0c19ef1ae58e006aaae85bbca0b0fa43';
  IF count_found <> 1 THEN RAISE EXCEPTION 'Reviewed coupon migration 13 is not recorded with its expected checksum; recovery stopped.'; END IF;

  FOR parent IN SELECT * FROM (VALUES ('coupons'::text,'uuid'::text),('user'::text,'text'::text)) AS v(table_name,type_name)
  LOOP
    SELECT attnum INTO id_att FROM pg_attribute WHERE attrelid=to_regclass(format('public.%I',parent.table_name)) AND attname='id' AND NOT attisdropped;
    IF id_att IS NULL OR format_type((SELECT atttypid FROM pg_attribute WHERE attrelid=to_regclass(format('public.%I',parent.table_name)) AND attnum=id_att),(SELECT atttypmod FROM pg_attribute WHERE attrelid=to_regclass(format('public.%I',parent.table_name)) AND attnum=id_att))<>parent.type_name
       OR NOT (SELECT attnotnull FROM pg_attribute WHERE attrelid=to_regclass(format('public.%I',parent.table_name)) AND attnum=id_att) THEN
      RAISE EXCEPTION 'public.%.id must be % NOT NULL; recovery stopped.',parent.table_name,upper(parent.type_name);
    END IF;
    SELECT count(*) INTO key_count FROM pg_constraint WHERE conrelid=to_regclass(format('public.%I',parent.table_name)) AND contype='p';
    IF key_count<>1 OR NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid=to_regclass(format('public.%I',parent.table_name)) AND contype='p' AND convalidated AND conkey=ARRAY[id_att]::smallint[]) THEN
      RAISE EXCEPTION 'public.%.id is not the sole validated primary key; recovery stopped.',parent.table_name;
    END IF;
  END LOOP;

  SELECT c.relname INTO unexpected_name FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
   WHERE n.nspname='public' AND c.relkind IN ('r','p') AND c.relname<>'coupon_assignments'
    AND (c.relname ILIKE '%coupon%assign%' OR (SELECT count(*) FROM pg_attribute a WHERE a.attrelid=c.oid AND NOT a.attisdropped AND a.attname IN ('coupon_id','user_id','assigned_by_id','assigned_at'))=4)
   LIMIT 1;
  IF unexpected_name IS NOT NULL THEN RAISE EXCEPTION 'Possible alternate assignment table public.% exists; recovery stopped to preserve data.',unexpected_name; END IF;

  IF target IS NULL THEN
    CREATE TABLE public.coupon_assignments (
      coupon_id UUID NOT NULL,
      user_id TEXT NOT NULL,
      assigned_by_id TEXT,
      assigned_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT coupon_assignments_pkey PRIMARY KEY (coupon_id,user_id),
      CONSTRAINT coupon_assignments_coupon_id_fkey FOREIGN KEY (coupon_id) REFERENCES public.coupons(id) ON DELETE CASCADE ON UPDATE CASCADE,
      CONSTRAINT coupon_assignments_user_id_fkey FOREIGN KEY (user_id) REFERENCES public."user"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
      CONSTRAINT coupon_assignments_assigned_by_id_fkey FOREIGN KEY (assigned_by_id) REFERENCES public."user"(id) ON DELETE SET NULL ON UPDATE CASCADE
    );
    CREATE INDEX coupon_assignments_user_id_coupon_id_idx ON public.coupon_assignments USING btree (user_id,coupon_id);
    RETURN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_class WHERE oid=target AND relkind='r') THEN
    RAISE EXCEPTION 'Existing public.coupon_assignments is not an ordinary table; recovery stopped.';
  END IF;

  -- Existing table: require exact compatibility and make no structural changes.
  SELECT count(*) INTO table_column_count FROM pg_attribute WHERE attrelid=target AND attnum>0 AND NOT attisdropped;
  IF table_column_count<>4 THEN RAISE EXCEPTION 'Existing coupon_assignments has % columns; expected exactly 4. Recovery stopped.',table_column_count; END IF;
  FOR spec IN SELECT * FROM (VALUES
    ('coupon_id'::text,'uuid'::text,true,NULL::text),
    ('user_id'::text,'text'::text,true,NULL::text),
    ('assigned_by_id'::text,'text'::text,false,NULL::text),
    ('assigned_at'::text,'timestamp(3) with time zone'::text,true,'time_default'::text)
  ) AS v(name,type_name,not_null,default_kind)
  LOOP
    SELECT format_type(a.atttypid,a.atttypmod) AS type_name,a.attnotnull AS not_null,
      CASE WHEN a.atthasdef THEN pg_get_expr(d.adbin,d.adrelid) END AS default_expr
      INTO parent FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum
      WHERE a.attrelid=target AND a.attname=spec.name AND a.attnum>0 AND NOT a.attisdropped;
    IF NOT FOUND OR parent.type_name<>spec.type_name OR parent.not_null<>spec.not_null THEN
      RAISE EXCEPTION 'Existing coupon_assignments.% has unexpected/missing type or nullability; recovery stopped.',spec.name;
    END IF;
    IF spec.default_kind IS NULL AND parent.default_expr IS NOT NULL THEN RAISE EXCEPTION 'Existing coupon_assignments.% has an unexpected default; recovery stopped.',spec.name; END IF;
    IF spec.default_kind='time_default' AND (parent.default_expr IS NULL OR lower(regexp_replace(parent.default_expr,'[[:space:]]','','g')) NOT IN ('current_timestamp','now()')) THEN
      RAISE EXCEPTION 'Existing coupon_assignments.assigned_at has unexpected default; recovery stopped.';
    END IF;
  END LOOP;

  SELECT count(*) INTO constraint_count FROM pg_constraint WHERE conrelid=target;
  IF constraint_count<>4 THEN RAISE EXCEPTION 'Existing coupon_assignments has % constraints; expected one primary key and three foreign keys. Recovery stopped.',constraint_count; END IF;
  SELECT attnum INTO child_att FROM pg_attribute WHERE attrelid=target AND attname='coupon_id' AND NOT attisdropped;
  SELECT attnum INTO parent_att FROM pg_attribute WHERE attrelid=target AND attname='user_id' AND NOT attisdropped;
  IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid=target AND contype='p' AND conname='coupon_assignments_pkey' AND convalidated AND conkey=ARRAY[child_att,parent_att]::smallint[]) THEN
    RAISE EXCEPTION 'Existing coupon_assignments primary key is not exactly (coupon_id,user_id); recovery stopped.';
  END IF;
  IF EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid=target AND contype IN ('u','c','x')) THEN RAISE EXCEPTION 'Unexpected UNIQUE/CHECK/exclusion constraint exists; recovery stopped.'; END IF;

  FOR spec IN SELECT * FROM (VALUES
    ('coupon_assignments_coupon_id_fkey'::text,'coupon_id'::text,'coupons'::text,'id'::text,'c'::"char"),
    ('coupon_assignments_user_id_fkey'::text,'user_id'::text,'user'::text,'id'::text,'r'::"char"),
    ('coupon_assignments_assigned_by_id_fkey'::text,'assigned_by_id'::text,'user'::text,'id'::text,'n'::"char")
  ) AS v(constraint_name,child_name,parent_name,parent_column,delete_action)
  LOOP
    SELECT attnum INTO child_att FROM pg_attribute WHERE attrelid=target AND attname=spec.child_name AND NOT attisdropped;
    SELECT attnum INTO parent_att FROM pg_attribute WHERE attrelid=to_regclass(format('public.%I',spec.parent_name)) AND attname=spec.parent_column AND NOT attisdropped;
    SELECT count(*) INTO count_found FROM pg_constraint f WHERE f.conrelid=target AND f.contype='f' AND f.conname=spec.constraint_name
      AND f.confrelid=to_regclass(format('public.%I',spec.parent_name)) AND f.conkey=ARRAY[child_att]::smallint[] AND f.confkey=ARRAY[parent_att]::smallint[]
      AND f.confdeltype=spec.delete_action AND f.confupdtype='c' AND f.convalidated;
    IF count_found<>1 THEN RAISE EXCEPTION 'Existing FK % is missing or has unexpected reference/actions; recovery stopped.',spec.constraint_name; END IF;
  END LOOP;
  SELECT count(*) INTO index_count FROM pg_index WHERE indrelid=target;
  SELECT attnum INTO child_att FROM pg_attribute WHERE attrelid=target AND attname='coupon_id' AND NOT attisdropped;
  SELECT attnum INTO parent_att FROM pg_attribute WHERE attrelid=target AND attname='user_id' AND NOT attisdropped;
  IF index_count<>2 OR NOT EXISTS(SELECT 1 FROM pg_index i JOIN pg_class x ON x.oid=i.indexrelid JOIN pg_am am ON am.oid=x.relam WHERE i.indrelid=target AND x.relname='coupon_assignments_pkey' AND i.indisprimary AND i.indisunique AND i.indisvalid AND i.indisready AND i.indnatts=2 AND am.amname='btree' AND i.indkey[0]=child_att AND i.indkey[1]=parent_att AND i.indpred IS NULL AND i.indexprs IS NULL)
    OR NOT EXISTS(SELECT 1 FROM pg_index i JOIN pg_class x ON x.oid=i.indexrelid JOIN pg_am am ON am.oid=x.relam WHERE i.indrelid=target AND x.relname='coupon_assignments_user_id_coupon_id_idx' AND NOT i.indisprimary AND NOT i.indisunique AND i.indisvalid AND i.indisready AND i.indnatts=2 AND am.amname='btree' AND i.indkey[0]=parent_att AND i.indkey[1]=child_att AND i.indpred IS NULL AND i.indexprs IS NULL) THEN
    RAISE EXCEPTION 'Existing coupon_assignments has unexpected/missing indexes; recovery stopped.';
  END IF;
  RAISE NOTICE 'Existing coupon_assignments matches expected structure; no changes required.';
END $$;

COMMIT;
