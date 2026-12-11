import type { Client } from "pg";
import { z } from "zod";
import type { Identity } from "./identity";
import { customersOutput, listCustomers, listProducts, productsOutput } from "./catalog";

// Data for the OrderForm widget (step 9). The form needs the signed-in
// company's customers and products to offer as choices; it then calls the
// existing create_order tool back through the host. Both lists are bounded
// (50 each) so the widget payload stays small, and both run inside
// forTenant, so row-level security limits them to the caller's company.
// Nothing here takes a company or user ID: the company is the verified
// identity's, exactly as for every other tool.
export const orderFormInput = z.object({}).strict();

export const orderFormOutput = z.object({
  customers: customersOutput.shape.customers,
  products: productsOutput.shape.products,
  // True when the company has more rows than the form shows; the model can
  // page list_customers/list_products for the rest in a text-only client.
  customersTruncated: z.boolean(),
  productsTruncated: z.boolean(),
  currency: z.literal("USD"),
});

const FORM_LIMIT = 50;

export async function orderFormData(client: Client, ctx: Identity) {
  const [customers, products] = await Promise.all([
    listCustomers(client, ctx, { limit: FORM_LIMIT }),
    listProducts(client, ctx, { limit: FORM_LIMIT }),
  ]);
  return orderFormOutput.parse({
    customers: customers.customers,
    products: products.products,
    customersTruncated: customers.nextAfterId !== undefined,
    productsTruncated: products.nextAfterId !== undefined,
    currency: "USD",
  });
}
