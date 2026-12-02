-- Read-only verification after manually applying this follow-up migration.

-- 1. Both counts must be 0.
SELECT 'coupon_redemptions' AS table_name,
       COUNT(*) FILTER (WHERE (customer_id IS NOT NULL) = (guest_session_id IS NOT NULL)) AS invalid_identity_rows
FROM public.coupon_redemptions
UNION ALL
SELECT 'coupon_customer_usage',
       COUNT(*) FILTER (WHERE (customer_id IS NOT NULL) = (guest_session_id IS NOT NULL))
FROM public.coupon_customer_usage;

-- 2. All four FK delete actions must be RESTRICT.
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

-- 3. Both named checks must be validated and exact-one.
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

-- 4. Ensure the original migration's history row remains present and untouched.
SELECT migration_name, checksum, finished_at IS NOT NULL AS finished,
       rolled_back_at IS NOT NULL AS rolled_back
FROM public._prisma_migrations
WHERE migration_name IN (
  '20261201120000_coupon_discount_management',
  '20261201130000_coupon_security_data_integrity'
)
ORDER BY migration_name;
