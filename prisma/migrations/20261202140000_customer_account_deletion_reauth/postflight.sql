-- Read-only structural assertions. Run after migration.sql and before resolve.
DO $$
DECLARE
  table_name text;
  tbl regclass;
  expected_columns text[];
  actual_columns text[];
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'public.customer_account_deletion_proofs',
    'public.customer_account_deletion_challenges'
  ] LOOP
    tbl := to_regclass(table_name);
    IF tbl IS NULL THEN RAISE EXCEPTION 'Postflight failed: required table % is missing.', table_name; END IF;

    IF table_name='public.customer_account_deletion_proofs' THEN
      expected_columns := ARRAY['created_at','expires_at','id','session_id','token_hash','user_id'];
    ELSE
      expected_columns := ARRAY['code_verifier','created_at','expires_at','google_subject','id','nonce_hash','session_id','state_hash','user_id'];
    END IF;
    SELECT array_agg(attname::text ORDER BY attname) INTO actual_columns
      FROM pg_attribute WHERE attrelid=tbl AND attnum>0 AND NOT attisdropped;
    IF actual_columns IS DISTINCT FROM expected_columns THEN RAISE EXCEPTION 'Postflight failed: unexpected or missing columns on %.', table_name; END IF;

    IF EXISTS (
      SELECT 1 FROM pg_attribute a
      WHERE a.attrelid=tbl AND a.attnum>0 AND NOT a.attisdropped
        AND (NOT a.attnotnull OR CASE a.attname
          WHEN 'id' THEN format_type(a.atttypid,a.atttypmod)<>'uuid'
          WHEN 'token_hash' THEN format_type(a.atttypid,a.atttypmod)<>'character(64)'
          WHEN 'state_hash' THEN format_type(a.atttypid,a.atttypmod)<>'character(64)'
          WHEN 'nonce_hash' THEN format_type(a.atttypid,a.atttypmod)<>'character(64)'
          WHEN 'user_id' THEN format_type(a.atttypid,a.atttypmod)<>'text'
          WHEN 'session_id' THEN format_type(a.atttypid,a.atttypmod)<>'text'
          WHEN 'expires_at' THEN format_type(a.atttypid,a.atttypmod)<>'timestamp(3) with time zone'
          WHEN 'created_at' THEN format_type(a.atttypid,a.atttypmod)<>'timestamp(3) with time zone'
          WHEN 'code_verifier' THEN format_type(a.atttypid,a.atttypmod)<>'character varying(128)'
          WHEN 'google_subject' THEN format_type(a.atttypid,a.atttypmod)<>'character varying(255)'
          ELSE false END)
    ) THEN RAISE EXCEPTION 'Postflight failed: column type or NOT NULL definition differs on %.', table_name; END IF;

    IF (SELECT count(*) FROM pg_attrdef d JOIN pg_attribute a ON a.attrelid=d.adrelid AND a.attnum=d.adnum WHERE d.adrelid=tbl AND a.attname='created_at' AND pg_get_expr(d.adbin,d.adrelid)='CURRENT_TIMESTAMP')<>1
       OR EXISTS (SELECT 1 FROM pg_attrdef d JOIN pg_attribute a ON a.attrelid=d.adrelid AND a.attnum=d.adnum WHERE d.adrelid=tbl AND a.attname<>'created_at') THEN
      RAISE EXCEPTION 'Postflight failed: column defaults differ on %.', table_name;
    END IF;

    -- PostgreSQL 18 may expose NOT NULL as contype='n'; validate it through
    -- pg_attribute.attnotnull above and exclude it from structural FK counts.
    IF (SELECT count(*) FROM pg_constraint WHERE conrelid=tbl AND contype='p')<>1
       OR (SELECT count(*) FROM pg_constraint WHERE conrelid=tbl AND contype='f')<>2
       OR EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid=tbl AND contype NOT IN ('p','f','n')) THEN
      RAISE EXCEPTION 'Postflight failed: expected exactly one primary key, two foreign keys, and no other structural constraints on %.', table_name;
    END IF;
    IF table_name='public.customer_account_deletion_proofs' THEN
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid=tbl AND conname='customer_account_deletion_proofs_pkey' AND contype='p' AND pg_get_constraintdef(oid)='PRIMARY KEY (id)') THEN
        RAISE EXCEPTION 'Postflight failed: proofs primary key is incorrect.';
      END IF;
    ELSE
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid=tbl AND conname='customer_account_deletion_challenges_pkey' AND contype='p' AND pg_get_constraintdef(oid)='PRIMARY KEY (id)') THEN
        RAISE EXCEPTION 'Postflight failed: challenges primary key is incorrect.';
      END IF;
    END IF;

    IF (SELECT count(*) FROM pg_index WHERE indrelid=tbl)<>4
       OR EXISTS (SELECT 1 FROM pg_index WHERE indrelid=tbl AND (NOT indisvalid OR NOT indisready OR indpred IS NOT NULL OR indexprs IS NOT NULL)) THEN
      RAISE EXCEPTION 'Postflight failed: unexpected, invalid, or missing indexes on %.', table_name;
    END IF;
  END LOOP;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint c
    WHERE c.conrelid='public.customer_account_deletion_proofs'::regclass
      AND c.conname='customer_account_deletion_proofs_user_id_fkey' AND c.contype='f'
      AND c.conkey=ARRAY[(SELECT attnum::smallint FROM pg_attribute WHERE attrelid=c.conrelid AND attname='user_id')]
      AND c.confrelid='public."user"'::regclass
      AND c.confkey=ARRAY[(SELECT attnum::smallint FROM pg_attribute WHERE attrelid=c.confrelid AND attname='id')]
      AND c.confdeltype='c' AND c.confupdtype='c' AND c.convalidated AND NOT c.condeferrable
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_constraint c
    WHERE c.conrelid='public.customer_account_deletion_proofs'::regclass
      AND c.conname='customer_account_deletion_proofs_session_id_fkey' AND c.contype='f'
      AND c.conkey=ARRAY[(SELECT attnum::smallint FROM pg_attribute WHERE attrelid=c.conrelid AND attname='session_id')]
      AND c.confrelid='public.session'::regclass
      AND c.confkey=ARRAY[(SELECT attnum::smallint FROM pg_attribute WHERE attrelid=c.confrelid AND attname='id')]
      AND c.confdeltype='c' AND c.confupdtype='c' AND c.convalidated AND NOT c.condeferrable
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_constraint c
    WHERE c.conrelid='public.customer_account_deletion_challenges'::regclass
      AND c.conname='customer_account_deletion_challenges_user_id_fkey' AND c.contype='f'
      AND c.conkey=ARRAY[(SELECT attnum::smallint FROM pg_attribute WHERE attrelid=c.conrelid AND attname='user_id')]
      AND c.confrelid='public."user"'::regclass
      AND c.confkey=ARRAY[(SELECT attnum::smallint FROM pg_attribute WHERE attrelid=c.confrelid AND attname='id')]
      AND c.confdeltype='c' AND c.confupdtype='c' AND c.convalidated AND NOT c.condeferrable
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_constraint c
    WHERE c.conrelid='public.customer_account_deletion_challenges'::regclass
      AND c.conname='customer_account_deletion_challenges_session_id_fkey' AND c.contype='f'
      AND c.conkey=ARRAY[(SELECT attnum::smallint FROM pg_attribute WHERE attrelid=c.conrelid AND attname='session_id')]
      AND c.confrelid='public.session'::regclass
      AND c.confkey=ARRAY[(SELECT attnum::smallint FROM pg_attribute WHERE attrelid=c.confrelid AND attname='id')]
      AND c.confdeltype='c' AND c.confupdtype='c' AND c.convalidated AND NOT c.condeferrable
  ) THEN
    RAISE EXCEPTION 'Postflight failed: FK columns, parent columns, validation state, or delete/update actions are incorrect.';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_index WHERE indexrelid=to_regclass('public.customer_account_deletion_proofs_pkey') AND indisprimary AND indisunique AND replace(pg_get_indexdef(indexrelid),chr(34),'') LIKE '%USING btree (id)%')
     OR NOT EXISTS (SELECT 1 FROM pg_index WHERE indexrelid=to_regclass('public.customer_account_deletion_proofs_token_hash_key') AND indisunique AND replace(pg_get_indexdef(indexrelid),chr(34),'') LIKE '%USING btree (token_hash)%')
     OR NOT EXISTS (SELECT 1 FROM pg_index WHERE indexrelid=to_regclass('public.customer_account_deletion_proofs_user_id_session_id_idx') AND NOT indisunique AND replace(pg_get_indexdef(indexrelid),chr(34),'') LIKE '%USING btree (user_id, session_id)%')
     OR NOT EXISTS (SELECT 1 FROM pg_index WHERE indexrelid=to_regclass('public.customer_account_deletion_proofs_expires_at_idx') AND NOT indisunique AND replace(pg_get_indexdef(indexrelid),chr(34),'') LIKE '%USING btree (expires_at)%')
     OR NOT EXISTS (SELECT 1 FROM pg_index WHERE indexrelid=to_regclass('public.customer_account_deletion_challenges_pkey') AND indisprimary AND indisunique AND replace(pg_get_indexdef(indexrelid),chr(34),'') LIKE '%USING btree (id)%')
     OR NOT EXISTS (SELECT 1 FROM pg_index WHERE indexrelid=to_regclass('public.customer_account_deletion_challenges_state_hash_key') AND indisunique AND replace(pg_get_indexdef(indexrelid),chr(34),'') LIKE '%USING btree (state_hash)%')
     OR NOT EXISTS (SELECT 1 FROM pg_index WHERE indexrelid=to_regclass('public.customer_account_deletion_challenges_user_id_session_id_idx') AND NOT indisunique AND replace(pg_get_indexdef(indexrelid),chr(34),'') LIKE '%USING btree (user_id, session_id)%')
     OR NOT EXISTS (SELECT 1 FROM pg_index WHERE indexrelid=to_regclass('public.customer_account_deletion_challenges_expires_at_idx') AND NOT indisunique AND replace(pg_get_indexdef(indexrelid),chr(34),'') LIKE '%USING btree (expires_at)%') THEN
    RAISE EXCEPTION 'Postflight failed: one or more expected primary, unique, or lookup index definitions are incorrect.';
  END IF;
END $$;
