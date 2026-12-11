-- Order facts depend on the order; product facts depend on the product.
CREATE TABLE staging.orders_2nf (
  org_id text NOT NULL, order_id integer NOT NULL, ordered_on date NOT NULL,
  customer_id integer NOT NULL, customer_name text NOT NULL,
  customer_email text NOT NULL, customer_city text NOT NULL,
  PRIMARY KEY (org_id, order_id)
);
INSERT INTO staging.orders_2nf
SELECT DISTINCT org_id, order_id, ordered_on, customer_id, customer_name, customer_email, customer_city
FROM staging.sales_1nf;
CREATE TABLE staging.products_2nf (
  org_id text NOT NULL, product_id integer NOT NULL, name text NOT NULL,
  category_name text NOT NULL, catalog_price numeric(12,2) NOT NULL CHECK (catalog_price >= 0),
  PRIMARY KEY (org_id, product_id)
);
INSERT INTO staging.products_2nf
SELECT DISTINCT org_id, product_id, product_name, category_name, catalog_price FROM staging.sales_1nf;
CREATE TABLE staging.items_2nf (
  org_id text NOT NULL, order_id integer NOT NULL, line_no integer NOT NULL,
  product_id integer NOT NULL, quantity integer NOT NULL CHECK (quantity > 0),
  unit_price numeric(12,2) NOT NULL CHECK (unit_price >= 0),
  PRIMARY KEY (org_id, order_id, line_no),
  FOREIGN KEY (org_id, order_id) REFERENCES staging.orders_2nf,
  FOREIGN KEY (org_id, product_id) REFERENCES staging.products_2nf
);
INSERT INTO staging.items_2nf SELECT org_id, order_id, line_no, product_id, quantity, unit_price FROM staging.sales_1nf;
