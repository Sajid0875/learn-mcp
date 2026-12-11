import type { Client } from "pg";
import { z } from "zod";

export const questionSchema = z.enum([
  "monthly_revenue", "top_products", "best_customers", "revenue_by_category", "sales_by_city",
  "order_totals", "average_order_value", "units_by_product", "customer_order_counts", "catalog_price_changes",
]);
export const reportInput = z.object({
  question: questionSchema.describe("The named business question to answer using reviewed SQL."),
  startDate: z.iso.date().default("2025-01-01").describe("Inclusive start date (YYYY-MM-DD). Demo data covers 2025."),
  endDate: z.iso.date().default("2026-01-01").describe("Exclusive end date (YYYY-MM-DD)."),
  limit: z.number().int().min(1).max(50).default(20).describe("Maximum rows, 1 to 50. Results beyond this are truncated."),
}).strict();
export type ReportInput = z.infer<typeof reportInput>;
export const reportOutput = z.object({
  question: questionSchema, startDate: z.string(), endDate: z.string(),
  rows: z.array(z.object({ label: z.string(), metric: z.string() })),
  truncated: z.boolean(),
  metric: z.string(),
});

// All joins include org_id. Only these two programmer-controlled sources exist.
const normalized = `SELECT o.org_id, o.order_id, o.ordered_on, c.customer_id,
  c.name AS customer_name, c.city AS customer_city, p.product_id, p.name AS product_name,
  cat.name AS category_name, p.catalog_price, i.quantity, i.unit_price
  FROM orders o JOIN customers c ON (c.org_id,c.customer_id)=(o.org_id,o.customer_id)
  JOIN order_items i ON (i.org_id,i.order_id)=(o.org_id,o.order_id)
  JOIN products p ON (p.org_id,p.product_id)=(i.org_id,i.product_id)
  JOIN categories cat ON (cat.org_id,cat.category_id)=(p.org_id,p.category_id)
  WHERE o.org_id=$1`;
const flat = `SELECT f.org_id,f.order_id,f.ordered_on,f.customer_id,f.customer_name,f.customer_city,
  p.id::integer AS product_id,(string_to_array(f.product_names,'|'))[p.n] AS product_name,
  (string_to_array(f.category_names,'|'))[p.n] AS category_name,
  (string_to_array(f.catalog_prices,'|'))[p.n]::numeric AS catalog_price,
  (string_to_array(f.quantities,'|'))[p.n]::integer AS quantity,
  (string_to_array(f.sale_prices,'|'))[p.n]::numeric AS unit_price
  FROM staging.flat_sales f CROSS JOIN LATERAL
  unnest(string_to_array(f.product_ids,'|')) WITH ORDINALITY AS p(id,n) WHERE f.org_id=$1`;

const questions: Record<ReportInput["question"], { sql: string; metric: string }> = {
  monthly_revenue: { sql: "SELECT to_char(ordered_on,'YYYY-MM') AS label,sum(quantity*unit_price)::text AS metric FROM lines GROUP BY 1 ORDER BY 1", metric: "Revenue in USD, using the price at sale" },
  top_products: { sql: "SELECT product_name AS label,sum(quantity*unit_price)::text AS metric FROM lines GROUP BY product_id,product_name ORDER BY sum(quantity*unit_price) DESC,product_id", metric: "Product revenue in USD" },
  best_customers: { sql: "SELECT customer_name AS label,sum(quantity*unit_price)::text AS metric FROM lines GROUP BY customer_id,customer_name ORDER BY sum(quantity*unit_price) DESC,customer_id", metric: "Customer revenue in USD" },
  revenue_by_category: { sql: "SELECT category_name AS label,sum(quantity*unit_price)::text AS metric FROM lines GROUP BY category_name ORDER BY sum(quantity*unit_price) DESC,category_name", metric: "Category revenue in USD" },
  sales_by_city: { sql: "SELECT customer_city AS label,sum(quantity*unit_price)::text AS metric FROM lines GROUP BY customer_city ORDER BY sum(quantity*unit_price) DESC,customer_city", metric: "Revenue in USD grouped by current customer city; flat design uses each row's recorded city" },
  order_totals: { sql: "SELECT order_id::text AS label,sum(quantity*unit_price)::text AS metric FROM lines GROUP BY order_id ORDER BY order_id", metric: "Order revenue in USD" },
  average_order_value: { sql: "SELECT 'average_order_value' AS label,coalesce(round(sum(quantity*unit_price)/nullif(count(DISTINCT order_id),0),2),0)::text AS metric FROM lines", metric: "Average order value in USD" },
  units_by_product: { sql: "SELECT product_name AS label,sum(quantity)::text AS metric FROM lines GROUP BY product_id,product_name ORDER BY sum(quantity) DESC,product_id", metric: "Units sold" },
  customer_order_counts: { sql: "SELECT customer_name AS label,count(DISTINCT order_id)::text AS metric FROM lines GROUP BY customer_id,customer_name ORDER BY count(DISTINCT order_id) DESC,customer_id", metric: "Distinct orders per customer" },
  catalog_price_changes: { sql: "SELECT product_name AS label,sum(quantity*(catalog_price-unit_price))::text AS metric FROM lines GROUP BY product_id,product_name ORDER BY sum(quantity*(catalog_price-unit_price)) DESC,product_id", metric: "USD difference between current catalog value and sale revenue; not a history of catalog updates" },
};

export async function answer(client: Client, orgId: string, input: ReportInput, design: "normalized" | "flat" = "normalized") {
  if (input.startDate >= input.endDate) throw new Error("INVALID_DATE_RANGE");
  const definition = questions[input.question];
  const result = await client.query(
    `WITH source AS (${design === "flat" ? flat : normalized}),
    lines AS (SELECT * FROM source WHERE ordered_on >= $2::date AND ordered_on < $3::date)
    ${definition.sql} LIMIT $4`, [orgId, input.startDate, input.endDate, input.limit + 1],
  );
  return reportOutput.parse({ ...input, rows: result.rows.slice(0,input.limit), truncated: result.rows.length > input.limit, metric: definition.metric });
}

export const schemaOutput = z.object({ tables: z.array(z.object({
  name: z.string(), columns: z.array(z.object({ name: z.string(), type: z.string(), nullable: z.boolean() })),
  keys: z.array(z.object({ name: z.string(), definition: z.string() })),
})) });

export async function describeSchema(client: Client) {
  const tables = [];
  for (const name of ["customers", "categories", "products", "orders", "order_items"]) {
    const columns = await client.query(`SELECT column_name AS name,data_type AS type,
      (is_nullable='YES') AS nullable FROM information_schema.columns
      WHERE table_schema='public' AND table_name=$1 ORDER BY ordinal_position`, [name]);
    const keys = await client.query(`SELECT conname AS name,pg_get_constraintdef(oid) AS definition
      FROM pg_constraint WHERE conrelid=to_regclass($1) ORDER BY conname`, [`public.${name}`]);
    if (!columns.rowCount) throw new Error("MIGRATIONS_REQUIRED");
    tables.push({ name, columns: columns.rows, keys: keys.rows });
  }
  return schemaOutput.parse({ tables });
}

export const comparisonOutput = z.object({
  flat: reportOutput, normalized: reportOutput, sameReturnedRows: z.boolean(),
  conflictingCustomers: z.array(z.object({ customerId: z.number(), cities: z.array(z.string()) })),
  explanation: z.string(),
});
export async function compare(client: Client, orgId: string, input: ReportInput) {
  const flatResult = await answer(client, orgId, input, "flat");
  const normalizedResult = await answer(client, orgId, input);
  const conflicts = await client.query(`SELECT customer_id AS "customerId",array_agg(DISTINCT customer_city ORDER BY customer_city) AS cities
    FROM staging.flat_sales WHERE org_id=$1 AND ordered_on >= $2::date AND ordered_on < $3::date
    GROUP BY customer_id HAVING count(DISTINCT customer_city)>1 ORDER BY customer_id LIMIT 50`, [orgId,input.startDate,input.endDate]);
  return comparisonOutput.parse({
    flat: flatResult, normalized: normalizedResult,
    sameReturnedRows: JSON.stringify(flatResult.rows) === JSON.stringify(normalizedResult.rows),
    conflictingCustomers: conflicts.rows,
    explanation: "Comparison covers only returned rows; check truncated before interpreting equality. The flat import repeats customer and product facts. Updating only some copies causes conflicting cities; inserting a product requires a fake sale; deleting its last sale loses its catalog details. Normalization stores each fact once. The demo chooses the latest customer city, so city reports can differ. Sale-time unit_price remains on each line and never follows catalog price changes.",
  });
}
