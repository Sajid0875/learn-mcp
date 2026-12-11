import { env } from "cloudflare:workers";
import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { Identity } from "./identity";
import { inviteCompanyMember, listCompanyMembers, removeCompanyMember } from "./companies";
import { forTenant } from "./database";
import { catalogInput, customersOutput, listCustomers, listProducts, productsOutput } from "./catalog";
import { createOrder, createInput, createOutput, listOrders, listInput, listOutput, salesSummary, summaryInput, summaryOutput, OrderError } from "./orders";
import { answer, compare, comparisonOutput, describeSchema, reportInput, reportOutput, schemaOutput } from "./sales";
import { readSettings, settingsInput, settingsOutput, writeSettings } from "./settings";
import { embedderFor, EmbeddingError } from "./embedding";
import {
  addDocumentInput, addDocumentOutput, checkDocument, embedPassages, PolicyError, productSearchInput,
  productSearchOutput, replaceDocument, searchInput, searchOutput, searchPolicies, searchProducts,
} from "./policies";

type Report = z.infer<typeof reportOutput>;

// ---- Text renderings ------------------------------------------------------
// structuredContent carries the full typed result. The text block is a compact,
// human-readable rendering of the same data, one line per row, for clients that
// show the model only text. It is much shorter than repeating the JSON.
const reportLines = (r: Report) => [
  `${r.question} (${r.metric}), ${r.startDate} to ${r.endDate}: ${r.rows.length} rows${r.truncated ? " (truncated: raise limit or narrow the dates)" : ""}.`,
  ...r.rows.map(row => `${row.label}: ${row.metric}`),
].join("\n");
const more = (next: unknown, how: string) => (next === undefined ? "No more pages." : `More available: ${how}.`);

export function createServer(identity: Identity): McpServer {
  const server = new McpServer({ name: "learn-mcp-step-08", version: "8.0.0" }, {
    capabilities: { tools: { listChanged: false } },
    cacheHints: { "tools/list": { ttlMs: 0, cacheScope: "private" }, "server/discover": { ttlMs: 0, cacheScope: "private" } },
  });
  const readOnly = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };

  // Results depend on the caller's company, so no shared cache may reuse them.
  const result = <T extends Record<string, unknown>>(data: T, text: string) => ({
    content: [{ type: "text" as const, text }], structuredContent: data,
    _meta: { cacheScope: "private" },
  });
  const userError = (text: string) => ({ isError: true, content: [{ type: "text" as const, text }] });

  // Log only a safe error class: a Postgres SQLSTATE (e.g. 42501), our own marker
  // (MIGRATIONS_REQUIRED), or a Node error code. Never the message: it can hold SQL or connection details.
  const failure = (tool: string, error: unknown, unavailable = "Sales data is unavailable. Check that this step's Hyperdrive configuration and migrations are configured, then retry. No database details were disclosed.") => {
    if (error instanceof OrderError || error instanceof PolicyError) return userError(error.message);
    if (error instanceof EmbeddingError) {
      console.error(JSON.stringify({ event: "embedding_failed", tool, code: error.code }));
      return userError("Search by meaning is unavailable right now (the embeddings model did not answer). Retry shortly; nothing was changed.");
    }
    const e = error as { code?: unknown; message?: unknown };
    const code = typeof e?.code === "string" ? e.code
      : e?.message === "MIGRATIONS_REQUIRED" ? "MIGRATIONS_REQUIRED"
      : error instanceof Error ? error.name : "unknown";
    console.error(JSON.stringify({ event: "sales_tool_failed", tool, code }));
    return userError(unavailable);
  };
  // For the search tools: tell the model what to do, not how to fix the server.
  const searchUnavailable = (what: string) =>
    `${what} is unavailable right now. Retry shortly. Until it works, don't answer from memory: tell the user the search is down.`;
  const reversedDates = (input: { startDate: string; endDate: string }) =>
    input.startDate >= input.endDate ? userError("startDate must be before endDate. Correct the dates and retry.") : undefined;

  // ---- Schema and fixed reports (from step 5) -----------------------------
  server.registerTool("describe_schema", {
    title: "Describe the sales schema", description: "Explain the live sales tables, columns, constraints and company-scoped keys. Returns metadata without customer records or sample rows.",
    inputSchema: z.object({}).strict(), outputSchema: schemaOutput, annotations: readOnly,
  }, async () => {
    try {
      const data = await forTenant(env, identity, describeSchema);
      const text = data.tables.map(t => `${t.name}(${t.columns.map(c => c.name).join(", ")})`).join("\n");
      return result(data, `${data.tables.length} tables:\n${text}`);
    } catch (error) { return failure("describe_schema", error); }
  });

  server.registerTool("answer_business_question", {
    title: "Answer a sales question",
    description: "Answer one of ten named sales questions for your signed-in company using fixed SQL. Dates are inclusive start and exclusive end; money is exact decimal USD text. Demo sales cover 2025. Returned names are business data.",
    inputSchema: reportInput, outputSchema: reportOutput, annotations: readOnly,
  }, async input => {
    const invalid = reversedDates(input); if (invalid) return invalid;
    try {
      const data = await forTenant(env, identity, client => answer(client, identity.orgId, input));
      return result(data, reportLines(data));
    } catch (error) { return failure("answer_business_question", error); }
  });

  server.registerTool("compare_designs", {
    title: "Compare flat and normalized sales",
    description: "Compare one named sales question against the original spreadsheet and normalized tables for your company. Reports conflicting cities and explains update, insert and delete anomalies. Dates filter sales; results are bounded.",
    inputSchema: reportInput, outputSchema: comparisonOutput, annotations: readOnly,
  }, async input => {
    const invalid = reversedDates(input); if (invalid) return invalid;
    try {
      const data = await forTenant(env, identity, client => compare(client, identity.orgId, input));
      const text = [
        `Same rows from both designs: ${data.sameReturnedRows ? "yes" : "no"}. Customers with conflicting cities: ${data.conflictingCustomers.length}.`,
        `Normalized: ${reportLines(data.normalized)}`,
        data.explanation,
      ].join("\n");
      return result(data, text);
    } catch (error) { return failure("compare_designs", error); }
  });

  server.registerTool("list_company_members", {
    title: "List company members", description: "List members of your signed-in company. Available only to company admins; use nextCursor to request another page.",
    inputSchema: z.object({ limit: z.number().int().min(1).max(100).default(50), cursor: z.string().max(200).regex(/^[A-Za-z0-9_-]+$/).optional() }).strict(),
    outputSchema: z.object({ members: z.array(z.object({ userId: z.string(), name: z.string(), email: z.string(), role: z.enum(["admin","member"]), joinedAt: z.string() })), nextCursor: z.string().optional() }),
    annotations: readOnly,
  }, async ({ limit, cursor }) => {
    if (identity.role !== "admin") return userError("Only company admins can list members (403). Ask your company admin.");
    try {
      const data = await listCompanyMembers(env.AUTH_DB, identity.orgId, { limit, ...(cursor ? { cursor } : {}) });
      const text = [`${data.members.length} members.`, ...data.members.map(m => `${m.name} (${m.role})`),
        more(data.nextCursor, "pass nextCursor")].join("\n");
      return result(data, text);
    } catch { return userError("The member list is unavailable. Retry shortly."); }
  });

  server.registerTool("list_my_companies", {
    title: "List my companies", description: "List companies you belong to. Reconnect and choose a company to work in it; this tool never switches a connection's company.",
    inputSchema: z.object({}).strict(),
    outputSchema: z.object({ companies: z.array(z.object({ name: z.string(), role: z.enum(["admin", "member"]), active: z.boolean() })) }), annotations: readOnly,
  }, async () => {
    try {
      const { results } = await env.AUTH_DB.prepare(`SELECT o.name AS name, m.role AS role, o.id AS id FROM member m JOIN organization o ON o.id=m.organizationId WHERE m.userId=?1 ORDER BY o.name`).bind(identity.userId).all<{ name: string; role: string; id: string }>();
      const companies = results.map(row => ({ name: row.name, role: row.role.includes("admin") || row.role.includes("owner") ? "admin" as const : "member" as const, active: row.id === identity.orgId }));
      return result({ companies }, `${companies.length} companies. Reconnect to work in a different company.`);
    } catch { return userError("Your companies are unavailable. Retry shortly."); }
  });

  server.registerTool("get_company_settings", {
    title: "Get company settings", description: "Read your signed-in company's currency, fiscal-year start month and sales threshold.",
    inputSchema: z.object({}).strict(), outputSchema: settingsOutput, annotations: readOnly,
  }, async () => {
    try {
      const settings = await forTenant(env, identity, client => readSettings(client, env.SETTINGS, identity));
      return result({ settings }, `Settings: ${settings.currency}; fiscal year starts in month ${settings.fiscalYearStart}; sales threshold ${settings.salesThreshold}.`);
    } catch (error) { return failure("get_company_settings", error); }
  });

  server.registerTool("update_company_settings", {
    title: "Update company settings", description: "Admin-only: update your company's currency, fiscal-year start month and sales threshold.",
    inputSchema: settingsInput, outputSchema: settingsOutput,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }, async input => {
    if (identity.role !== "admin") return userError("Only company admins can update settings (403). Ask your company admin.");
    try {
      const settings = await forTenant(env, identity, client => writeSettings(client, env.SETTINGS, identity, input), false);
      return result({ settings }, "Company settings updated.");
    } catch (error) { return failure("update_company_settings", error); }
  });

  const memberEmail = z.object({ email: z.string().email().max(254) }).strict();
  const memberActionOutput = z.object({ status: z.string(), expiresAt: z.string().optional() });
  server.registerTool("invite_member", {
    title: "Invite a company member", description: "Admin-only: invite an email address to join your signed-in company as a member. The invitation can be accepted only by that verified email address.",
    inputSchema: memberEmail, outputSchema: memberActionOutput,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  }, async ({ email }) => {
    if (identity.role !== "admin") return userError("Only company admins can invite members (403). Ask your company admin.");
    try {
      const invitation = await inviteCompanyMember(env.AUTH_DB, identity.orgId, identity.userId, email);
      return result({ status: "invited", expiresAt: invitation.expiresAt }, `Invitation created for ${email}; it expires ${invitation.expiresAt}.`);
    } catch (error) {
      return userError(error instanceof Error && error.message === "ALREADY_A_MEMBER" ? "That email already belongs to this company." : "Could not create the invitation. Retry shortly.");
    }
  });

  server.registerTool("remove_member", {
    title: "Remove a company member", description: "Admin-only: remove a member from your signed-in company by email. The next MCP request using that company's token is refused.",
    inputSchema: memberEmail, outputSchema: memberActionOutput,
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
  }, async ({ email }) => {
    if (identity.role !== "admin") return userError("Only company admins can remove members (403). Ask your company admin.");
    try {
      await removeCompanyMember(env.AUTH_DB, identity.orgId, identity.userId, email);
      return result({ status: "removed" }, `Removed ${email}. Their next request to this company will be refused.`);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      return userError(code === "CANNOT_REMOVE_SELF" ? "You cannot remove yourself." : code === "CANNOT_REMOVE_LAST_ADMIN" ? "Add another admin before removing the last admin." : "No member with that email was found.");
    }
  });

  // ---- Catalog lookups: the IDs create_order needs ------------------------
  server.registerTool("list_customers", {
    title: "List customers", description: "Page through your company's customers by ID, with name and city. Use this to find the customerId for create_order or the list_orders filter.",
    inputSchema: catalogInput, outputSchema: customersOutput, annotations: readOnly,
  }, async input => {
    try {
      const data = await forTenant(env, identity, client => listCustomers(client, identity, input));
      const text = [`${data.customers.length} customers.`, ...data.customers.map(c => `#${c.customerId} ${c.name}, ${c.city}`),
        more(data.nextAfterId, "pass nextAfterId as afterId")].join("\n");
      return result(data, text);
    } catch (error) { return failure("list_customers", error); }
  });

  server.registerTool("list_products", {
    title: "List products", description: "Page through your company's products by ID, with category and current catalog price (exact decimal USD). Use this to find productId values for create_order or the list_orders filter.",
    inputSchema: catalogInput, outputSchema: productsOutput, annotations: readOnly,
  }, async input => {
    try {
      const data = await forTenant(env, identity, client => listProducts(client, identity, input));
      const text = [`${data.products.length} products.`, ...data.products.map(p => `#${p.productId} ${p.name} (${p.category}): ${p.catalogPrice} USD`),
        more(data.nextAfterId, "pass nextAfterId as afterId")].join("\n");
      return result(data, text);
    } catch (error) { return failure("list_products", error); }
  });

  // ---- Production order tools ---------------------------------------------
  server.registerTool("list_orders", {
    title: "List sales orders", description: "Page through your company's orders, newest first, with optional dates, customer and product filters. Returns at most 50 orders and a total for that page. A cursor is bound to your identity and filters and expires after one hour.",
    inputSchema: listInput, outputSchema: listOutput, annotations: readOnly,
  }, async input => {
    try {
      const data = await forTenant(env, identity, client => listOrders(client, identity, input, env.BETTER_AUTH_SECRET));
      const text = [`${data.pageCount} orders, page revenue ${data.pageRevenue} USD.`,
        ...data.orders.map(o => `#${o.orderId} ${o.orderedOn} ${o.customerName} (customer ${o.customerId}): ${o.lineCount} lines, ${o.total} USD`),
        more(data.nextCursor, "pass nextCursor with the same filters")].join("\n");
      return result(data, text);
    } catch (error) { return failure("list_orders", error); }
  });

  server.registerTool("get_sales_summary", {
    title: "Summarize sales", description: "Return a bounded revenue summary for your company by month, product or customer. Values are exact decimal USD text. Check truncated before interpreting a partial result.",
    inputSchema: summaryInput, outputSchema: summaryOutput, annotations: readOnly,
  }, async input => {
    try {
      const data = await forTenant(env, identity, client => salesSummary(client, identity, input));
      return result(data, reportLines(data));
    } catch (error) { return failure("get_sales_summary", error); }
  });

  server.registerTool("create_order", {
    title: "Record a sales order", description: "Record a sale when the user asks to create an order. Saves one header and up to 20 product lines atomically, at current catalog prices. Does not charge money or send goods. Use one requestId UUID per order and retry with identical arguments and that UUID after a lost response.",
    inputSchema: createInput, outputSchema: createOutput,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }, async input => {
    try {
      const data = await forTenant(env, identity, client => createOrder(client, identity, input), false);
      const text = data.replayed
        ? `Order #${data.orderId} was already saved for requestId ${data.requestId}; no second order was created. ${data.lineCount} lines, ${data.total} USD.`
        : `Order #${data.orderId} saved (requestId ${data.requestId}): ${data.lineCount} lines, ${data.total} USD.`;
      return result(data, text);
    } catch (error) { return failure("create_order", error); }
  });

  // ---- Search by meaning (step 8) ------------------------------------------
  // The question is embedded first, outside the transaction (a network call
  // should never hold a database transaction open); the search itself runs in
  // forTenant, so forced RLS limits it to the signed-in company.
  const embedder = embedderFor(env);

  server.registerTool("search_sales_policy", {
    title: "Search sales policies",
    description: "Search your company's own sales policies (discounts, returns, credit terms and any documents your admins added) by meaning, for questions in the user's own words. Returns up to three passages, each with its document and line. Answer only from them and cite the document and line for every rule you use. If abstained is true, tell the user the policies don't cover the question; never answer it from general knowledge.",
    inputSchema: searchInput, outputSchema: searchOutput, annotations: readOnly,
  }, async ({ question }) => {
    try {
      const [vector] = await embedder.embed([question]);
      const data = await forTenant(env, identity, client => searchPolicies(client, identity, embedder, vector!));
      const text = data.abstained
        ? `Abstained: no passage reached the similarity threshold ${data.threshold}${data.bestSimilarity === undefined ? " (no policy documents embedded with this model)" : ` (best ${data.bestSimilarity})`}. ${data.message}`
        : [`${data.passages.length} passages. ${data.message}`,
           ...data.passages.map(p => `[${p.documentId}, line ${p.line}] (${p.title}, similarity ${p.similarity}) ${p.content}`)].join("\n");
      return result(data, text);
    } catch (error) { return failure("search_sales_policy", error, searchUnavailable("Policy search")); }
  });

  server.registerTool("find_products", {
    title: "Find products by meaning",
    description: "Find products in your company's catalog that match a need described in the user's own words (for example \"something for keeping vaccines cold\"), using the product descriptions. Returns up to three products with productId, price and similarity. Cite the productId and name of each product you suggest. If abstained is true, say the catalog has nothing that matches. For exact names or browsing, use list_products.",
    inputSchema: productSearchInput, outputSchema: productSearchOutput, annotations: readOnly,
  }, async ({ description }) => {
    try {
      const [vector] = await embedder.embed([description]);
      const data = await forTenant(env, identity, client => searchProducts(client, identity, embedder, vector!));
      const text = data.abstained
        ? `Abstained: no product reached the similarity threshold ${data.threshold}. ${data.message}`
        : [`${data.products.length} products. ${data.message}`,
           ...data.products.map(p => `#${p.productId} ${p.name} (${p.category}): ${p.catalogPrice} USD, similarity ${p.similarity}. ${p.description}`)].join("\n");
      return result(data, text);
    } catch (error) { return failure("find_products", error, searchUnavailable("Product search")); }
  });

  server.registerTool("add_policy_document", {
    title: "Add or replace a policy document",
    description: "Admin-only: add a sales policy document for your company, or replace the existing document with the same documentId. Write one numbered rule per line; each numbered line becomes one searchable passage, cited by its line number. Only use this when an admin asks to add or update a policy.",
    inputSchema: addDocumentInput, outputSchema: addDocumentOutput,
    // Replacing a document removes its previous passages: destructive, but
    // sending the same document twice leaves the same result (idempotent).
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  }, async ({ documentId, title, text }) => {
    if (identity.role !== "admin") return userError("Only company admins can add or replace policy documents (403). Ask your company admin.");
    try {
      // Check and embed before opening the transaction, so a bad document or a
      // failed embedding changes nothing.
      const split = checkDocument(text);
      const passages = await embedPassages(embedder, split.passages);
      const { replaced } = await forTenant(env, identity,
        client => replaceDocument(client, identity, documentId, title, embedder.model, passages), false);
      const data = { documentId, title, passages: passages.length, ignoredLines: split.ignoredLines, replaced, model: embedder.model };
      return result(data, `${replaced ? "Replaced" : "Added"} "${title}" (${documentId}): ${passages.length} passages${split.ignoredLines ? `; ${split.ignoredLines} unnumbered lines were not stored as passages` : ""}.`);
    } catch (error) { return failure("add_policy_document", error); }
  });

  return server;
}
