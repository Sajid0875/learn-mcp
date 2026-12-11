import { z } from "zod";
import type { Client } from "pg";
import type { TenantContext } from "./tenant";
import { tenantKey } from "./tenant";

const setting = z.object({
  currency: z.string().regex(/^[A-Z]{3}$/),
  fiscalYearStart: z.number().int().min(1).max(12),
  salesThreshold: z.string().regex(/^\d+(\.\d{1,2})?$/),
});

export const settingsOutput = z.object({ settings: setting });
export const settingsInput = setting.strict();
export type CompanySettings = z.infer<typeof setting>;
const defaults: CompanySettings = { currency: "USD", fiscalYearStart: 1, salesThreshold: "0.00" };

function cacheKey(ctx: TenantContext) { return tenantKey(ctx, "settings"); }

export async function readSettings(client: Client, kv: KVNamespace, ctx: TenantContext): Promise<CompanySettings> {
  const cached = await kv.get<unknown>(cacheKey(ctx), "json");
  const parsed = setting.safeParse(cached);
  if (parsed.success) return parsed.data;
  const { rows } = await client.query<{ currency: string; fiscal_year_start: number; sales_threshold: string }>(
    "SELECT currency, fiscal_year_start, sales_threshold::text FROM company_settings WHERE org_id = $1", [ctx.orgId],
  );
  const value = rows[0] ? { currency: rows[0].currency, fiscalYearStart: rows[0].fiscal_year_start, salesThreshold: rows[0].sales_threshold } : defaults;
  await kv.put(cacheKey(ctx), JSON.stringify(value), { expirationTtl: 300 });
  return value;
}

export async function writeSettings(client: Client, kv: KVNamespace, ctx: TenantContext, input: CompanySettings): Promise<CompanySettings> {
  await client.query(
    `INSERT INTO company_settings (org_id, currency, fiscal_year_start, sales_threshold)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (org_id) DO UPDATE SET currency = EXCLUDED.currency,
       fiscal_year_start = EXCLUDED.fiscal_year_start, sales_threshold = EXCLUDED.sales_threshold, updated_at = now()`,
    [ctx.orgId, input.currency, input.fiscalYearStart, input.salesThreshold],
  );
  await kv.delete(cacheKey(ctx));
  await kv.put(cacheKey(ctx), JSON.stringify(input), { expirationTtl: 300 });
  return input;
}
