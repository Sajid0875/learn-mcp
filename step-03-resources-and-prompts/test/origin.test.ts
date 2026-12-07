import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

// A tools/list request in the 2026-07-28 shape, optionally with a browser Origin.
function toolsList(origin?: string): Request {
  return new Request("http://example.com/mcp", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      "mcp-protocol-version": "2026-07-28",
      "mcp-method": "tools/list",
      ...(origin ? { origin } : {}),
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/list",
      params: {
        _meta: {
          "io.modelcontextprotocol/protocolVersion": "2026-07-28",
          "io.modelcontextprotocol/clientCapabilities": {},
          "io.modelcontextprotocol/clientInfo": { name: "vitest", version: "1.0.0" },
        },
      },
    }),
  });
}

describe("browser Origin allowlist", () => {
  it("accepts requests with no Origin (server-to-server clients such as Claude)", async () => {
    expect((await exports.default.fetch(toolsList())).status).toBe(200);
  });

  it("accepts ChatGPT's and localhost's Origins", async () => {
    for (const origin of ["https://chatgpt.com", "https://chat.openai.com", "http://localhost:6274"]) {
      expect((await exports.default.fetch(toolsList(origin))).status, origin).toBe(200);
    }
  });

  it("still refuses any other website's Origin", async () => {
    const response = await exports.default.fetch(toolsList("https://evil.example"));
    expect(response.status).toBe(403);
    expect(await response.text()).toContain("Invalid Origin");
  });
});
