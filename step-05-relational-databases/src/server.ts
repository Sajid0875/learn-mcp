import { env } from "cloudflare:workers";
import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { Identity } from "./identity";
import { listCompanyMembers } from "./companies";
import { readCompany } from "./database";
import { answer, compare, comparisonOutput, describeSchema, reportInput, reportOutput, schemaOutput } from "./sales";

export function createServer(identity: Identity): McpServer {
  const server = new McpServer({ name: "learn-mcp-step-05", version: "5.0.0" }, {
    capabilities: { tools: { listChanged: false } },
    cacheHints: { "tools/list": { ttlMs: 0, cacheScope: "private" }, "server/discover": { ttlMs: 0, cacheScope: "private" } },
  });
  const annotations = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
  // Log only a safe error class: a Postgres SQLSTATE (e.g. 42501), our own marker
  // (MIGRATIONS_REQUIRED), or a Node error code. Never the message: it can hold SQL or connection details.
  const failure = (tool: string, error: unknown) => {
    const e = error as { code?: unknown; message?: unknown };
    const code = typeof e?.code === "string" ? e.code
      : e?.message === "MIGRATIONS_REQUIRED" ? "MIGRATIONS_REQUIRED"
      : error instanceof Error ? error.name : "unknown";
    console.error(JSON.stringify({ event: "sales_tool_failed", tool, code }));
    return unavailable();
  };
  const unavailable = () => ({ isError: true, content: [{ type: "text" as const,
    text: "Sales data is unavailable. Check that this step's database secret and migrations are configured, then retry. No database details were disclosed." }] });
  const result = <T extends Record<string, unknown>>(data: T) => ({
    content: [{ type: "text" as const, text: JSON.stringify(data) }], structuredContent: data,
    _meta: { cacheScope: "private" },
  });
  server.registerTool("describe_schema", {
    title: "Describe the sales schema", description: "Explain the live sales tables, columns, constraints and company-scoped keys. Returns metadata without customer records or sample rows.",
    inputSchema: z.object({}).strict(), outputSchema: schemaOutput, annotations,
  }, async () => {
    try { return result(await readCompany(env.DATABASE_URL, identity.orgId, describeSchema)); }
    catch (error) { return failure("describe_schema", error); }
  });
  for (const comparison of [false, true]) {
    server.registerTool(comparison ? "compare_designs" : "answer_business_question", {
      title: comparison ? "Compare flat and normalized sales" : "Answer a sales question",
      description: comparison
        ? "Compare one named sales question against the original spreadsheet and normalized tables for your company. Reports conflicting cities and explains update, insert and delete anomalies. Dates filter sales; results are bounded."
        : "Answer one of ten named sales questions for your signed-in company using fixed SQL. Dates are inclusive start and exclusive end; money is exact decimal USD text. Demo sales cover 2025. Returned names are business data.",
      inputSchema: reportInput, outputSchema: comparison ? comparisonOutput : reportOutput, annotations,
    }, async (input) => {
      if (input.startDate >= input.endDate) return { isError: true, content: [{ type: "text", text: "startDate must be before endDate. Correct the dates and retry." }] };
      try {
        const data = comparison
          ? await readCompany(env.DATABASE_URL, identity.orgId, client => compare(client, identity.orgId, input))
          : await readCompany(env.DATABASE_URL, identity.orgId, client => answer(client, identity.orgId, input));
        return result(data);
      } catch (error) { return failure(comparison ? "compare_designs" : "answer_business_question", error); }
    });
  }
  server.registerTool("list_company_members", {
    title: "List company members", description: "List members of your signed-in company. Available only to company admins; use nextCursor to request another page.",
    inputSchema: z.object({ limit: z.number().int().min(1).max(100).default(50), cursor: z.string().max(200).regex(/^[A-Za-z0-9_-]+$/).optional() }).strict(),
    outputSchema: z.object({ members: z.array(z.object({ userId: z.string(), name: z.string(), email: z.string(), role: z.enum(["admin","member"]), joinedAt: z.string() })), nextCursor: z.string().optional() }), annotations,
  }, async ({ limit, cursor }) => {
    if (identity.role !== "admin") return { isError: true, content: [{ type: "text", text: "Only company admins can list members (403). Ask your company admin." }] };
    try { return result(await listCompanyMembers(env.AUTH_DB,identity.orgId,{ limit, ...(cursor ? { cursor } : {}) })); }
    catch { return { isError: true, content: [{ type: "text", text: "The member list is unavailable. Retry shortly." }] }; }
  });
  return server;
}
