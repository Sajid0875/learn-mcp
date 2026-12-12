-- Created in SQL, never via Neon's elevated dashboard role creation.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='stockroom_step06_connector') THEN
    CREATE ROLE stockroom_step06_connector LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='stockroom_step06_connector'
    AND (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb))
    OR EXISTS (SELECT 1 FROM pg_auth_members WHERE member='stockroom_step06_connector'::regrole) THEN
    RAISE EXCEPTION 'Unsafe existing connector role';
  END IF;
END $$;

ALTER TABLE orders ADD COLUMN request_id uuid;
ALTER TABLE orders ADD COLUMN request_hash text;
ALTER TABLE orders ADD CONSTRAINT orders_request_key UNIQUE (org_id,request_id);
CREATE TABLE order_counters (
  org_id text PRIMARY KEY, last_id integer NOT NULL CHECK (last_id>0)
);

REVOKE CREATE ON SCHEMA public FROM PUBLIC;
REVOKE ALL ON SCHEMA public,staging FROM stockroom_step06_connector;
GRANT USAGE ON SCHEMA public,staging TO stockroom_step06_connector;
GRANT SELECT ON staging.flat_sales,staging.sales_1nf,staging.orders_2nf,staging.products_2nf,staging.items_2nf TO stockroom_step06_connector;
GRANT SELECT,INSERT,UPDATE,DELETE ON customers,categories,products,orders,order_items,order_counters TO stockroom_step06_connector;

-- TRUNCATE ignores RLS. The connector gets no such grant; the trigger also
-- blocks accidental truncation by the table owner, whose rights are implicit.
CREATE FUNCTION public.reject_business_truncate() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
BEGIN RAISE EXCEPTION 'Business tables cannot be truncated' USING ERRCODE='42501'; END $$;
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public,staging FROM PUBLIC,stockroom_step06_connector;
ALTER DEFAULT PRIVILEGES IN SCHEMA public,staging REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

DO $$ DECLARE t record; BEGIN
  FOR t IN SELECT c.table_schema,c.table_name FROM information_schema.columns c
    WHERE c.column_name='org_id' AND c.table_schema IN ('public','staging')
  LOOP
    EXECUTE format('ALTER TABLE %I.%I ENABLE ROW LEVEL SECURITY',t.table_schema,t.table_name);
    EXECUTE format('ALTER TABLE %I.%I FORCE ROW LEVEL SECURITY',t.table_schema,t.table_name);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I.%I FOR ALL TO PUBLIC USING (org_id = current_setting(''app.tenant_id'',true)) WITH CHECK (org_id = current_setting(''app.tenant_id'',true))',t.table_schema,t.table_name);
    EXECUTE format('REVOKE TRUNCATE ON %I.%I FROM PUBLIC,stockroom_step06_connector,%I',t.table_schema,t.table_name,current_user);
    EXECUTE format('CREATE TRIGGER reject_truncate BEFORE TRUNCATE ON %I.%I FOR EACH STATEMENT EXECUTE FUNCTION public.reject_business_truncate()',t.table_schema,t.table_name);
  END LOOP;
END $$;
