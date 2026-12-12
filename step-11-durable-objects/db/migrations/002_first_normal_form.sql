CREATE TABLE staging.sales_1nf (
  org_id text NOT NULL, order_id integer NOT NULL, line_no integer NOT NULL,
  ordered_on date NOT NULL, customer_id integer NOT NULL, customer_name text NOT NULL,
  customer_email text NOT NULL, customer_city text NOT NULL,
  product_id integer NOT NULL, product_name text NOT NULL, category_name text NOT NULL,
  catalog_price numeric(12,2) NOT NULL CHECK (catalog_price >= 0),
  quantity integer NOT NULL CHECK (quantity > 0),
  unit_price numeric(12,2) NOT NULL CHECK (unit_price >= 0),
  PRIMARY KEY (org_id, order_id, line_no)
);
INSERT INTO staging.sales_1nf
SELECT f.org_id, f.order_id, p.n::integer, f.ordered_on,
  f.customer_id, f.customer_name, f.customer_email, f.customer_city,
  p.id::integer, (string_to_array(f.product_names,'|'))[p.n],
  (string_to_array(f.category_names,'|'))[p.n],
  (string_to_array(f.catalog_prices,'|'))[p.n]::numeric,
  (string_to_array(f.quantities,'|'))[p.n]::integer,
  (string_to_array(f.sale_prices,'|'))[p.n]::numeric
FROM staging.flat_sales f
CROSS JOIN LATERAL unnest(string_to_array(f.product_ids,'|')) WITH ORDINALITY AS p(id,n);
