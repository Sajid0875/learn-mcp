import { env, exports } from "cloudflare:workers";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createFixture } from "../../scripts/test-fixture";
import { tenantTransaction, withDatabase } from "../../src/database";
import { callAs, createAccount, connect, mcpAs, mcpRequest, signToken, signUp, type TestUser } from "../helpers";

// The cross-tenant suite. Three companies, two tiers:
//   A (alice) and B (bob) are shared-tier: same Postgres tables, kept apart by RLS.
//   E (erin) is enterprise-tier: its own database, chosen by the tenant router.
// Each test acts as one company and tries to reach another. Every attempt must
// fail, and no attempt may reveal the other company's data in an error.

const testEnv = env as unknown as Env & { TEST_DATABASE_ADMIN_URL: string; TEST_SALES_SQL: string[] };

// What a refused connection looks like at /mcp (403 before any tool runs).
async function statusFor(token: string, method = "tools/list", params: Record<string, unknown> = {}) {
  const response = await exports.default.fetch(mcpRequest(method, params, { token }));
  return { status: response.status, text: await response.text() };
}

const setTier = (orgId: string, tier: "shared" | "enterprise") =>
  env.AUTH_DB.prepare(
    `INSERT INTO tenant_registry (organizationId, tier) VALUES (?1, ?2)
     ON CONFLICT (organizationId) DO UPDATE SET tier = excluded.tier, updatedAt = unixepoch() * 1000`,
  ).bind(orgId, tier).run();

// ---- Needs no database: identity, removal, inputs, KV names -----------------
describe("cross-tenant: who you are comes only from the verified token", () => {
  it("no tool, resource or prompt takes a company, tenant or user ID as input", async () => {
    const user = await signUp("SchemaAudit");
    const tools = (await mcpAs(user, "tools/list")).result?.tools as { name: string; inputSchema: { properties?: Record<string, unknown> } }[];
    expect(tools.length).toBeGreaterThan(10);
    for (const tool of tools) {
      const fields = Object.keys(tool.inputSchema.properties ?? {});
      expect(fields.filter(f => /org|company|tenant|user|member_?id/i.test(f)), tool.name).toEqual([]);
    }
    // The only resources are the three static widget pages (step 9): they
    // hold no company data, and there is no per-company URI to guess.
    const resources = (await mcpAs(user, "resources/list")).result?.resources as { uri: string }[];
    expect(resources.map(r => r.uri).sort()).toEqual([
      "ui://stockroom/order-form.html",
      "ui://stockroom/orders-table.html",
      "ui://stockroom/sales-chart.html",
    ]);
    const prompts = await statusFor(user.token, "prompts/list");
    const empty = prompts.status === 200 && /"prompts":\[\]/.test(prompts.text);
    expect(prompts.status !== 200 || empty, `prompts/list: ${prompts.status}`).toBe(true);
    const guessed = await statusFor(user.token, "resources/read", { uri: "note://org/another-company/notes/1" });
    expect(guessed.status === 200 ? /"error"|"isError":true/.test(guessed.text) : true).toBe(true);
  });

  it("refuses extra company or key arguments instead of ignoring them", async () => {
    const alice = await signUp("ArgsAlice");
    const bob = await signUp("ArgsBob");
    const attempts: [string, Record<string, unknown>][] = [
      ["get_company_settings", { orgId: bob.orgId }],
      ["get_company_settings", { key: `org:${bob.orgId}:settings` }],
      ["list_orders", { orgId: bob.orgId }],
      ["show_order_form", { orgId: bob.orgId }],
      ["get_sales_summary", { groupBy: "month", orgId: bob.orgId }],
      ["list_company_members", { organizationId: bob.orgId }],
      ["create_order", { requestId: crypto.randomUUID(), customerId: 1, orderedOn: "2026-12-08", items: [{ productId: 1, quantity: 1 }], orgId: bob.orgId }],
    ];
    for (const [name, args] of attempts) {
      const reply = await mcpAs(alice, "tools/call", { name, arguments: args });
      expect(reply.error ?? reply.result?.isError, name).toBeTruthy();
      expect(JSON.stringify(reply), name).not.toContain(bob.email);
    }
  });

  it("refuses a token that names a company the user does not belong to, in either tier", async () => {
    const alice = await signUp("SwitchAlice");
    const erin = await signUp("SwitchErin");
    await setTier(erin.orgId, "enterprise");
    for (const target of [erin.orgId, "made-up-company"]) {
      const forged = await signToken({ sub: alice.userId, org_id: target });
      const reply = await statusFor(forged);
      expect(reply.status, target).toBe(403);
      expect(reply.text).toContain("no longer a member");
      expect(reply.text).not.toContain(erin.email);
    }
    // list_my_companies shows only alice's own company, and switches nothing.
    const mine = await callAs(alice, "list_my_companies", {});
    expect(mine.structuredContent?.companies).toEqual([{ name: expect.any(String), role: "admin", active: true }]);
  });

  it("cuts off a removed member on their next call, and an admin cannot remove another company's member", async () => {
    const admin = await signUp("RemoveAdmin");
    const outsider = await signUp("RemoveOutsider");
    const account = await createAccount("RemovedMember");
    const member = await connect(account);
    // Joining company A, as an accepted invitation does (the plugin's member row).
    await env.AUTH_DB.prepare(
      "INSERT INTO member (id, organizationId, userId, role, createdAt) VALUES (?1, ?2, ?3, 'member', ?4)",
    ).bind(crypto.randomUUID(), admin.orgId, member.userId, Date.now()).run();
    const inA: TestUser = { ...member, orgId: admin.orgId, token: await signToken({ sub: member.userId, org_id: admin.orgId }) };
    expect((await statusFor(inA.token)).status).toBe(200);

    // A member is not an admin: role checks run on every call.
    const denied = await callAs(inA, "update_company_settings", { currency: "EUR", fiscalYearStart: 1, salesThreshold: "0" });
    expect(denied.isError).toBe(true);
    expect(denied.content[0]?.text).toContain("403");

    // Company A's admin cannot reach into company B's membership.
    const foreign = await callAs(admin, "remove_member", { email: outsider.email });
    expect(foreign.isError).toBe(true);
    expect(foreign.content[0]?.text).toContain("No member with that email");
    expect((await statusFor(outsider.token)).status).toBe(200);

    // Removed, the same unexpired token is refused on the very next request.
    const removed = await callAs(admin, "remove_member", { email: account.email });
    expect(removed.isError).not.toBe(true);
    const after = await statusFor(inA.token, "tools/call", { name: "list_orders", arguments: {} });
    expect(after.status).toBe(403);
    expect(after.text).toContain("no longer a member");
    // Their own personal company still works: removal is per company.
    expect((await statusFor(member.token)).status).toBe(200);
  });
});

// ---- Needs Postgres: data, RLS, the tier router, KV-cached settings ---------
if (!testEnv.TEST_DATABASE_ADMIN_URL) console.warn("SKIPPED: cross-tenant data suite (set TEST_DATABASE_ADMIN_URL to run it).");
describe.skipIf(!testEnv.TEST_DATABASE_ADMIN_URL)("cross-tenant: shared and dedicated company data", () => {
  let shared: Awaited<ReturnType<typeof createFixture>>;
  let enterprise: Awaited<ReturnType<typeof createFixture>>;
  let a: TestUser, b: TestUser, e: TestUser;
  const original = { shared: env.HYPERDRIVE_SHARED, enterprise: env.HYPERDRIVE_ENTERPRISE };
  const companies = () => [["A (shared)", a], ["B (shared)", b], ["E (enterprise)", e]] as const;
  const others = (me: TestUser) => companies().filter(([, u]) => u !== me);

  beforeAll(async () => {
    shared = await createFixture(testEnv.TEST_DATABASE_ADMIN_URL, testEnv.TEST_SALES_SQL);
    enterprise = await createFixture(testEnv.TEST_DATABASE_ADMIN_URL, testEnv.TEST_SALES_SQL);
    // Production gets these URLs only from the two Hyperdrive bindings.
    env.HYPERDRIVE_SHARED = { ...original.shared, connectionString: shared.connector };
    env.HYPERDRIVE_ENTERPRISE = { ...original.enterprise, connectionString: enterprise.connector };
    a = await signUp("TenantA"); b = await signUp("TenantB"); e = await signUp("TenantE");
    await setTier(e.orgId, "enterprise");
    await shared.seed(a.orgId); await shared.seed(b.orgId); await enterprise.seed(e.orgId);
    // A customer and a product that exist ONLY in company A: the IDs B and E will guess.
    await tenantTransaction(shared.owner, a.orgId, async c => {
      await c.query("INSERT INTO customers (org_id, customer_id, name, email, city) VALUES ($1, 900, 'Only In A', 'only-a@example.test', 'Lahore')", [a.orgId]);
      await c.query("INSERT INTO products (org_id, product_id, name, category_id, catalog_price) SELECT $1, 900, 'Secret A Widget', min(category_id), 99.00 FROM categories WHERE org_id = $1", [a.orgId]);
    }, false);
  }, 60000);

  afterAll(async () => {
    env.HYPERDRIVE_SHARED = original.shared; env.HYPERDRIVE_ENTERPRISE = original.enterprise;
    await shared?.cleanup(); await enterprise?.cleanup();
  });

  it("puts each company's rows only in its own tier's database", async () => {
    const count = (url: string, org: string) =>
      tenantTransaction(url, org, async c => Number((await c.query("SELECT count(*) AS n FROM orders")).rows[0].n));
    expect(await count(shared.connector, a.orgId)).toBe(36);
    expect(await count(shared.connector, b.orgId)).toBe(36);
    expect(await count(shared.connector, e.orgId)).toBe(0); // the enterprise company is not in the shared tables
    expect(await count(enterprise.connector, e.orgId)).toBe(36);
    expect(await count(enterprise.connector, a.orgId)).toBe(0);
    expect(await count(enterprise.connector, b.orgId)).toBe(0);
    // Tools never know the tier: the enterprise company uses the same tools.
    const schema = await callAs(e, "describe_schema", {});
    expect(schema.isError).not.toBe(true);
  });

  it("refuses guessed customer and product IDs that belong to another company", async () => {
    const mine = await callAs(a, "list_customers", { afterId: 899 });
    expect(mine.structuredContent?.customers).toEqual([{ customerId: 900, name: "Only In A", city: "Lahore" }]);
    for (const [label, user] of others(a)) {
      const customers = await callAs(user, "list_customers", { afterId: 899 });
      expect(customers.structuredContent?.customers, label).toEqual([]);
      const products = await callAs(user, "list_products", { afterId: 899 });
      expect(products.structuredContent?.products, label).toEqual([]);
      const byCustomer = await callAs(user, "list_orders", { customerId: 900 });
      expect(byCustomer.structuredContent?.orders, label).toEqual([]);
      for (const order of [{ customerId: 900, productId: 1 }, { customerId: 1, productId: 900 }]) {
        const attempt = await callAs(user, "create_order", {
          requestId: crypto.randomUUID(), orderedOn: "2026-12-08", customerId: order.customerId, items: [{ productId: order.productId, quantity: 1 }],
        });
        expect(attempt.isError, `${label} ${JSON.stringify(order)}`).toBe(true);
        expect(JSON.stringify(attempt)).not.toMatch(/Only In A|Secret A Widget|postgres/i);
      }
    }
  });

  it("shows a new order only to the company that created it, in both tiers", async () => {
    // Order numbers are counted per company, so two companies can both have a
    // #37. A different quantity per company makes each new order recognizable.
    const created = new Map<TestUser, string>();
    for (const [index, [label, user]] of companies().entries()) {
      const order = await callAs(user, "create_order", {
        requestId: crypto.randomUUID(), customerId: 2, orderedOn: "2026-12-08", items: [{ productId: 2, quantity: index + 1 }],
      });
      expect(order.isError, label).not.toBe(true);
      created.set(user, order.structuredContent?.total as string);
    }
    expect(new Set(created.values()).size).toBe(3);
    // Each company sees exactly one order that day: its own.
    for (const [label, user] of companies()) {
      const day = await callAs(user, "list_orders", { startDate: "2026-12-08", endDate: "2026-12-09" });
      expect(day.structuredContent?.orders.map((o: { total: string }) => o.total), label).toEqual([created.get(user)]);
    }
  });

  it("rejects one company's list cursor when another company replays it", async () => {
    const first = await callAs(a, "list_orders", { limit: 2 });
    const cursor = first.structuredContent?.nextCursor;
    expect(typeof cursor).toBe("string");
    for (const [label, user] of others(a)) {
      const replay = await callAs(user, "list_orders", { limit: 2, cursor });
      expect(replay.isError, label).toBe(true);
      expect(replay.content[0]?.text).toContain("cursor is invalid");
    }
  });

  it("keeps settings, and their KV cache entries, per company", async () => {
    const updated = await callAs(a, "update_company_settings", { currency: "EUR", fiscalYearStart: 7, salesThreshold: "1500.00" });
    expect(updated.isError).not.toBe(true);
    for (const [label, user] of others(a)) {
      const theirs = await callAs(user, "get_company_settings", {});
      expect(theirs.structuredContent?.settings, label).toEqual({ currency: "USD", fiscalYearStart: 1, salesThreshold: "0.00" });
    }
    // The cache keys are built from the verified company, so each has its own.
    expect(await env.SETTINGS.get(`org:${a.orgId}:settings`, "json")).toMatchObject({ currency: "EUR" });
    expect(await env.SETTINGS.get(`org:${b.orgId}:settings`, "json")).toMatchObject({ currency: "USD" });
    expect(await env.SETTINGS.get(`org:${e.orgId}:settings`, "json")).toMatchObject({ currency: "USD" });
    // A poisoned entry under B's key changes only B's answer, never A's or E's.
    await env.SETTINGS.put(`org:${b.orgId}:settings`, JSON.stringify({ currency: "GBP", fiscalYearStart: 4, salesThreshold: "1.00" }));
    expect((await callAs(a, "get_company_settings", {})).structuredContent?.settings.currency).toBe("EUR");
    expect((await callAs(e, "get_company_settings", {})).structuredContent?.settings.currency).toBe("USD");
    await env.SETTINGS.delete(`org:${b.orgId}:settings`);
  });

  it("still isolates a query whose WHERE clause was forgotten (RLS)", async () => {
    // Exactly what a buggy tool would run: no org_id filter at all.
    const unfiltered = (url: string, org: string) => tenantTransaction(url, org, async c =>
      (await c.query<{ org_id: string }>("SELECT DISTINCT org_id FROM orders UNION SELECT DISTINCT org_id FROM customers UNION SELECT DISTINCT org_id FROM company_settings")).rows.map(r => r.org_id));
    expect(await unfiltered(shared.connector, b.orgId)).toEqual([b.orgId]);
    expect(await unfiltered(shared.connector, a.orgId)).toEqual([a.orgId]);
    expect(await unfiltered(enterprise.connector, e.orgId)).toEqual([e.orgId]);
    // No company set: nothing at all, rather than everything.
    const none = await withDatabase(shared.connector, async c => (await c.query("SELECT count(*) AS n FROM orders")).rows[0].n);
    expect(Number(none)).toBe(0);
    // Writing a row for another company is refused by WITH CHECK, not just hidden.
    await expect(tenantTransaction(shared.connector, b.orgId, c =>
      c.query("INSERT INTO company_settings (org_id, currency, fiscal_year_start, sales_threshold) VALUES ($1, 'JPY', 1, 0)", [a.orgId]), false,
    )).rejects.toMatchObject({ code: "42501" });
  });

  it("widget data shows only the signed-in company's rows, in both tiers", async () => {
    // The order form's choices come from show_order_form; A's extra customer
    // and product must appear only in A's form, never in B's or E's.
    const formA = await callAs(a, "show_order_form", {});
    expect(formA.isError).not.toBe(true);
    expect(JSON.stringify(formA.structuredContent)).toContain("Only In A");
    expect(JSON.stringify(formA.structuredContent)).toContain("Secret A Widget");
    for (const [label, user] of others(a)) {
      const form = await callAs(user, "show_order_form", {});
      expect(form.isError, label).not.toBe(true);
      expect(JSON.stringify(form.structuredContent), label).not.toMatch(/Only In A|Secret A Widget/);
      expect(form.structuredContent?.customers.length, label).toBeGreaterThan(0);
      // The chart widget reads through the same scoped tool.
      const chart = await callAs(user, "get_sales_summary", { groupBy: "customer" });
      expect(JSON.stringify(chart.structuredContent), label).not.toContain("Only In A");
    }
  });

  it("routes by the registered tier only: a wrong tier shows an empty company, never another one", async () => {
    // If the control plane pointed E at the shared tier by mistake, E would
    // find no rows of its own there, and still no row of A or B.
    await setTier(e.orgId, "shared");
    try {
      const misrouted = await callAs(e, "list_customers", {});
      expect(misrouted.structuredContent?.customers).toEqual([]);
      const orders = await callAs(e, "list_orders", {});
      expect(orders.structuredContent?.orders).toEqual([]);
    } finally {
      await setTier(e.orgId, "enterprise");
    }
    expect((await callAs(e, "list_customers", {})).structuredContent?.customers).toHaveLength(3);
  });
});
