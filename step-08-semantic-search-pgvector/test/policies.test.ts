import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { checkVectors, DIMENSIONS, embedderFor, EmbeddingError, testEmbedder, testVector, TEST_MODEL } from "../src/embedding";
import { checkDocument, documentsFromFiles, LIMITS, PolicyError, splitRules } from "../src/policies";
import { evalFile, rankQuestions, score } from "../src/retrieval-eval";
import { callAs, mcp, signToken, signUp, type TestUser } from "./helpers";

// Search by meaning, without a database: splitting, embedding, the question
// set, the tool contracts and the admin check. The Postgres suite is in
// test/tenancy/policy-search.test.ts.

const testEnv = env as unknown as Env & {
  TEST_POLICIES: Record<string, Record<string, string>>;
  TEST_EVAL: unknown;
  TEST_BASELINE: Record<string, { foundInTop3: number; correctAbstentions: number }>;
};

describe("passages: one per rule, with its line", () => {
  it("splits a policy file into numbered rules, keeping each rule's line in the file", () => {
    const split = splitRules(testEnv.TEST_POLICIES.harbor!["discounts.md"]!);
    expect(split.title).toBe("Harbor discount policy");
    expect(split.passages.map(p => p.line)).toEqual([3, 4, 5, 6, 7]);
    expect(split.passages[0]?.content).toMatch(/^A sales rep may give a new customer a discount of up to 10%/);
    expect(split.ignoredLines).toBe(0);
  });

  it("counts unnumbered lines instead of dropping them silently", () => {
    expect(splitRules("# T\nIntro line\n1. Rule one\n\n2) Rule two").ignoredLines).toBe(1);
    expect(splitRules("# T\nIntro line\n1. Rule one\n\n2) Rule two").passages).toEqual([
      { line: 3, content: "Rule one" }, { line: 5, content: "Rule two" },
    ]);
  });

  it("refuses documents with no rules, too many rules or an over-long rule, before embedding", () => {
    expect(() => checkDocument("Just a paragraph.")).toThrow(PolicyError);
    expect(() => checkDocument(Array.from({ length: LIMITS.rules + 1 }, (_, i) => `${i + 1}. Rule`).join("\n"))).toThrow(/limit is 100/);
    expect(() => checkDocument(`1. ${"x".repeat(LIMITS.ruleChars + 1)}`)).toThrow(/line 1 is longer/);
  });

  it("loads both companies' policy sets: three documents of five rules each", () => {
    for (const set of ["harbor", "peak"]) {
      const docs = documentsFromFiles(testEnv.TEST_POLICIES[set]!);
      expect(docs.map(d => d.documentId)).toEqual(["credit-terms", "discounts", "returns"]);
      expect(docs.every(d => d.passages.length === 5)).toBe(true);
    }
  });
});

describe("embeddings", () => {
  it("the test embedder is deterministic, 1,024 numbers long and unit length", () => {
    const a = testVector("Can I give a new customer 15% off?");
    expect(a).toHaveLength(DIMENSIONS);
    expect(Math.hypot(...a)).toBeCloseTo(1, 10);
    expect(testVector("Can I give a new customer 15% off?")).toEqual(a);
    expect(testVector("?")).toHaveLength(DIMENSIONS); // no words still gives a direction
  });

  it("fails loudly on the wrong number of vectors or dimensions", () => {
    expect(() => checkVectors([new Array(768).fill(0.1)], 1)).toThrow(EmbeddingError);
    expect(() => checkVectors([new Array(DIMENSIONS).fill(Number.NaN)], 1)).toThrow(EmbeddingError);
    expect(() => checkVectors([], 1)).toThrow(EmbeddingError);
    expect(checkVectors([new Array(DIMENSIONS).fill(0.1)], 1)).toHaveLength(1);
  });

  it("tests run with the offline test embedder, never the AI binding", () => {
    expect(embedderFor(env).model).toBe(TEST_MODEL);
  });
});

describe("the retrieval question set", () => {
  it("has twelve questions, six per company, one of which each company's policies don't answer", () => {
    const file = evalFile.parse(testEnv.TEST_EVAL);
    expect(file.questions).toHaveLength(12);
    for (const set of ["harbor", "peak"]) {
      const mine = file.questions.filter(q => q.policySet === set);
      expect(mine).toHaveLength(6);
      expect(mine.filter(q => q.expect === "abstain")).toHaveLength(1);
    }
  });

  it("meets the test embedder's baseline in evals/baseline.json", async () => {
    const embedder = testEmbedder();
    const baseline = testEnv.TEST_BASELINE[embedder.model];
    expect(baseline, "evals/baseline.json needs an entry for the test embedder").toBeDefined();
    const result = score(await rankQuestions(evalFile.parse(testEnv.TEST_EVAL), testEnv.TEST_POLICIES, embedder), embedder.threshold);
    expect(result.foundInTop3).toBeGreaterThanOrEqual(baseline!.foundInTop3);
    expect(result.correctAbstentions).toBeGreaterThanOrEqual(baseline!.correctAbstentions);
  });
});

describe("search tools: contracts", () => {
  it("lists the search tools as read-only and add_policy_document as destructive, with no company input", async () => {
    const tools = (await mcp("tools/list")).result?.tools as { name: string; annotations: Record<string, boolean>; inputSchema: { properties: Record<string, unknown> } }[];
    const byName = Object.fromEntries(tools.map(t => [t.name, t]));
    for (const name of ["search_sales_policy", "find_products"]) {
      expect(byName[name]?.annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false });
    }
    expect(byName.add_policy_document?.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: true, idempotentHint: true });
    expect(Object.keys(byName.search_sales_policy!.inputSchema.properties)).toEqual(["question"]);
    expect(Object.keys(byName.add_policy_document!.inputSchema.properties).sort()).toEqual(["documentId", "text", "title"]);
  });

  it("returns a safe, recoverable error when the database is unreachable", async () => {
    const user = await signUp("SearchNoDb");
    const reply = await callAs(user, "search_sales_policy", { question: "Can I give a new customer 15% off?" });
    expect(reply.isError).toBe(true);
    expect(reply.content[0]?.text).toContain("Policy search is unavailable");
    expect(reply.content[0]?.text).toContain("don't answer from memory");
    expect(JSON.stringify(reply)).not.toMatch(/postgres(ql)?:\/\//);
  });

  it("refuses add_policy_document for a member, and too-large or rule-less documents for an admin", async () => {
    const admin = await signUp("PolicyAdmin");
    const account = await signUp("PolicyMember");
    // Join the admin's company as a plain member (as an accepted invitation does).
    await env.AUTH_DB.prepare("INSERT INTO member (id, organizationId, userId, role, createdAt) VALUES (?1, ?2, ?3, 'member', ?4)")
      .bind(crypto.randomUUID(), admin.orgId, account.userId, Date.now()).run();
    const member: TestUser = { ...account, orgId: admin.orgId, token: await signToken({ sub: account.userId, org_id: admin.orgId }) };
    const doc = { documentId: "returns", title: "Returns", text: "1. Anything goes." };
    const refused = await callAs(member, "add_policy_document", doc);
    expect(refused.isError).toBe(true);
    expect(refused.content[0]?.text).toContain("Only company admins");

    const noRules = await callAs(admin, "add_policy_document", { ...doc, text: "No numbered rules here." });
    expect(noRules.isError).toBe(true);
    expect(noRules.content[0]?.text).toContain("No numbered rules");
    // Over the schema's 20,000 characters: refused before anything runs.
    const tooBig = await mcp("tools/call", { name: "add_policy_document", arguments: { ...doc, text: "1. x\n".repeat(5000) } });
    expect(tooBig.error ?? tooBig.result?.isError).toBeTruthy();
  });
});
