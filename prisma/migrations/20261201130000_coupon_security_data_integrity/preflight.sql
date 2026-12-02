-- Read-only production preflight. Confirm the current schema is public and the
-- 20261201120000_coupon_discount_management migration is already recorded before running.

-- 1. Verify required tables and columns exist; expect all rows to report present=true.
WITH required(object_name) AS (
  VALUES
    ('coupon_products'), ('coupon_categories'),
    ('coupon_redemptions'), ('coupon_customer_usage'),
    ('products'), ('product_categories'),
    ('user'), ('guest_checkout_sessions')
)
SELECT object_name, to_regclass(format('public.%I', object_name)) IS NOT NULL AS present
FROM required
ORDER BY object_name;

-- 1b. Verify the relevant physical column types before applying any FK changes.
SELECT table_row.relname AS table_name, attribute.attname AS column_name,
       format_type(attribute.atttypid, attribute.atttypmod) AS physical_type
FROM pg_attribute AS attribute
JOIN pg_class AS table_row ON table_row.oid = attribute.attrelid
JOIN pg_namespace AS table_ns ON table_ns.oid = table_row.relnamespace
WHERE table_ns.nspname = 'public'
  AND attribute.attnum > 0 AND NOT attribute.attisdropped
  AND (table_row.relname, attribute.attname) IN (
    ('coupon_products', 'product_id'), ('products', 'id'),
    ('coupon_categories', 'category_id'), ('product_categories', 'id'),
    ('coupon_redemptions', 'customer_id'), ('user', 'id'),
    ('coupon_redemptions', 'guest_session_id'), ('guest_checkout_sessions', 'id'),
    ('coupon_customer_usage', 'customer_id'), ('coupon_customer_usage', 'guest_session_id')
  )
ORDER BY table_row.relname, attribute.attname;

-- 2. Count rows that would prevent exactly-one identity constraints. Both counts must be 0.
SELECT 'coupon_redemptions' AS table_name,
       COUNT(*) FILTER (WHERE (customer_id IS NOT NULL) = (guest_session_id IS NOT NULL)) AS invalid_identity_rows
FROM public.coupon_redemptions
UNION ALL
SELECT 'coupon_customer_usage',
       COUNT(*) FILTER (WHERE (customer_id IS NOT NULL) = (guest_session_id IS NOT NULL))
FROM public.coupon_customer_usage;

-- 2b. Count orphan references that would prevent FK validation. All counts must be 0.
SELECT 'coupon_products.product_id -> products.id' AS relation_name, COUNT(*) AS orphan_rows
FROM public.coupon_products AS target
LEFT JOIN public.products AS parent ON parent.id = target.product_id
WHERE parent.id IS NULL
UNION ALL
SELECT 'coupon_categories.category_id -> product_categories.id', COUNT(*)
FROM public.coupon_categories AS target
LEFT JOIN public.product_categories AS parent ON parent.id = target.category_id
WHERE parent.id IS NULL
UNION ALL
SELECT 'coupon_redemptions.customer_id -> user.id', COUNT(*)
FROM public.coupon_redemptions AS target
LEFT JOIN public."user" AS parent ON parent.id = target.customer_id
WHERE target.customer_id IS NOT NULL AND parent.id IS NULL
UNION ALL
SELECT 'coupon_redemptions.guest_session_id -> guest_checkout_sessions.id', COUNT(*)
FROM public.coupon_redemptions AS target
LEFT JOIN public.guest_checkout_sessions AS parent ON parent.id = target.guest_session_id
WHERE target.guest_session_id IS NOT NULL AND parent.id IS NULL;

-- 3. Inspect current FK delete actions for target and historical identity relations.
-- Desired action is RESTRICT for all four rows; this query returns definitions, not row data.
SELECT child.relname AS child_table, constraint_row.conname,
       parent.relname AS parent_table,
       CASE constraint_row.confdeltype
         WHEN 'r' THEN 'RESTRICT'
         WHEN 'a' THEN 'NO ACTION'
         WHEN 'c' THEN 'CASCADE'
         WHEN 'n' THEN 'SET NULL'
         WHEN 'd' THEN 'SET DEFAULT'
       END AS delete_action,
       pg_get_constraintdef(constraint_row.oid) AS definition
FROM pg_constraint AS constraint_row
JOIN pg_class AS child ON child.oid = constraint_row.conrelid
JOIN pg_namespace AS child_ns ON child_ns.oid = child.relnamespace
JOIN pg_class AS parent ON parent.oid = constraint_row.confrelid
WHERE constraint_row.contype = 'f'
  AND child_ns.nspname = 'public'
  AND (child.relname, parent.relname) IN (
    ('coupon_products', 'products'),
    ('coupon_categories', 'product_categories'),
    ('coupon_redemptions', 'user'),
    ('coupon_redemptions', 'guest_checkout_sessions')
  )
ORDER BY child.relname, constraint_row.conname;

-- 4. Inspect existing named identity checks; both definitions should express exactly one non-null ID.
SELECT table_row.relname AS table_name, constraint_row.conname,
       constraint_row.convalidated,
       pg_get_constraintdef(constraint_row.oid) AS definition
FROM pg_constraint AS constraint_row
JOIN pg_class AS table_row ON table_row.oid = constraint_row.conrelid
JOIN pg_namespace AS table_ns ON table_ns.oid = table_row.relnamespace
WHERE constraint_row.contype = 'c'
  AND table_ns.nspname = 'public'
  AND (table_row.relname, constraint_row.conname) IN (
    ('coupon_redemptions', 'coupon_redemptions_identity_check'),
    ('coupon_customer_usage', 'coupon_customer_usage_identity_check')
  )
ORDER BY table_row.relname;

-- 5. Confirm the earlier migration's recorded row and checksum without altering it.
SELECT migration_name, checksum, finished_at IS NOT NULL AS finished,
       rolled_back_at IS NOT NULL AS rolled_back
FROM public._prisma_migrations
WHERE migration_name = '20261201120000_coupon_discount_management';
