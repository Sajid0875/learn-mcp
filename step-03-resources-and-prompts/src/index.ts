import { createMcpHandler } from "agents/mcp/server";
import { createServer } from "./server";

// Created once, when the Worker starts. The handler itself holds no request
// data: for every request it calls createServer() to build a fresh McpServer.
// Each server gets the handler's notifier, so create_note and delete_note can
// send notifications/resources/list_changed. The notifier publishes on an
// in-memory bus inside this Worker copy (isolate), so it reaches only clients
// with a subscriptions/listen stream open on this same copy, never a listener
// on another copy. On the deployed Worker it was delivered in every live probe
// (2026-12-07); the local test runtime blocks the same cross-request write
// ("Cannot perform I/O on behalf of a different request"). Either way the
// tool succeeds. Reliable delivery across copies is step 15 (Events).
const mcpHandler = createMcpHandler(() => createServer(mcpHandler.notify), { route: "/mcp" });

export default {
  async fetch(request, env, ctx): Promise<Response> {
    const url = new URL(request.url);

    // The handler's `route` option makes it answer only /mcp; checking here as well
    // lets this Worker serve its own responses for every other path.
    if (url.pathname === "/mcp") {
      return mcpHandler(request, env, ctx);
    }

    if (url.pathname === "/") {
      return new Response("Stockroom MCP server. Connect your MCP client to /mcp.\n", {
        headers: { "content-type": "text/plain; charset=utf-8" },
      });
    }

    return new Response("Not found\n", { status: 404 });
  },
} satisfies ExportedHandler<Env>;
