-- Least privilege for the Worker's connector role (review finding, step 6).
-- The tools only read the catalog and reports, insert orders and their lines,
-- and bump the per-company order counter. Nothing in the server updates or
-- deletes a business row, so the connector loses UPDATE and DELETE.
-- RLS still applies to every grant below; this narrows what a bug or a
-- prompt-injected tool call could do even inside the caller's own company.

REVOKE ALL ON customers, categories, products, orders, order_items, order_counters
  FROM stockroom_step06_connector;
REVOKE ALL ON ALL TABLES IN SCHEMA staging FROM stockroom_step06_connector;

GRANT SELECT ON customers, categories, products, orders, order_items, order_counters
  TO stockroom_step06_connector;
GRANT INSERT ON orders, order_items TO stockroom_step06_connector;
-- create_order allocates IDs with INSERT ... ON CONFLICT DO UPDATE SET last_id,
-- which needs INSERT on the table and UPDATE on that one column only.
GRANT INSERT, UPDATE (last_id) ON order_counters TO stockroom_step06_connector;

-- compare_designs reads only the original spreadsheet table. The 1NF/2NF
-- teaching tables stay readable by the owner, not by the Worker.
GRANT SELECT ON staging.flat_sales TO stockroom_step06_connector;
