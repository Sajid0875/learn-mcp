-- Search by meaning (step 8): pgvector in the same database, the same tables
-- and the same row-level security as every other business row.

-- pgvector adds the vector type, the cosine distance operator <=> and HNSW
-- indexes. Neon's owner role may create it; a local test cluster creates it
-- as the admin before migrations run, which makes this line a no-op.
CREATE EXTENSION IF NOT EXISTS vector;

-- Migration 005 revoked EXECUTE on functions in public by default. The
-- connector needs pgvector's functions, because running an operator such as
-- <=> checks EXECUTE on the function behind it. Grant exactly the functions
-- that belong to the extension, nothing else. (Where the extension belongs to
-- another role, PUBLIC already has EXECUTE and this grant is a no-op warning.)
DO $$ DECLARE f record; BEGIN
  FOR f IN
    SELECT p.oid::regprocedure AS signature
      FROM pg_depend d JOIN pg_proc p ON p.oid = d.objid
     WHERE d.classid = 'pg_proc'::regclass AND d.deptype = 'e'
       AND d.refobjid = (SELECT oid FROM pg_extension WHERE extname = 'vector')
  LOOP
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO stockroom_step08_connector', f.signature);
  END LOOP;
END $$;

-- One row per document, one row per rule (a passage). The company is in every
-- key, so a passage can only ever belong to a document of the same company.
-- embedding_model records which model made the vectors: a search compares
-- only vectors from the model it embeds the question with.
CREATE TABLE policy_documents (
  org_id text NOT NULL,
  document_id text NOT NULL CHECK (document_id ~ '^[a-z0-9][a-z0-9-]{0,62}$'),
  title text NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
  embedding_model text NOT NULL CHECK (length(embedding_model) BETWEEN 1 AND 100),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, document_id)
);
CREATE TABLE policy_passages (
  org_id text NOT NULL,
  document_id text NOT NULL,
  line integer NOT NULL CHECK (line > 0),
  content text NOT NULL CHECK (length(content) BETWEEN 1 AND 1000),
  -- bge-m3 returns 1,024 numbers; an insert of any other length fails.
  embedding vector(1024) NOT NULL,
  PRIMARY KEY (org_id, document_id, line),
  FOREIGN KEY (org_id, document_id) REFERENCES policy_documents
);

-- Products get a plain description and its embedding, for find_products.
ALTER TABLE products ADD COLUMN description text
  CHECK (description IS NULL OR length(description) BETWEEN 1 AND 500);
ALTER TABLE products ADD COLUMN description_embedding vector(1024);
ALTER TABLE products ADD COLUMN description_embedding_model text;
ALTER TABLE products ADD CONSTRAINT products_embedding_has_model
  CHECK ((description_embedding IS NULL) = (description_embedding_model IS NULL));

-- Sample descriptions, and three new sample products so a search by meaning
-- has something to find (and something to miss). Like migrations 001-004,
-- this writes ONLY the two demo companies; real companies get the rows when
-- `npm run db:seed` copies demo-stockroom into them. Each demo company is set
-- as the tenant for its own writes, so forced RLS checks them like any other
-- write (no policy is lifted). The new products have no orders, so every sales
-- report stays the same.
DO $$ DECLARE demo text; BEGIN
  FOREACH demo IN ARRAY ARRAY['demo-stockroom', 'demo-other'] LOOP
    PERFORM set_config('app.tenant_id', demo, true);

    INSERT INTO categories (org_id, category_id, name)
    SELECT demo, max(category_id) + 1, 'Cold chain' FROM categories WHERE org_id = demo
    HAVING count(*) > 0
    ON CONFLICT DO NOTHING;

    INSERT INTO products (org_id, product_id, name, category_id, catalog_price)
    SELECT demo, v.product_id, v.name, c.category_id, v.price
      FROM (VALUES
        (4, 'Vaccine cooler box', 'Cold chain', 85.00),
        (5, 'Freezer gel packs', 'Cold chain', 18.00),
        (6, 'Stretch wrap roll', 'Supplies', 22.00)
      ) AS v(product_id, name, category, price)
      JOIN categories c ON c.org_id = demo AND c.name = v.category
    ON CONFLICT DO NOTHING;

    UPDATE products SET description = v.description
      FROM (VALUES
        ('Rice case', 'A case of long-grain rice in sealed bags, for restaurants and grocery shelves.'),
        ('Tea carton', 'A carton of black tea packets for cafes, offices and shop shelves.'),
        ('Packing tape', 'Strong brown tape for sealing cardboard boxes before they are shipped.'),
        ('Vaccine cooler box', 'An insulated medical cooler that keeps vaccines and insulin between 2 and 8 degrees Celsius for up to 48 hours.'),
        ('Freezer gel packs', 'A pack of ten reusable gel packs that stay frozen for hours to keep food or medicine cold in transit.'),
        ('Stretch wrap roll', 'Clear plastic film for wrapping pallets so that boxes stay together during delivery.')
      ) AS v(name, description)
     WHERE products.org_id = demo AND products.name = v.name;
  END LOOP;
  -- Clear the demo tenant: nothing after this runs as a company.
  PERFORM set_config('app.tenant_id', '', true);
END $$;

-- The same forced RLS as migration 005: USING hides other companies' rows,
-- WITH CHECK refuses writing a row for another company.
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['policy_documents', 'policy_passages'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I FOR ALL TO PUBLIC USING (org_id = current_setting(''app.tenant_id'', true)) WITH CHECK (org_id = current_setting(''app.tenant_id'', true))', t);
    EXECUTE format('REVOKE TRUNCATE ON %I FROM PUBLIC, stockroom_step08_connector, %I', t, current_user);
    EXECUTE format('CREATE TRIGGER reject_truncate BEFORE TRUNCATE ON %I FOR EACH STATEMENT EXECUTE FUNCTION public.reject_business_truncate()', t);
  END LOOP;
END $$;

-- HNSW finds near neighbours fast on large tables, at the cost of exactness.
-- At a few hundred passages per company the planner scans instead (see
-- NOTES.md for EXPLAIN); the index is here for when a client's documents grow.
CREATE INDEX policy_passages_embedding_hnsw ON policy_passages
  USING hnsw (embedding vector_cosine_ops);
CREATE INDEX products_description_embedding_hnsw ON products
  USING hnsw (description_embedding vector_cosine_ops);

-- Least privilege: read passages; replace a document's passages (delete and
-- insert); create or retitle a document. No UPDATE on products: only the
-- owner's embed script writes product embeddings.
GRANT SELECT ON policy_documents, policy_passages TO stockroom_step08_connector;
GRANT INSERT, UPDATE (title, embedding_model, updated_at) ON policy_documents
  TO stockroom_step08_connector;
GRANT INSERT, DELETE ON policy_passages TO stockroom_step08_connector;
