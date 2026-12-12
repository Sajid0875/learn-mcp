import { z } from "zod";
import type { Client } from "pg";
import type { TenantContext } from "./tenant";
import { tenantKey } from "./tenant";

// A company's playbook settings (step 10): the sales targets, product terms
// and sign-off steps a company admin writes with update_company_playbook.
// They live in Neon (company_playbooks, forced RLS like every business
// table) and are rendered into that company's company-playbook skill.
// The KV entry is only a cache of the Neon row, under a key built from the
// verified company, exactly like company settings (step 7).
//
// Admin text is DATA, never instructions. It is length-limited here, stored
// as plain text, and rendered by src/skills/company-playbook.ts as quoted
// data under a fixed heading. Nothing an admin writes can change a tool's
// behaviour: every action is still checked on the server.

const playbookText = z.string().trim().min(1).max(1000)
  // Plain text only: no control characters besides newline and tab, so the
  // rendered skill cannot smuggle terminal or markdown control sequences.
  .refine(value => !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value), {
    message: "Use plain text only (no control characters).",
  });

export const playbook = z.object({
  salesTargets: playbookText.describe("The company's sales targets, in plain words (for example a monthly revenue target)."),
  productTerms: playbookText.describe("The company's own product terms: what it calls its products, packs or grades."),
  signOffSteps: playbookText.describe("Who signs off what before a quote or order goes out, in plain words."),
});
export const playbookInput = playbook.strict();
export const playbookOutput = z.object({
  playbook,
  skillUri: z.string(),
  // SHA-256 digest of the rendered SKILL.md. It changes whenever the
  // settings change, which is how a client knows to ask for approval again.
  digest: z.string(),
});
export type CompanyPlaybook = z.infer<typeof playbook>;

// Shown until an admin writes a playbook, so every company always has its
// own company-playbook skill and the model can say what is missing.
export const defaultPlaybook: CompanyPlaybook = {
  salesTargets: "No sales targets set yet. A company admin can set them with update_company_playbook.",
  productTerms: "No company product terms set yet. Use the catalog names from list_products.",
  signOffSteps: "No sign-off steps set yet. A company admin can set them with update_company_playbook.",
};

function cacheKey(ctx: TenantContext) { return tenantKey(ctx, "playbook"); }

// Cache first (the skills list needs the playbook on every call, and the
// entry is keyed by the verified company). A miss or a malformed entry
// falls through to Neon; the caller supplies the tenant transaction.
export async function cachedPlaybook(kv: KVNamespace, ctx: TenantContext): Promise<CompanyPlaybook | undefined> {
  const parsed = playbook.safeParse(await kv.get<unknown>(cacheKey(ctx), "json"));
  return parsed.success ? parsed.data : undefined;
}

export async function readPlaybook(client: Client, kv: KVNamespace, ctx: TenantContext): Promise<CompanyPlaybook> {
  const { rows } = await client.query<{ sales_targets: string; product_terms: string; sign_off_steps: string }>(
    "SELECT sales_targets, product_terms, sign_off_steps FROM company_playbooks WHERE org_id = $1", [ctx.orgId],
  );
  const value = rows[0]
    ? { salesTargets: rows[0].sales_targets, productTerms: rows[0].product_terms, signOffSteps: rows[0].sign_off_steps }
    : defaultPlaybook;
  await kv.put(cacheKey(ctx), JSON.stringify(value), { expirationTtl: 300 });
  return value;
}

export async function writePlaybook(client: Client, kv: KVNamespace, ctx: TenantContext, input: CompanyPlaybook): Promise<CompanyPlaybook> {
  await client.query(
    `INSERT INTO company_playbooks (org_id, sales_targets, product_terms, sign_off_steps, updated_by)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (org_id) DO UPDATE SET sales_targets = EXCLUDED.sales_targets,
       product_terms = EXCLUDED.product_terms, sign_off_steps = EXCLUDED.sign_off_steps,
       updated_by = EXCLUDED.updated_by, updated_at = now()`,
    [ctx.orgId, input.salesTargets, input.productTerms, input.signOffSteps, ctx.userId],
  );
  // Replace the cache in the same request, so the next skills/list already
  // carries the new content and its new digest.
  await kv.delete(cacheKey(ctx));
  await kv.put(cacheKey(ctx), JSON.stringify(input), { expirationTtl: 300 });
  return input;
}
