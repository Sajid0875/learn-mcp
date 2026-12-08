import type { Client } from "pg";
import { z } from "zod";
import type { Identity } from "./identity";

// Read-only lookups so the model can find the customer and product IDs that
// create_order and the list_orders filters need. Both run inside forTenant, so
// RLS limits them to the caller's company; the explicit org_id predicate is a
// second guard. Emails are left out: the model needs a name and an ID, not
// contact details.

const id = z.number().int().min(1).max(2147483647);

export const catalogInput = z.object({
  limit: z.number().int().min(1).max(50).default(20).describe("Rows per page, at most 50."),
  afterId: id.optional().describe("Pass nextAfterId from the previous page to get the next page."),
}).strict();
type CatalogInput = z.infer<typeof catalogInput>;

const customerRow = z.object({ customerId: id, name: z.string(), city: z.string() });
export const customersOutput = z.object({
  customers: z.array(customerRow),
  nextAfterId: id.optional(),
});

const productRow = z.object({
  productId: id, name: z.string(), category: z.string(),
  catalogPrice: z.string(), currency: z.literal("USD"),
});
export const productsOutput = z.object({
  products: z.array(productRow),
  nextAfterId: id.optional(),
});

// Keyset paging by ID: fetch one extra row to know whether another page exists.
// An ID cursor needs no signature: IDs are not secret and RLS scopes every read.
function page<T>(rows: T[], limit: number, idOf: (row: T) => number) {
  const items = rows.slice(0, limit);
  const last = items.at(-1);
  return { items, nextAfterId: rows.length > limit && last ? idOf(last) : undefined };
}

export async function listCustomers(client: Client, ctx: Identity, input: CatalogInput) {
  const result = await client.query(
    `SELECT customer_id AS "customerId", name, city
       FROM customers
      WHERE org_id = $1 AND ($2::integer IS NULL OR customer_id > $2)
      ORDER BY customer_id
      LIMIT $3`,
    [ctx.orgId, input.afterId ?? null, input.limit + 1],
  );
  const { items, nextAfterId } = page(z.array(customerRow).parse(result.rows), input.limit, c => c.customerId);
  return customersOutput.parse({ customers: items, ...(nextAfterId ? { nextAfterId } : {}) });
}

export async function listProducts(client: Client, ctx: Identity, input: CatalogInput) {
  const result = await client.query(
    `SELECT p.product_id AS "productId", p.name, c.name AS category,
            p.catalog_price::text AS "catalogPrice", 'USD' AS currency
       FROM products p
       JOIN categories c ON (c.org_id, c.category_id) = (p.org_id, p.category_id)
      WHERE p.org_id = $1 AND ($2::integer IS NULL OR p.product_id > $2)
      ORDER BY p.product_id
      LIMIT $3`,
    [ctx.orgId, input.afterId ?? null, input.limit + 1],
  );
  const { items, nextAfterId } = page(z.array(productRow).parse(result.rows), input.limit, p => p.productId);
  return productsOutput.parse({ products: items, ...(nextAfterId ? { nextAfterId } : {}) });
}
