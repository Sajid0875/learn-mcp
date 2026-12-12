-- Step 7 gets its own connector role: no resource is shared with step 6.
-- Migrations 005 and 006 stay byte-for-byte as in step 6, so a Neon branch
-- copied from step-06 keeps their recorded checksums; this migration moves the
-- Worker's access to the new role instead of editing those files.
-- Created in SQL, never via Neon's elevated dashboard role creation.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='stockroom_step07_connector') THEN
    CREATE ROLE stockroom_step07_connector LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='stockroom_step07_connector'
    AND (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb))
    OR EXISTS (SELECT 1 FROM pg_auth_members WHERE member='stockroom_step07_connector'::regrole) THEN
    RAISE EXCEPTION 'Unsafe existing connector role';
  END IF;
END $$;

-- Step 6's connector keeps nothing in this database. (It still exists, because
-- roles belong to the whole Neon branch, but it can no longer reach any table.)
REVOKE ALL ON ALL TABLES IN SCHEMA public, staging FROM stockroom_step06_connector;
REVOKE ALL ON SCHEMA public, staging FROM stockroom_step06_connector;

-- The same least privilege as step 6's migration 006, for the step 7 role.
-- Every grant is still filtered by the forced RLS policies from 005.
GRANT USAGE ON SCHEMA public, staging TO stockroom_step07_connector;
GRANT SELECT ON customers, categories, products, orders, order_items, order_counters
  TO stockroom_step07_connector;
GRANT INSERT ON orders, order_items TO stockroom_step07_connector;
GRANT INSERT, UPDATE (last_id) ON order_counters TO stockroom_step07_connector;
GRANT SELECT ON staging.flat_sales TO stockroom_step07_connector;
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public, staging FROM stockroom_step07_connector;
