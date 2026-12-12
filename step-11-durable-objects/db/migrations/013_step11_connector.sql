-- Step 11: Durable Objects. Migrations 001-012 stay byte-for-byte as in
-- step 10, so a Neon branch copied from step-10 keeps their recorded
-- checksums. Draft orders and rate-limit counters live in the per-user
-- UserState Durable Object, not in Neon, so this migration changes no
-- business table: it only gives this step its own connector role, so no
-- resource is shared with step 10 and step 10 keeps working while it is
-- graded. submit_draft writes through the existing create_order logic, so
-- the grants below are exactly step 10's (migration 012, including its
-- narrow policy-document grants), for the step 11 role.

-- Created in SQL, never via Neon's elevated dashboard role creation.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='stockroom_step11_connector') THEN
    CREATE ROLE stockroom_step11_connector LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='stockroom_step11_connector'
    AND (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb))
    OR EXISTS (SELECT 1 FROM pg_auth_members WHERE member='stockroom_step11_connector'::regrole) THEN
    RAISE EXCEPTION 'Unsafe existing connector role';
  END IF;
END $$;

-- Step 10's connector keeps nothing in this database. (It still exists,
-- because roles belong to the whole Neon branch, but it can no longer reach
-- any table.)
REVOKE ALL ON ALL TABLES IN SCHEMA public, staging FROM stockroom_step10_connector;
REVOKE ALL ON SCHEMA public, staging FROM stockroom_step10_connector;
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public, staging FROM stockroom_step10_connector;

-- The same least privilege as step 10, for the step 11 role. Every grant is
-- still filtered by the forced RLS policies: the connector can only ever
-- see the signed-in company's rows, so a draft submitted for one company
-- can never write another company's order.
GRANT USAGE ON SCHEMA public, staging TO stockroom_step11_connector;
GRANT SELECT ON customers, categories, products, orders, order_items, order_counters
  TO stockroom_step11_connector;
GRANT INSERT ON orders, order_items TO stockroom_step11_connector;
GRANT INSERT, UPDATE (last_id) ON order_counters TO stockroom_step11_connector;
GRANT SELECT ON staging.flat_sales TO stockroom_step11_connector;
GRANT SELECT, INSERT, UPDATE (currency, fiscal_year_start, sales_threshold, updated_at)
  ON company_settings TO stockroom_step11_connector;
GRANT SELECT ON policy_documents, policy_passages TO stockroom_step11_connector;
GRANT INSERT, UPDATE (title, embedding_model, updated_at) ON policy_documents
  TO stockroom_step11_connector;
GRANT INSERT, DELETE ON policy_passages TO stockroom_step11_connector;
GRANT SELECT, INSERT, UPDATE (sales_targets, product_terms, sign_off_steps, updated_by, updated_at)
  ON company_playbooks TO stockroom_step11_connector;
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public, staging FROM stockroom_step11_connector;
REVOKE TRUNCATE ON policy_documents, policy_passages, company_playbooks FROM stockroom_step11_connector;

-- As in migrations 011-012: grant back exactly pgvector's extension
-- functions, which the <=> operator needs, and nothing else.
DO $$ DECLARE f record; BEGIN
  FOR f IN
    SELECT p.oid::regprocedure AS signature
      FROM pg_depend d JOIN pg_proc p ON p.oid = d.objid
     WHERE d.classid = 'pg_proc'::regclass AND d.deptype = 'e'
       AND d.refobjid = (SELECT oid FROM pg_extension WHERE extname = 'vector')
  LOOP
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO stockroom_step11_connector', f.signature);
  END LOOP;
END $$;
