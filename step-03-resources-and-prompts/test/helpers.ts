import { env, exports } from "cloudflare:workers";
import { expect } from "vitest";

// A 2026-07-28 MCP request carries its protocol version, client capabilities
// and client info on every request (no handshake, no session).
export const PROTOCOL_VERSION = "2026-07-28";

export type ToolResult = {
  content: { type: string; text: string }[];
  structuredContent?: Record<string, any>; // any: the shape differs per tool; each test checks its own fields
  isError?: boolean;
};

export type RpcReply = {
  result?: ToolResult & Record<string, any>; // any: each method returns its own result shape
  error?: { code: number; message: string; data?: Record<string, unknown> };
};

let nextId = 1;

// Builds the JSON-RPC request the handler expects, with the per-request envelope.
export function mcpRequest(method: string, params: Record<string, unknown> = {}, signal?: AbortSignal): Request {
  const headers: Record<string, string> = {
    "content-type": "application/json",
    accept: "application/json, text/event-stream",
    "mcp-protocol-version": PROTOCOL_VERSION,
    "mcp-method": method,
  };
  if (typeof params.name === "string") headers["mcp-name"] = params.name;
  if (typeof params.uri === "string") headers["mcp-name"] = params.uri;

  return new Request("http://example.com/mcp", {
    method: "POST",
    headers,
    ...(signal ? { signal } : {}),
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: nextId++,
      method,
      params: {
        ...params,
        _meta: {
          "io.modelcontextprotocol/protocolVersion": PROTOCOL_VERSION,
          "io.modelcontextprotocol/clientCapabilities": {},
          "io.modelcontextprotocol/clientInfo": { name: "vitest", version: "1.0.0" },
        },
      },
    }),
  });
}

export async function mcp(method: string, params: Record<string, unknown> = {}): Promise<RpcReply> {
  const response = await exports.default.fetch(mcpRequest(method, params));
  expect(response.status).toBe(200);
  return (await response.json()) as RpcReply;
}

export const call = async (name: string, args: Record<string, unknown>) =>
  (await mcp("tools/call", { name, arguments: args })).result as ToolResult;

export const MISSING_ID = "00000000-0000-4000-8000-000000000000";

// Tests share one local KV namespace, so every test starts from an empty one.
export async function clearNotes(): Promise<void> {
  let cursor: string | undefined;
  do {
    const page = await env.NOTES.list(cursor ? { cursor } : {});
    await Promise.all(page.keys.map((key) => env.NOTES.delete(key.name)));
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor);
}
