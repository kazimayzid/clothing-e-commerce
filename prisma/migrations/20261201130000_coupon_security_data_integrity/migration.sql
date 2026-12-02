-- Coupon integrity follow-up. The production migration 20261201120000_coupon_discount_management
-- is already recorded there; this migration intentionally preserves that history.
-- Run preflight.sql first. This script refuses to continue if identity data is incompatible.
-- All changes are constraints/FK actions only; no application rows are rewritten or deleted.

BEGIN;

DO $$
DECLARE
  invalid_redemptions bigint;
  invalid_usage bigint;
BEGIN
  IF to_regclass('public.coupon_redemptions') IS NULL OR to_regclass('public.coupon_customer_usage') IS NULL THEN
    RAISE EXCEPTION 'Coupon tables are missing from schema public; stop and inspect the production schema.';
  END IF;

  EXECUTE 'SELECT COUNT(*) FROM public.coupon_redemptions WHERE (customer_id IS NOT NULL) = (guest_session_id IS NOT NULL)'
    INTO invalid_redemptions;
  EXECUTE 'SELECT COUNT(*) FROM public.coupon_customer_usage WHERE (customer_id IS NOT NULL) = (guest_session_id IS NOT NULL)'
    INTO invalid_usage;
  IF invalid_redemptions <> 0 OR invalid_usage <> 0 THEN
    RAISE EXCEPTION 'Coupon identity preflight failed: % invalid redemptions and % invalid usage rows. Review data before retrying.', invalid_redemptions, invalid_usage;
  END IF;
END $$;

-- Normalize target and historical identity foreign keys to RESTRICT. Existing FK names
-- are discovered from their column/reference mapping, so this also handles name drift.
DO $$
DECLARE
  spec record;
  child_table regclass;
  parent_table regclass;
  child_column smallint;
  parent_column smallint;
  child_identifier text;
  parent_identifier text;
  fk record;
  has_restrict boolean;
BEGIN
  FOR spec IN
    SELECT * FROM (VALUES
      ('coupon_products', 'product_id', 'products', 'id', 'coupon_products_product_id_fkey'),
      ('coupon_categories', 'category_id', 'product_categories', 'id', 'coupon_categories_category_id_fkey'),
      ('coupon_redemptions', 'customer_id', 'user', 'id', 'coupon_redemptions_customer_id_fkey'),
      ('coupon_redemptions', 'guest_session_id', 'guest_checkout_sessions', 'id', 'coupon_redemptions_guest_session_id_fkey')
    ) AS required_fk(child_name, child_column_name, parent_name, parent_column_name, expected_name)
  LOOP
    child_table := to_regclass(format('public.%I', spec.child_name));
    parent_table := to_regclass(format('public.%I', spec.parent_name));
    IF child_table IS NULL OR parent_table IS NULL THEN
      RAISE EXCEPTION 'Required table public.% or public.% is missing; stop and inspect production schema.', spec.child_name, spec.parent_name;
    END IF;

    SELECT attnum INTO child_column FROM pg_attribute
      WHERE attrelid = child_table AND attname = spec.child_column_name AND NOT attisdropped;
    SELECT attnum INTO parent_column FROM pg_attribute
      WHERE attrelid = parent_table AND attname = spec.parent_column_name AND NOT attisdropped;
    IF child_column IS NULL OR parent_column IS NULL THEN
      RAISE EXCEPTION 'Required FK column is missing: public.%.% -> public.%.%', spec.child_name, spec.child_column_name, spec.parent_name, spec.parent_column_name;
    END IF;
    child_identifier := format('%I.%I', 'public', spec.child_name);
    parent_identifier := format('%I.%I', 'public', spec.parent_name);

    IF EXISTS (
      SELECT 1 FROM pg_constraint
      WHERE contype = 'f' AND conrelid = child_table
        AND child_column = ANY(conkey)
        AND NOT (confrelid = parent_table
          AND conkey = ARRAY[child_column]::smallint[]
          AND confkey = ARRAY[parent_column]::smallint[])
    ) THEN
      RAISE EXCEPTION 'Unexpected foreign key involving public.%.%; inspect production before retrying.', spec.child_name, spec.child_column_name;
    END IF;

    has_restrict := false;
    FOR fk IN
      SELECT conname, confdeltype
      FROM pg_constraint
      WHERE contype = 'f'
        AND conrelid = child_table
        AND confrelid = parent_table
        AND conkey = ARRAY[child_column]::smallint[]
        AND confkey = ARRAY[parent_column]::smallint[]
    LOOP
      IF fk.confdeltype = 'r' THEN
        has_restrict := true;
      ELSE
        EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', child_identifier, fk.conname);
      END IF;
    END LOOP;

    IF NOT has_restrict THEN
      IF EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = child_table AND conname = spec.expected_name) THEN
        RAISE EXCEPTION 'Constraint name % exists with a different definition; inspect production before retrying.', spec.expected_name;
      END IF;
      EXECUTE format('ALTER TABLE %s ADD CONSTRAINT %I FOREIGN KEY (%I) REFERENCES %s (%I) ON DELETE RESTRICT ON UPDATE CASCADE',
        child_identifier, spec.expected_name, spec.child_column_name, parent_identifier, spec.parent_column_name);
    END IF;
  END LOOP;
END $$;

-- Add/replace only the named identity CHECKs when they are absent, invalid, or not the
-- exact-one expression. Existing incompatible rows cause the earlier preflight to abort.
DO $$
DECLARE
  spec record;
  target_table regclass;
  target_identifier text;
  existing_constraint record;
  normalized_definition text;
  is_correct boolean;
BEGIN
  FOR spec IN
    SELECT * FROM (VALUES
      ('coupon_redemptions', 'coupon_redemptions_identity_check', 'customer_id', 'guest_session_id'),
      ('coupon_customer_usage', 'coupon_customer_usage_identity_check', 'customer_id', 'guest_session_id')
    ) AS required_check(table_name, constraint_name, first_column, second_column)
  LOOP
    target_table := to_regclass(format('public.%I', spec.table_name));
    IF target_table IS NULL THEN
      RAISE EXCEPTION 'Required table public.% is missing.', spec.table_name;
    END IF;
    target_identifier := format('%I.%I', 'public', spec.table_name);
    SELECT convalidated, contype, pg_get_constraintdef(oid) AS definition
      INTO existing_constraint
      FROM pg_constraint
      WHERE conrelid = target_table AND conname = spec.constraint_name;

    is_correct := false;
    IF FOUND THEN
      IF existing_constraint.contype <> 'c' THEN
        RAISE EXCEPTION 'Constraint name % exists but is not a CHECK constraint.', spec.constraint_name;
      END IF;
      normalized_definition := regexp_replace(lower(existing_constraint.definition), '[[:space:]()]|"', '', 'g');
      is_correct := existing_constraint.convalidated
        AND normalized_definition = format('check%sisnotnull<>%sisnotnull', spec.first_column, spec.second_column);
      IF NOT is_correct THEN
        EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', target_identifier, spec.constraint_name);
      END IF;
    END IF;

    IF NOT is_correct THEN
      EXECUTE format('ALTER TABLE %s ADD CONSTRAINT %I CHECK ((%I IS NOT NULL) <> (%I IS NOT NULL))',
        target_identifier, spec.constraint_name, spec.first_column, spec.second_column);
    END IF;
  END LOOP;
END $$;

COMMIT;
