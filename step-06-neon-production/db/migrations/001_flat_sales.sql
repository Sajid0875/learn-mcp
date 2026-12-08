CREATE SCHEMA staging;
-- Deliberately unnormalized import: pipe-separated product groups in a cell.
CREATE TABLE staging.flat_sales (
  org_id text NOT NULL, order_id integer NOT NULL, ordered_on date NOT NULL,
  customer_id integer NOT NULL, customer_name text NOT NULL,
  customer_email text NOT NULL, customer_city text NOT NULL,
  product_ids text NOT NULL, product_names text NOT NULL, category_names text NOT NULL,
  catalog_prices text NOT NULL, quantities text NOT NULL, sale_prices text NOT NULL,
  PRIMARY KEY (org_id, order_id)
);
-- A deterministic year's history for two companies. Prices are USD.
INSERT INTO staging.flat_sales
SELECT org, month * 10 + customer, make_date(2025, month, customer * 5),
  customer, (ARRAY['Harbor Foods','Cedar Retail','Maple Wholesale'])[customer],
  (ARRAY['buying@harbor.example','orders@cedar.example','sales@maple.example'])[customer],
  CASE WHEN customer = 1 THEN CASE WHEN month <= 6 THEN 'Karachi' ELSE 'Lahore' END
       WHEN customer = 2 THEN 'Islamabad' ELSE 'Multan' END,
  '1|2|3', 'Rice case|Tea carton|Packing tape', 'Food|Food|Supplies',
  '40.00|30.00|12.00',
  (month + customer)::text || '|2|3', '38.00|28.00|10.00'
FROM unnest(ARRAY['demo-stockroom', 'demo-other']) AS org
CROSS JOIN generate_series(1,12) AS month
CROSS JOIN generate_series(1,3) AS customer;
