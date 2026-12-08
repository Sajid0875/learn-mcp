CREATE TABLE company_settings (
  org_id text PRIMARY KEY,
  currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  fiscal_year_start smallint NOT NULL CHECK (fiscal_year_start BETWEEN 1 AND 12),
  sales_threshold numeric(14,2) NOT NULL CHECK (sales_threshold >= 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE company_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE company_settings FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON company_settings FOR ALL TO PUBLIC
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));
REVOKE TRUNCATE ON company_settings FROM PUBLIC, stockroom_step07_connector;
GRANT SELECT, INSERT, UPDATE (currency, fiscal_year_start, sales_threshold, updated_at)
  ON company_settings TO stockroom_step07_connector;
