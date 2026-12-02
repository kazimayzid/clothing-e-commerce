-- Assertions after manual execution or migration application. Fails on any drift.
DO $$
DECLARE
  target regclass := to_regclass('public.coupon_assignments');
  expected record;
  actual record;
  actual_count integer;
  child_att smallint;
  parent_att smallint;
BEGIN
  IF target IS NULL THEN RAISE EXCEPTION 'Postflight failed: public.coupon_assignments does not exist.'; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_class WHERE oid=target AND relkind='r') THEN RAISE EXCEPTION 'Postflight failed: coupon_assignments is not an ordinary table.'; END IF;

  SELECT count(*) INTO actual_count FROM pg_attribute WHERE attrelid=target AND attnum>0 AND NOT attisdropped;
  IF actual_count<>4 THEN RAISE EXCEPTION 'Postflight failed: expected exactly 4 columns; found %.',actual_count; END IF;
  FOR expected IN SELECT * FROM (VALUES
    ('coupon_id'::text,'uuid'::text,true,NULL::text),
    ('user_id'::text,'text'::text,true,NULL::text),
    ('assigned_by_id'::text,'text'::text,false,NULL::text),
    ('assigned_at'::text,'timestamp(3) with time zone'::text,true,'time_default'::text)
  ) AS v(name,type_name,not_null,default_kind)
  LOOP
    SELECT format_type(a.atttypid,a.atttypmod) AS type_name,a.attnotnull AS not_null,
      CASE WHEN a.atthasdef THEN pg_get_expr(d.adbin,d.adrelid) END AS default_expr
      INTO actual FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum
      WHERE a.attrelid=target AND a.attname=expected.name AND a.attnum>0 AND NOT a.attisdropped;
    IF NOT FOUND OR actual.type_name<>expected.type_name OR actual.not_null<>expected.not_null THEN
      RAISE EXCEPTION 'Postflight failed: column % type/nullability is wrong; expected % %.',expected.name,expected.type_name,CASE WHEN expected.not_null THEN 'NOT NULL' ELSE 'NULLABLE' END;
    END IF;
    IF expected.default_kind IS NULL AND actual.default_expr IS NOT NULL THEN RAISE EXCEPTION 'Postflight failed: column % must have no default.',expected.name; END IF;
    IF expected.default_kind='time_default' AND (actual.default_expr IS NULL OR lower(regexp_replace(actual.default_expr,'[[:space:]]','','g')) NOT IN ('current_timestamp','now()')) THEN
      RAISE EXCEPTION 'Postflight failed: assigned_at default is unexpected.';
    END IF;
  END LOOP;

  SELECT attnum INTO child_att FROM pg_attribute WHERE attrelid=target AND attname='coupon_id' AND NOT attisdropped;
  SELECT attnum INTO parent_att FROM pg_attribute WHERE attrelid=target AND attname='user_id' AND NOT attisdropped;
  SELECT count(*) INTO actual_count FROM pg_constraint WHERE conrelid=target AND contype='p';
  IF actual_count<>1 OR NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid=target AND contype='p' AND conname='coupon_assignments_pkey' AND convalidated AND conkey=ARRAY[child_att,parent_att]::smallint[]) THEN
    RAISE EXCEPTION 'Postflight failed: primary key must be exactly (coupon_id,user_id).';
  END IF;
  IF EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid=target AND contype IN ('u','c','x')) THEN
    RAISE EXCEPTION 'Postflight failed: unexpected UNIQUE, CHECK, or exclusion constraint exists.';
  END IF;
  -- PostgreSQL versions that expose NOT NULL constraints in pg_constraint use
  -- contype='n'. Those are validated above through pg_attribute.attnotnull and
  -- are deliberately excluded from the structural PK/FK constraint count.
  IF (SELECT count(*) FROM pg_constraint WHERE conrelid=target AND contype<>'n')<>4 THEN
    RAISE EXCEPTION 'Postflight failed: unexpected or missing structural constraints (expected one primary key and three foreign keys; NOT NULL metadata is checked separately).';
  END IF;

  FOR expected IN SELECT * FROM (VALUES
    ('coupon_assignments_coupon_id_fkey'::text,'coupon_id'::text,'coupons'::text,'id'::text,'c'::"char"),
    ('coupon_assignments_user_id_fkey'::text,'user_id'::text,'user'::text,'id'::text,'r'::"char"),
    ('coupon_assignments_assigned_by_id_fkey'::text,'assigned_by_id'::text,'user'::text,'id'::text,'n'::"char")
  ) AS v(constraint_name,child_name,parent_name,parent_column,delete_action)
  LOOP
    SELECT attnum INTO child_att FROM pg_attribute WHERE attrelid=target AND attname=expected.child_name AND NOT attisdropped;
    SELECT attnum INTO parent_att FROM pg_attribute WHERE attrelid=to_regclass(format('public.%I',expected.parent_name)) AND attname=expected.parent_column AND NOT attisdropped;
    SELECT count(*) INTO actual_count FROM pg_constraint f WHERE f.conrelid=target AND f.contype='f' AND f.conname=expected.constraint_name
      AND f.confrelid=to_regclass(format('public.%I',expected.parent_name)) AND f.conkey=ARRAY[child_att]::smallint[] AND f.confkey=ARRAY[parent_att]::smallint[]
      AND f.confdeltype=expected.delete_action AND f.confupdtype='c' AND f.convalidated;
    IF actual_count<>1 THEN RAISE EXCEPTION 'Postflight failed: FK % has wrong/missing columns, validation, or delete/update action.',expected.constraint_name; END IF;
  END LOOP;

  SELECT attnum INTO child_att FROM pg_attribute WHERE attrelid=target AND attname='coupon_id' AND NOT attisdropped;
  SELECT attnum INTO parent_att FROM pg_attribute WHERE attrelid=target AND attname='user_id' AND NOT attisdropped;
  IF (SELECT count(*) FROM pg_index WHERE indrelid=target)<>2
    OR NOT EXISTS(SELECT 1 FROM pg_index i JOIN pg_class x ON x.oid=i.indexrelid JOIN pg_am am ON am.oid=x.relam WHERE i.indrelid=target AND x.relname='coupon_assignments_pkey' AND i.indisprimary AND i.indisunique AND i.indisvalid AND i.indisready AND i.indnatts=2 AND am.amname='btree' AND i.indkey[0]=child_att AND i.indkey[1]=parent_att AND i.indpred IS NULL AND i.indexprs IS NULL)
    OR NOT EXISTS(SELECT 1 FROM pg_index i JOIN pg_class x ON x.oid=i.indexrelid JOIN pg_am am ON am.oid=x.relam WHERE i.indrelid=target AND x.relname='coupon_assignments_user_id_coupon_id_idx' AND NOT i.indisprimary AND NOT i.indisunique AND i.indisvalid AND i.indisready AND i.indnatts=2 AND am.amname='btree' AND i.indkey[0]=parent_att AND i.indkey[1]=child_att AND i.indpred IS NULL AND i.indexprs IS NULL) THEN
    RAISE EXCEPTION 'Postflight failed: indexes are missing, unexpected, or have incorrect definitions.';
  END IF;
  IF EXISTS(SELECT 1 FROM pg_class x JOIN pg_namespace n ON n.oid=x.relnamespace WHERE n.nspname='public' AND x.relname='coupon_assignments_user_id_coupon_id_idx' AND x.oid NOT IN (SELECT indexrelid FROM pg_index WHERE indrelid=target)) THEN
    RAISE EXCEPTION 'Postflight failed: expected index name is attached to another relation.';
  END IF;
END $$;

SELECT 'PASS' AS coupon_assignment_storage_postflight;
