import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { createAccount, mcpAs, connect } from "../helpers";
import { resolvedTenant, tenantKey, tenantObjectName } from "../../src/tenant";

describe("tenant boundaries", () => {
  it("builds keys and object names solely from a verified tenant context", () => {
    const ctx = resolvedTenant({ orgId: "company_a", userId: "user_a", role: "admin", companyName: "A", tier: "shared" });
    expect(tenantKey(ctx, "settings")).toBe("org:company_a:settings");
    expect(tenantObjectName(ctx)).toBe("org:company_a:user:user_a");
    expect(() => tenantKey(ctx, "../company_b")).toThrow("INVALID_TENANT_KEY_PART");
  });

  it("registers each verified company as shared by default without changing membership", async () => {
    const user = await connect(await createAccount("TenantRegistry"));
    await mcpAs(user, "tools/list");
    const row = await env.AUTH_DB.prepare("SELECT tier FROM tenant_registry WHERE organizationId=?1").bind(user.orgId).first<{ tier: string }>();
    expect(row).toEqual({ tier: "shared" });
  });

  it("does not expose a company switch tool or accept a company in tenant tools", async () => {
    const user = await connect(await createAccount("TenantTools"));
    const listed = await mcpAs(user, "tools/list");
    const names = (listed.result?.tools as { name: string }[]).map(tool => tool.name);
    expect(names).not.toContain("switch_company");
    const reply = await mcpAs(user, "tools/call", { name: "get_company_settings", arguments: { orgId: "other" } });
    expect(reply.result?.isError).toBe(true);
  });
});
