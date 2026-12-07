import { exports } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { alice, mcpRequest } from "./helpers";

// A signed-in tools/list request, optionally with a browser Origin. The
// Origin guard still runs after the token check, so a stolen token can't be
// used from a random website in someone's browser either.
let token = "";
beforeAll(async () => {
  token = (await alice()).token;
});
const toolsList = (origin?: string) => mcpRequest("tools/list", {}, { token, ...(origin ? { origin } : {}) });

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
