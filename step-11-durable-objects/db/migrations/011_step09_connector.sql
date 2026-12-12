-- Step 9 adds widgets, not tables: the data model is unchanged. Migrations
-- 001-010 stay byte-for-byte as in step 8, so a Neon branch copied from
-- step-08 keeps their recorded checksums. The only database change is this
-- step's own connector role: no resource is shared with step 8, so step 8
-- keeps working while it is graded and its Hyperdrive config cannot reach
-- this branch's tables.

-- Created in SQL, never via Neon's elevated dashboard role creation.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='stockroom_step09_connector') THEN
    CREATE ROLE stockroom_step09_connector LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='stockroom_step09_connector'
    AND (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb))
    OR EXISTS (SELECT 1 FROM pg_auth_members WHERE member='stockroom_step09_connector'::regrole) THEN
    RAISE EXCEPTION 'Unsafe existing connector role';
  END IF;
END $$;

-- Step 8's connector keeps nothing in this database. (It still exists,
-- because roles belong to the whole Neon branch, but it can no longer reach
-- any table.)
REVOKE ALL ON ALL TABLES IN SCHEMA public, staging FROM stockroom_step08_connector;
REVOKE ALL ON SCHEMA public, staging FROM stockroom_step08_connector;
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public, staging FROM stockroom_step08_connector;

-- The same least privilege as step 8 (migrations 009 and 010), for the step 9
-- role. Every grant is still filtered by the forced RLS policies. Widgets get
-- no extra privilege: a widget tool call is an ordinary tool call, checked
-- against the caller's verified company like any other.
GRANT USAGE ON SCHEMA public, staging TO stockroom_step09_connector;
GRANT SELECT ON customers, categories, products, orders, order_items, order_counters
  TO stockroom_step09_connector;
GRANT INSERT ON orders, order_items TO stockroom_step09_connector;
GRANT INSERT, UPDATE (last_id) ON order_counters TO stockroom_step09_connector;
GRANT SELECT ON staging.flat_sales TO stockroom_step09_connector;
GRANT SELECT, INSERT, UPDATE (currency, fiscal_year_start, sales_threshold, updated_at)
  ON company_settings TO stockroom_step09_connector;
GRANT SELECT ON policy_documents, policy_passages TO stockroom_step09_connector;
GRANT INSERT, UPDATE (title, embedding_model, updated_at) ON policy_documents
  TO stockroom_step09_connector;
GRANT INSERT, DELETE ON policy_passages TO stockroom_step09_connector;
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public, staging FROM stockroom_step09_connector;
REVOKE TRUNCATE ON policy_documents, policy_passages FROM stockroom_step09_connector;

-- Migration 005 revoked EXECUTE on functions in public by default, and the
-- revoke above would also remove pgvector's functions, which the <=> operator
-- needs (see migration 010). Grant back exactly the extension's functions,
-- nothing else.
DO $$ DECLARE f record; BEGIN
  FOR f IN
    SELECT p.oid::regprocedure AS signature
      FROM pg_depend d JOIN pg_proc p ON p.oid = d.objid
     WHERE d.classid = 'pg_proc'::regclass AND d.deptype = 'e'
       AND d.refobjid = (SELECT oid FROM pg_extension WHERE extname = 'vector')
  LOOP
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO stockroom_step09_connector', f.signature);
  END LOOP;
END $$;
