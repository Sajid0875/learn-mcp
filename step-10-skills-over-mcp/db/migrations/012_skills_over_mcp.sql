-- Step 10: Skills over MCP. Migrations 001-011 stay byte-for-byte as in
-- step 9, so a Neon branch copied from step-09 keeps their recorded
-- checksums. This migration adds the per-company playbook settings the
-- company-playbook skill is built from, and this step's own connector
-- role: no resource is shared with step 9, so step 9 keeps working while
-- it is graded and its Hyperdrive config cannot reach this branch's tables.

-- One row per company: the sales targets, product terms and sign-off steps
-- a company admin writes with update_company_playbook. Plain text, length
-- limited here as well as in the tool schema, and rendered into the skill
-- as quoted data, never as instructions (src/skills/company-playbook.ts).
CREATE TABLE company_playbooks (
  org_id text PRIMARY KEY,
  sales_targets text NOT NULL CHECK (char_length(sales_targets) BETWEEN 1 AND 1000),
  product_terms text NOT NULL CHECK (char_length(product_terms) BETWEEN 1 AND 1000),
  sign_off_steps text NOT NULL CHECK (char_length(sign_off_steps) BETWEEN 1 AND 1000),
  updated_by text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE company_playbooks ENABLE ROW LEVEL SECURITY;
ALTER TABLE company_playbooks FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON company_playbooks FOR ALL TO PUBLIC
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));
REVOKE TRUNCATE ON company_playbooks FROM PUBLIC;

-- Created in SQL, never via Neon's elevated dashboard role creation.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='stockroom_step10_connector') THEN
    CREATE ROLE stockroom_step10_connector LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='stockroom_step10_connector'
    AND (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb))
    OR EXISTS (SELECT 1 FROM pg_auth_members WHERE member='stockroom_step10_connector'::regrole) THEN
    RAISE EXCEPTION 'Unsafe existing connector role';
  END IF;
END $$;

-- Step 9's connector keeps nothing in this database. (It still exists,
-- because roles belong to the whole Neon branch, but it can no longer reach
-- any table.)
REVOKE ALL ON ALL TABLES IN SCHEMA public, staging FROM stockroom_step09_connector;
REVOKE ALL ON SCHEMA public, staging FROM stockroom_step09_connector;
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public, staging FROM stockroom_step09_connector;

-- The same least privilege as step 9 (migration 011, including its narrow
-- policy-document grants), for the step 10 role, plus the playbook row.
-- Every grant is still filtered by the forced RLS policies: the connector
-- can only ever see the signed-in company's playbook, so skills/list
-- cannot leak another company's settings even if a query forgot its
-- WHERE clause.
GRANT USAGE ON SCHEMA public, staging TO stockroom_step10_connector;
GRANT SELECT ON customers, categories, products, orders, order_items, order_counters
  TO stockroom_step10_connector;
GRANT INSERT ON orders, order_items TO stockroom_step10_connector;
GRANT INSERT, UPDATE (last_id) ON order_counters TO stockroom_step10_connector;
GRANT SELECT ON staging.flat_sales TO stockroom_step10_connector;
GRANT SELECT, INSERT, UPDATE (currency, fiscal_year_start, sales_threshold, updated_at)
  ON company_settings TO stockroom_step10_connector;
GRANT SELECT ON policy_documents, policy_passages TO stockroom_step10_connector;
GRANT INSERT, UPDATE (title, embedding_model, updated_at) ON policy_documents
  TO stockroom_step10_connector;
GRANT INSERT, DELETE ON policy_passages TO stockroom_step10_connector;
GRANT SELECT, INSERT, UPDATE (sales_targets, product_terms, sign_off_steps, updated_by, updated_at)
  ON company_playbooks TO stockroom_step10_connector;
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public, staging FROM stockroom_step10_connector;
REVOKE TRUNCATE ON policy_documents, policy_passages, company_playbooks FROM stockroom_step10_connector;

-- As in migration 011: grant back exactly pgvector's extension functions,
-- which the <=> operator needs, and nothing else.
DO $$ DECLARE f record; BEGIN
  FOR f IN
    SELECT p.oid::regprocedure AS signature
      FROM pg_depend d JOIN pg_proc p ON p.oid = d.objid
     WHERE d.classid = 'pg_proc'::regclass AND d.deptype = 'e'
       AND d.refobjid = (SELECT oid FROM pg_extension WHERE extname = 'vector')
  LOOP
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO stockroom_step10_connector', f.signature);
  END LOOP;
END $$;
