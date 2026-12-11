CREATE TABLE customers (
  org_id text NOT NULL, customer_id integer NOT NULL,
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  email text NOT NULL, city text NOT NULL,
  PRIMARY KEY (org_id, customer_id), UNIQUE (org_id, email)
);
-- Demo resolution rule: use the latest observed customer details.
-- A real import must confirm conflicting facts with its owner first.
INSERT INTO customers
SELECT DISTINCT ON (org_id, customer_id) org_id, customer_id, customer_name, customer_email, customer_city
FROM staging.orders_2nf ORDER BY org_id, customer_id, ordered_on DESC, order_id DESC;
CREATE TABLE categories (
  org_id text NOT NULL, category_id integer NOT NULL, name text NOT NULL,
  PRIMARY KEY (org_id, category_id), UNIQUE (org_id, name)
);
INSERT INTO categories
SELECT org_id, row_number() OVER (PARTITION BY org_id ORDER BY category_name)::integer, category_name
FROM (SELECT DISTINCT org_id, category_name FROM staging.products_2nf) names;
CREATE TABLE products (
  org_id text NOT NULL, product_id integer NOT NULL, name text NOT NULL,
  category_id integer NOT NULL, catalog_price numeric(12,2) NOT NULL CHECK (catalog_price >= 0),
  PRIMARY KEY (org_id, product_id), UNIQUE (org_id, name),
  FOREIGN KEY (org_id, category_id) REFERENCES categories
);
INSERT INTO products
SELECT p.org_id, p.product_id, p.name, c.category_id, p.catalog_price
FROM staging.products_2nf p JOIN categories c ON c.org_id = p.org_id AND c.name = p.category_name;
CREATE TABLE orders (
  org_id text NOT NULL, order_id integer NOT NULL, customer_id integer NOT NULL, ordered_on date NOT NULL,
  PRIMARY KEY (org_id, order_id), FOREIGN KEY (org_id, customer_id) REFERENCES customers
);
INSERT INTO orders SELECT org_id, order_id, customer_id, ordered_on FROM staging.orders_2nf;
CREATE TABLE order_items (
  org_id text NOT NULL, order_id integer NOT NULL, line_no integer NOT NULL CHECK (line_no > 0),
  product_id integer NOT NULL, quantity integer NOT NULL CHECK (quantity > 0),
  unit_price numeric(12,2) NOT NULL CHECK (unit_price >= 0),
  PRIMARY KEY (org_id, order_id, line_no),
  FOREIGN KEY (org_id, order_id) REFERENCES orders,
  FOREIGN KEY (org_id, product_id) REFERENCES products
);
INSERT INTO order_items SELECT * FROM staging.items_2nf;
CREATE INDEX orders_company_date ON orders (org_id, ordered_on);
