-- Read-only structural assertions. Run after migration.sql and before migration-history reconciliation.
DO $$
DECLARE
  tbl regclass := to_regclass('public.customer_account_deletion_otp_challenges');
  actual_columns text[];
  expected_columns text[] := ARRAY['attempts','code_hash','consumed_at','created_at','email_hash','expires_at','id','invalidated_at','session_id','status','user_id'];
BEGIN
  IF tbl IS NULL THEN RAISE EXCEPTION 'Postflight failed: OTP challenge table is missing.'; END IF;
  IF (SELECT array_agg(attname::text ORDER BY attname) FROM pg_attribute WHERE attrelid=tbl AND attnum>0 AND NOT attisdropped) IS DISTINCT FROM expected_columns THEN
    RAISE EXCEPTION 'Postflight failed: OTP challenge columns differ from the exact expected set.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM (VALUES
      ('id','uuid',true),
      ('user_id','text',true),
      ('session_id','text',true),
      ('email_hash','character(64)',true),
      ('code_hash','character(64)',true),
      ('status','"CustomerAccountDeletionOtpStatus"',true),
      ('attempts','integer',true),
      ('expires_at','timestamp(3) with time zone',true),
      ('created_at','timestamp(3) with time zone',true),
      ('consumed_at','timestamp(3) with time zone',false),
      ('invalidated_at','timestamp(3) with time zone',false)
    ) AS e(column_name, expected_type, expected_not_null)
    LEFT JOIN pg_attribute a ON a.attrelid=tbl AND a.attname=e.column_name AND a.attnum>0 AND NOT a.attisdropped
    WHERE a.attname IS NULL OR format_type(a.atttypid,a.atttypmod)<>e.expected_type OR a.attnotnull<>e.expected_not_null
  ) THEN RAISE EXCEPTION 'Postflight failed: an OTP challenge column has an unexpected type or nullability.'; END IF;
  IF (SELECT count(*) FROM pg_attrdef d JOIN pg_attribute a ON a.attrelid=d.adrelid AND a.attnum=d.adnum WHERE d.adrelid=tbl)<>3
     OR NOT EXISTS (SELECT 1 FROM pg_attrdef d JOIN pg_attribute a ON a.attrelid=d.adrelid AND a.attnum=d.adnum WHERE d.adrelid=tbl AND a.attname='status' AND pg_get_expr(d.adbin,d.adrelid)='''PENDING_DELIVERY''::"CustomerAccountDeletionOtpStatus"')
     OR NOT EXISTS (SELECT 1 FROM pg_attrdef d JOIN pg_attribute a ON a.attrelid=d.adrelid AND a.attnum=d.adnum WHERE d.adrelid=tbl AND a.attname='attempts' AND pg_get_expr(d.adbin,d.adrelid)='0')
     OR NOT EXISTS (SELECT 1 FROM pg_attrdef d JOIN pg_attribute a ON a.attrelid=d.adrelid AND a.attnum=d.adnum WHERE d.adrelid=tbl AND a.attname='created_at' AND pg_get_expr(d.adbin,d.adrelid)='CURRENT_TIMESTAMP') THEN
    RAISE EXCEPTION 'Postflight failed: OTP challenge defaults differ from the reviewed schema.';
  END IF;
  IF (SELECT array_agg(enumlabel::text ORDER BY enumsortorder) FROM pg_enum WHERE enumtypid=to_regtype('public."CustomerAccountDeletionOtpStatus"')) IS DISTINCT FROM ARRAY['PENDING_DELIVERY','ACTIVE','CONSUMED','INVALIDATED']::text[] THEN
    RAISE EXCEPTION 'Postflight failed: OTP lifecycle enum labels or ordering are incorrect.';
  END IF;
  -- PostgreSQL 18 may expose NOT NULL entries as contype='n'; attnotnull is validated above.
  IF (SELECT count(*) FROM pg_constraint WHERE conrelid=tbl AND contype='p')<>1
     OR (SELECT count(*) FROM pg_constraint WHERE conrelid=tbl AND contype='f')<>2
     OR (SELECT count(*) FROM pg_constraint WHERE conrelid=tbl AND contype='c')<>3
     OR EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid=tbl AND contype NOT IN ('p','f','c','n')) THEN
    RAISE EXCEPTION 'Postflight failed: unexpected or missing structural constraints.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid=tbl AND conname='customer_account_deletion_otp_challenges_pkey' AND contype='p' AND pg_get_constraintdef(oid)='PRIMARY KEY (id)')
     OR NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid=tbl AND conname='customer_account_deletion_otp_challenges_attempts_check' AND contype='c' AND regexp_replace(pg_get_constraintdef(oid), '["()[:space:]]', '', 'g')='CHECKattempts>=0ANDattempts<=5' AND convalidated AND NOT condeferrable)
     OR NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid=tbl AND conname='customer_account_deletion_otp_challenges_expiry_check' AND contype='c' AND regexp_replace(pg_get_constraintdef(oid), '["()[:space:]]', '', 'g')='CHECKexpires_at>created_at' AND convalidated AND NOT condeferrable)
     OR NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid=tbl AND conname='customer_account_deletion_otp_challenges_state_check' AND contype='c' AND pg_get_constraintdef(oid) LIKE '%PENDING_DELIVERY%' AND pg_get_constraintdef(oid) LIKE '%ACTIVE%' AND pg_get_constraintdef(oid) LIKE '%CONSUMED%' AND pg_get_constraintdef(oid) LIKE '%INVALIDATED%' AND pg_get_constraintdef(oid) LIKE '%consumed_at IS NULL%' AND pg_get_constraintdef(oid) LIKE '%consumed_at IS NOT NULL%' AND pg_get_constraintdef(oid) LIKE '%invalidated_at IS NULL%' AND pg_get_constraintdef(oid) LIKE '%invalidated_at IS NOT NULL%' AND convalidated AND NOT condeferrable) THEN
    RAISE EXCEPTION 'Postflight failed: primary key or OTP lifecycle checks differ from the reviewed constraints.';
  END IF;
  IF (SELECT count(*) FROM pg_index WHERE indrelid=tbl)<>5
     OR EXISTS (SELECT 1 FROM pg_index WHERE indrelid=tbl AND (NOT indisvalid OR NOT indisready OR indexprs IS NOT NULL)) THEN
    RAISE EXCEPTION 'Postflight failed: unexpected, invalid, or missing OTP indexes.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_index WHERE indexrelid=to_regclass('public.customer_account_deletion_otp_challenges_pkey') AND indisprimary AND indisunique AND replace(pg_get_indexdef(indexrelid),chr(34),'') LIKE '%USING btree (id)%')
     OR NOT EXISTS (SELECT 1 FROM pg_index WHERE indexrelid=to_regclass('public.customer_account_deletion_otp_challenges_user_id_session_id_created_at_idx') AND NOT indisunique AND indpred IS NULL AND replace(pg_get_indexdef(indexrelid),chr(34),'') LIKE '%USING btree (user_id, session_id, created_at)%')
     OR NOT EXISTS (SELECT 1 FROM pg_index WHERE indexrelid=to_regclass('public.customer_account_deletion_otp_challenges_status_expires_at_idx') AND NOT indisunique AND indpred IS NULL AND replace(pg_get_indexdef(indexrelid),chr(34),'') LIKE '%USING btree (status, expires_at)%')
     OR NOT EXISTS (SELECT 1 FROM pg_index WHERE indexrelid=to_regclass('public.customer_account_deletion_otp_challenges_one_pending_per_user_key') AND indisunique AND NOT indisprimary AND replace(regexp_replace(pg_get_expr(indpred,indrelid), '["()[:space:]]', '', 'g'),'public.','')='status=''PENDING_DELIVERY''::CustomerAccountDeletionOtpStatus' AND replace(pg_get_indexdef(indexrelid),chr(34),'') LIKE '%USING btree (user_id) WHERE%')
     OR NOT EXISTS (SELECT 1 FROM pg_index WHERE indexrelid=to_regclass('public.customer_account_deletion_otp_challenges_one_active_per_user_key') AND indisunique AND NOT indisprimary AND replace(regexp_replace(pg_get_expr(indpred,indrelid), '["()[:space:]]', '', 'g'),'public.','')='status=''ACTIVE''::CustomerAccountDeletionOtpStatus' AND replace(pg_get_indexdef(indexrelid),chr(34),'') LIKE '%USING btree (user_id) WHERE%') THEN
    RAISE EXCEPTION 'Postflight failed: one or more OTP index definitions are incorrect.';
  END IF;
  IF (SELECT count(*) FROM pg_constraint WHERE conrelid=tbl AND contype='f' AND convalidated AND NOT condeferrable)<>2
     OR NOT EXISTS (SELECT 1 FROM pg_constraint c WHERE c.conrelid=tbl AND c.conname='customer_account_deletion_otp_challenges_user_id_fkey' AND c.contype='f' AND c.conkey=ARRAY[(SELECT attnum::smallint FROM pg_attribute WHERE attrelid=tbl AND attname='user_id')] AND c.confrelid='public."user"'::regclass AND c.confkey=ARRAY[(SELECT attnum::smallint FROM pg_attribute WHERE attrelid=c.confrelid AND attname='id')] AND c.confdeltype='c' AND c.confupdtype='c')
     OR NOT EXISTS (SELECT 1 FROM pg_constraint c WHERE c.conrelid=tbl AND c.conname='customer_account_deletion_otp_challenges_session_id_fkey' AND c.contype='f' AND c.conkey=ARRAY[(SELECT attnum::smallint FROM pg_attribute WHERE attrelid=tbl AND attname='session_id')] AND c.confrelid='public.session'::regclass AND c.confkey=ARRAY[(SELECT attnum::smallint FROM pg_attribute WHERE attrelid=c.confrelid AND attname='id')] AND c.confdeltype='c' AND c.confupdtype='c') THEN
    RAISE EXCEPTION 'Postflight failed: OTP user/session foreign keys or actions are incorrect.';
  END IF;
END $$;
