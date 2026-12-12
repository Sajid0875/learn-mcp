import { env } from "cloudflare:workers";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createFixture } from "../../scripts/test-fixture";
import { tenantTransaction, withDatabase } from "../../src/database";
import { cosineSimilarity, testEmbedder, testVector, toPgVector } from "../../src/embedding";
import { decide, documentsFromFiles, embedProductDescriptions, loadPolicySet, replaceDocument } from "../../src/policies";
import { evalFile, rankQuestions } from "../../src/retrieval-eval";
import { callAs, signUp, type TestUser } from "../helpers";

// Search by meaning against real Postgres + pgvector, through the MCP tools.
// A and B are shared-tier (one policy_passages table, kept apart by forced
// RLS); E is enterprise-tier (its own database) and has no policy documents.
// A has Harbor's policies (10% discount limit), B has Peak's (15%).

const testEnv = env as unknown as Env & {
  TEST_DATABASE_ADMIN_URL: string; TEST_SALES_SQL: string[];
  TEST_POLICIES: Record<string, Record<string, string>>; TEST_EVAL: unknown;
};

const setTier = (orgId: string, tier: "shared" | "enterprise") =>
  env.AUTH_DB.prepare(
    `INSERT INTO tenant_registry (organizationId, tier) VALUES (?1, ?2)
     ON CONFLICT (organizationId) DO UPDATE SET tier = excluded.tier, updatedAt = unixepoch() * 1000`,
  ).bind(orgId, tier).run();

type Passage = { documentId: string; line: number; content: string; similarity: number };
// any: structuredContent's shape differs per tool (as in helpers.ts); this reads one field.
const passagesOf = (reply: { structuredContent?: Record<string, any> }) => (reply.structuredContent?.passages ?? []) as Passage[];

if (!testEnv.TEST_DATABASE_ADMIN_URL) console.warn("SKIPPED: pgvector search suite (set TEST_DATABASE_ADMIN_URL to a Postgres with pgvector to run it).");
describe.skipIf(!testEnv.TEST_DATABASE_ADMIN_URL)("search by meaning: tenant-scoped, cited, abstaining", () => {
  let shared: Awaited<ReturnType<typeof createFixture>>;
  let enterprise: Awaited<ReturnType<typeof createFixture>>;
  let a: TestUser, b: TestUser, e: TestUser;
  const original = { shared: env.HYPERDRIVE_SHARED, enterprise: env.HYPERDRIVE_ENTERPRISE };
  const embedder = testEmbedder();
  const harbor = documentsFromFiles(testEnv.TEST_POLICIES.harbor!);
  const peak = documentsFromFiles(testEnv.TEST_POLICIES.peak!);
  const textsOf = (docs: typeof harbor) => new Set(docs.flatMap(d => d.passages.map(p => p.content)));

  beforeAll(async () => {
    shared = await createFixture(testEnv.TEST_DATABASE_ADMIN_URL, testEnv.TEST_SALES_SQL);
    enterprise = await createFixture(testEnv.TEST_DATABASE_ADMIN_URL, testEnv.TEST_SALES_SQL);
    env.HYPERDRIVE_SHARED = { ...original.shared, connectionString: shared.connector };
    env.HYPERDRIVE_ENTERPRISE = { ...original.enterprise, connectionString: enterprise.connector };
    a = await signUp("PolicyA"); b = await signUp("PolicyB"); e = await signUp("PolicyE");
    await setTier(e.orgId, "enterprise");
    await shared.seed(a.orgId); await shared.seed(b.orgId); await enterprise.seed(e.orgId);
    // What `npm run embed` does, as the owner, with the company set.
    const load = (url: string, orgId: string, docs?: typeof harbor) => tenantTransaction(url, orgId, async c => {
      if (docs) await loadPolicySet(c, orgId, embedder, docs);
      await embedProductDescriptions(c, orgId, embedder);
    }, false);
    // A product only B sells, with a description no other company has: the
    // product-search isolation test asks A for it.
    await tenantTransaction(shared.owner, b.orgId, c => c.query(
      `INSERT INTO products (org_id, product_id, name, category_id, catalog_price, description)
       SELECT $1, 901, 'Only In B Fishing Net', min(category_id), 50.00, 'A large fishing net for trawler boats catching tuna at sea.'
         FROM categories WHERE org_id = $1`, [b.orgId]), false);
    await load(shared.owner, a.orgId, harbor); await load(shared.owner, b.orgId, peak); await load(enterprise.owner, e.orgId);
  }, 90000);

  afterAll(async () => {
    env.HYPERDRIVE_SHARED = original.shared; env.HYPERDRIVE_ENTERPRISE = original.enterprise;
    await shared?.cleanup(); await enterprise?.cleanup();
  });

  it("answers the same question with each company's own rule, cited by document and line", async () => {
    const question = { question: "Can I give a 15% discount to a new customer?" };
    const fromA = await callAs(a, "search_sales_policy", question);
    const fromB = await callAs(b, "search_sales_policy", question);
    expect(fromA.structuredContent?.abstained).toBe(false);
    expect(passagesOf(fromA)[0]).toMatchObject({ documentId: "discounts", line: 3 });
    expect(passagesOf(fromA)[0]?.content).toContain("up to 10%");
    expect(passagesOf(fromB)[0]).toMatchObject({ documentId: "discounts", line: 3 });
    expect(passagesOf(fromB)[0]?.content).toContain("up to 15%");
    expect(fromA.content[0]?.text).toContain("[discounts, line 3]");
  });

  it("never returns another company's passage, even for that passage's exact words", async () => {
    const harborTexts = textsOf(harbor), peakTexts = textsOf(peak);
    for (const [me, mine, theirs] of [[a, harborTexts, peakTexts], [b, peakTexts, harborTexts]] as const) {
      for (const text of theirs) {
        const reply = await callAs(me, "search_sales_policy", { question: text });
        for (const p of passagesOf(reply)) {
          expect(theirs.has(p.content) && !mine.has(p.content), p.content).toBe(false);
        }
      }
    }
    // E (enterprise, its own database) has no documents at all: it abstains.
    const fromE = await callAs(e, "search_sales_policy", { question: [...peakTexts][0]! });
    expect(fromE.structuredContent).toMatchObject({ abstained: true, passages: [] });
    expect(fromE.content[0]?.text).toContain("no policy documents embedded with this model");
  });

  it("abstains on a question the policies don't cover", async () => {
    const reply = await callAs(a, "search_sales_policy", { question: "How do I reset the office printer?" });
    expect(reply.structuredContent).toMatchObject({ abstained: true, passages: [] });
    expect(reply.structuredContent?.message).toContain("don't cover");
  });

  it("forced RLS: the connector sees only the company set for its transaction, and nothing without one", async () => {
    const seen = await tenantTransaction(shared.connector, a.orgId, c =>
      c.query<{ org_id: string; n: string }>("SELECT org_id, count(*) AS n FROM policy_passages GROUP BY org_id")); // no WHERE on purpose
    expect(seen.rows).toEqual([{ org_id: a.orgId, n: "15" }]);
    const none = await withDatabase(shared.connector, c => c.query("SELECT count(*)::int AS n FROM policy_passages"));
    expect(none.rows[0].n).toBe(0);
    const write = tenantTransaction(shared.connector, a.orgId, c => c.query(
      "INSERT INTO policy_documents (org_id, document_id, title, embedding_model) VALUES ($1, 'stolen', 'x', 'm')", [b.orgId]), false);
    await expect(write).rejects.toMatchObject({ code: "42501" });
    // The connector may run pgvector's distance operator (migration 010's grant loop).
    const can = await withDatabase(shared.connector, c => c.query(
      "SELECT has_function_privilege(current_user, 'cosine_distance(vector, vector)', 'EXECUTE') AS ok"));
    expect(can.rows[0].ok).toBe(true);
  });

  it("only compares vectors from the model that embedded the question", async () => {
    // A document whose vectors claim to come from another model, with the
    // exact vector of the question: it must never be returned.
    const question = "Pallets of frozen fish ship on Tuesdays only.";
    await tenantTransaction(shared.owner, a.orgId, c =>
      replaceDocument(c, { orgId: a.orgId }, "other-model-doc", "Other", "some-other-model", [{ line: 1, content: question, embedding: testVector(question) }]), false);
    const reply = await callAs(a, "search_sales_policy", { question });
    expect(passagesOf(reply).map(p => p.documentId)).not.toContain("other-model-doc");
    const raw = await tenantTransaction(shared.owner, a.orgId, c =>
      c.query("SELECT 1 - (embedding <=> $2::vector) AS s FROM policy_passages WHERE org_id = $1 AND document_id = 'other-model-doc'", [a.orgId, toPgVector(testVector(question))]));
    expect(Number(raw.rows[0].s)).toBeCloseTo(1, 5); // it would have been a perfect match
  });

  it("the SQL search ranks exactly as the eval's in-memory ranking predicts (ties may swap)", async () => {
    const file = evalFile.parse(testEnv.TEST_EVAL);
    const ranked = await rankQuestions(file, testEnv.TEST_POLICIES, embedder);
    const sets = { harbor, peak } as Record<string, typeof harbor>;
    for (const [i, q] of file.questions.entries()) {
      const user = q.policySet === "harbor" ? a : b;
      const reply = await callAs(user, "search_sales_policy", { question: q.question });
      const expected = decide(ranked[i]!.top, embedder.threshold);
      expect(reply.structuredContent?.abstained, q.id).toBe(expected.abstained);
      // Rules with exactly equal similarity can come back in either order
      // (pgvector stores float4, JavaScript uses float64), so compare the
      // similarities position by position, and check each returned passage
      // really has the similarity it was ranked with.
      const got = passagesOf(reply);
      expect(got.map(p => p.similarity), q.id).toEqual(expected.kept.map(k => expect.closeTo(k.similarity, 3)));
      const question = testVector(q.question);
      for (const p of got) {
        const content = sets[q.policySet]!.find(d => d.documentId === p.documentId)?.passages.find(x => x.line === p.line)?.content;
        expect(content, `${q.id} ${p.documentId}:${p.line}`).toBe(p.content);
        expect(cosineSimilarity(question, testVector(content!)), `${q.id} ${p.documentId}:${p.line}`).toBeCloseTo(p.similarity, 3);
      }
    }
  });

  it("finds products by meaning in each tier, and abstains when the catalog has nothing", async () => {
    for (const user of [a, e]) {
      const reply = await callAs(user, "find_products", { description: "something for keeping vaccines cold" });
      expect(reply.isError, JSON.stringify(reply)).not.toBe(true);
      expect(reply.structuredContent?.products[0]).toMatchObject({ productId: 4, name: "Vaccine cooler box", category: "Cold chain", currency: "USD" });
    }
    const none = await callAs(a, "find_products", { description: "a laptop with a big screen" });
    expect(none.structuredContent).toMatchObject({ abstained: true, products: [] });
  });

  it("never finds another company's product, even described in its own words", async () => {
    const description = "A large fishing net for trawler boats catching tuna at sea.";
    const fromB = await callAs(b, "find_products", { description });
    expect(fromB.structuredContent?.products[0]).toMatchObject({ productId: 901 }); // B finds its own
    for (const user of [a, e]) {
      const reply = await callAs(user, "find_products", { description });
      expect(JSON.stringify(reply)).not.toContain("Fishing Net");
      expect((reply.structuredContent?.products ?? []).map((p: { productId: number }) => p.productId)).not.toContain(901);
    }
    const seen = await tenantTransaction(shared.connector, a.orgId, c =>
      c.query<{ org_id: string }>("SELECT DISTINCT org_id FROM products WHERE description_embedding IS NOT NULL")); // no company filter on purpose
    expect(seen.rows).toEqual([{ org_id: a.orgId }]);
  });

  it("an admin replaces a document in one step, and only for their own company", async () => {
    const text = "# Harbor returns policy (2027)\n\n1. Unopened items can be returned within 60 days of delivery.\n2. Opened items cannot be returned.";
    const added = await callAs(a, "add_policy_document", { documentId: "returns", title: "Harbor returns policy (2027)", text });
    expect(added.isError, JSON.stringify(added)).not.toBe(true);
    expect(added.structuredContent).toMatchObject({ documentId: "returns", passages: 2, replaced: true, ignoredLines: 0 });
    const after = await callAs(a, "search_sales_policy", { question: "Can unopened items be returned within 60 days?" });
    expect(passagesOf(after)[0]).toMatchObject({ documentId: "returns", line: 3 });
    expect(passagesOf(after).every(p => !p.content.includes("30 days"))).toBe(true); // the old version is gone
    const count = await tenantTransaction(shared.owner, b.orgId, c =>
      c.query("SELECT count(*)::int AS n FROM policy_passages WHERE org_id = $1 AND document_id = 'returns'", [b.orgId]));
    expect(count.rows[0].n).toBe(5); // B's returns policy is untouched
  });
});
