-- Step 8 gets its own connector role: no resource is shared with step 7.
-- Migrations 001-008 stay byte-for-byte as in step 7, so a Neon branch copied
-- from step-07 keeps their recorded checksums; this migration moves the
-- Worker's access to the new role instead of editing those files.
-- Created in SQL, never via Neon's elevated dashboard role creation.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='stockroom_step08_connector') THEN
    CREATE ROLE stockroom_step08_connector LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='stockroom_step08_connector'
    AND (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb))
    OR EXISTS (SELECT 1 FROM pg_auth_members WHERE member='stockroom_step08_connector'::regrole) THEN
    RAISE EXCEPTION 'Unsafe existing connector role';
  END IF;
END $$;

-- Step 7's connector keeps nothing in this database. (The role still exists,
-- because roles belong to the whole Neon branch, but it reaches no table.)
REVOKE ALL ON ALL TABLES IN SCHEMA public, staging FROM stockroom_step07_connector;
REVOKE ALL ON SCHEMA public, staging FROM stockroom_step07_connector;

-- The same least privilege as step 7 (migrations 007 and 008), for the step 8
-- role. Every grant is still filtered by the forced RLS policies.
GRANT USAGE ON SCHEMA public, staging TO stockroom_step08_connector;
GRANT SELECT ON customers, categories, products, orders, order_items, order_counters
  TO stockroom_step08_connector;
GRANT INSERT ON orders, order_items TO stockroom_step08_connector;
GRANT INSERT, UPDATE (last_id) ON order_counters TO stockroom_step08_connector;
GRANT SELECT ON staging.flat_sales TO stockroom_step08_connector;
GRANT SELECT, INSERT, UPDATE (currency, fiscal_year_start, sales_threshold, updated_at)
  ON company_settings TO stockroom_step08_connector;
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public, staging FROM stockroom_step08_connector;
