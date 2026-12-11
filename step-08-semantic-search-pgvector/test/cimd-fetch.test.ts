import { describe, expect, it } from "vitest";
import { checkMetadataUrl, createMetadataFetcher, MetadataFetchRefused } from "../src/cimd-fetch";

// The CIMD fetcher must never follow a redirect, but must let 304 through
// (Better Auth revalidates a cached document with If-None-Match).
const reply = (status: number, headers: Record<string, string> = {}) => async () =>
  new Response(status === 304 ? null : "{}", { status, headers });

const URL_OK = "https://chatgpt.com/oauth/client.json";

describe("CIMD metadata fetcher", () => {
  for (const status of [301, 302, 303, 307, 308]) {
    it(`refuses a ${status} redirect`, async () => {
      const fetcher = createMetadataFetcher(reply(status, { location: "https://evil.example/client.json" }));
      await expect(fetcher(URL_OK)).rejects.toBeInstanceOf(MetadataFetchRefused);
    });
  }

  it("lets 304 Not Modified through for revalidation", async () => {
    const fetcher = createMetadataFetcher(reply(304, { etag: '"v1"' }));
    expect((await fetcher(URL_OK, { headers: { "if-none-match": '"v1"' } })).status).toBe(304);
  });

  it("returns a normal 200 document", async () => {
    const fetcher = createMetadataFetcher(reply(200, { "content-type": "application/json" }));
    expect((await fetcher(URL_OK)).status).toBe(200);
  });

  it("asks fetch not to follow redirects itself", async () => {
    let seen: Request | undefined;
    const fetcher = createMetadataFetcher(async (input) => {
      seen = input as Request;
      return new Response("{}");
    });
    await fetcher(URL_OK, { redirect: "follow" });
    expect(seen?.redirect).toBe("manual");
  });

  it("keeps the plugin's If-None-Match header and timeout signal, from init or from a Request", async () => {
    const seen: Request[] = [];
    const fetcher = createMetadataFetcher(async (input) => {
      seen.push(input as Request);
      return new Response(null, { status: 304 });
    });
    const controller = new AbortController();
    await fetcher(URL_OK, { headers: { "if-none-match": '"v1"' }, signal: controller.signal });
    await fetcher(new Request(URL_OK, { headers: { "if-none-match": '"v2"' }, signal: controller.signal }));
    expect(seen.map((r) => r.headers.get("if-none-match"))).toEqual(['"v1"', '"v2"']);
    controller.abort();
    expect(seen.every((r) => r.signal.aborted && r.redirect === "manual")).toBe(true);
  });

  it.each([
    "http://chatgpt.com/oauth/client.json",
    "https://user:pass@chatgpt.com/client.json",
    "https://127.0.0.1/client.json",
    "https://[::1]/client.json",
    "https://localhost/client.json",
    "https://intranet/client.json",
    "https://chatgpt.com:8443/client.json",
    "not a url",
  ])("refuses %s before fetching", (url) => {
    expect(() => checkMetadataUrl(url)).toThrow(MetadataFetchRefused);
  });
});
