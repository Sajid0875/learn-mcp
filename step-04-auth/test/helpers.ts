import { env, exports } from "cloudflare:workers";
import { expect } from "vitest";
import { createAuth } from "../src/auth";

// The tests talk to the Worker at this local URL (BETTER_AUTH_URL in vitest.config.ts).
export const BASE = "http://localhost:8787";
export const RESOURCE = `${BASE}/mcp`;
export const ISSUER = `${BASE}/api/auth`;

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

export type TestUser = { email: string; token: string; userId: string; orgId: string };

let nextId = 1;

// Builds the JSON-RPC request the handler expects, with the per-request
// envelope and (when given) the user's bearer token.
export function mcpRequest(
  method: string,
  params: Record<string, unknown> = {},
  options: { token?: string; origin?: string; signal?: AbortSignal } = {},
): Request {
  const headers: Record<string, string> = {
    "content-type": "application/json",
    accept: "application/json, text/event-stream",
    "mcp-protocol-version": PROTOCOL_VERSION,
    "mcp-method": method,
    // Real clients always send Host; the MCP handler checks it on localhost.
    host: new URL(BASE).host,
  };
  if (typeof params.name === "string") headers["mcp-name"] = params.name;
  if (typeof params.uri === "string") headers["mcp-name"] = params.uri;
  if (options.token) headers.authorization = `Bearer ${options.token}`;
  if (options.origin) headers.origin = options.origin;

  return new Request(RESOURCE, {
    method: "POST",
    headers,
    ...(options.signal ? { signal: options.signal } : {}),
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

export async function mcpAs(user: TestUser, method: string, params: Record<string, unknown> = {}): Promise<RpcReply> {
  const response = await exports.default.fetch(mcpRequest(method, params, { token: user.token }));
  expect(response.status).toBe(200);
  return (await response.json()) as RpcReply;
}

export const callAs = async (user: TestUser, name: string, args: Record<string, unknown>) =>
  (await mcpAs(user, "tools/call", { name, arguments: args })).result as ToolResult;

// ---- Signing in through the real OAuth flow -------------------------------

export const worker = (input: string, init?: RequestInit) => exports.default.fetch(new Request(new URL(input, BASE), init));

function base64url(bytes: ArrayBuffer | Uint8Array): string {
  const array = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  return btoa(String.fromCharCode(...array)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function decodeClaims(token: string): Record<string, unknown> {
  const payload = token.split(".")[1] ?? "";
  return JSON.parse(atob(payload.replace(/-/g, "+").replace(/_/g, "/")));
}

function cookieHeader(response: Response): string {
  return response.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");
}

// Same steps Claude or ChatGPT take, using the Dynamic Client Registration
// fallback (a CIMD client_id needs a real https URL to fetch):
// register → sign up → authorize → consent → exchange the code for a token.
const REDIRECT_URI = "http://127.0.0.1:9999/callback";
let clientIdPromise: Promise<string> | undefined;

export async function testClientId(): Promise<string> {
  clientIdPromise ??= (async () => {
    const response = await worker("/api/auth/oauth2/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        client_name: "vitest",
        redirect_uris: [REDIRECT_URI],
        token_endpoint_auth_method: "none",
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
      }),
    });
    const body = (await response.json()) as { client_id?: string };
    expect(response.status, JSON.stringify(body)).toBeLessThan(300);
    return body.client_id as string;
  })();
  return clientIdPromise;
}

// Better Auth rate-limits sign-ups per IP (counted in D1). Each test user
// comes from its own made-up IP, like separate people on separate networks.
const randomIp = () => `10.${Array.from(crypto.getRandomValues(new Uint8Array(3))).join(".")}`;

export type Account = { name: string; email: string; ip: string; cookie: string };

// Step 1: create an account on the sign-in page's API (a session cookie back).
export async function createAccount(name: string, email = `${name.toLowerCase()}-${crypto.randomUUID()}@example.test`): Promise<Account> {
  const ip = randomIp();
  const response = await worker("/api/auth/sign-up/email", {
    method: "POST",
    headers: { "content-type": "application/json", origin: BASE, "cf-connecting-ip": ip },
    body: JSON.stringify({ name, email, password: "correct-horse-battery" }),
  });
  expect(response.status, await response.clone().text()).toBe(200);
  return { name, email, ip, cookie: cookieHeader(response) };
}

// Step 2: connect an app, as Claude or ChatGPT would: authorize → consent →
// exchange the code for an access token.
export async function connect(account: Account): Promise<TestUser> {
  const { cookie, ip } = account;
  const clientId = await testClientId();
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = base64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
  const authorize = new URL("/api/auth/oauth2/authorize", BASE);
  authorize.search = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: REDIRECT_URI,
    scope: "openid profile email offline_access",
    state: "test-state",
    code_challenge: challenge,
    code_challenge_method: "S256",
    resource: RESOURCE,
  }).toString();
  const authorizeResponse = await worker(authorize.href, { headers: { cookie, "cf-connecting-ip": ip }, redirect: "manual" });
  const consentUrl = new URL(authorizeResponse.headers.get("location") ?? "", BASE);
  expect(consentUrl.pathname, `authorize answered ${authorizeResponse.status}`).toBe("/consent");

  // What the consent page's script sends when the user clicks Allow.
  const consentResponse = await worker("/api/auth/oauth2/consent", {
    method: "POST",
    headers: { "content-type": "application/json", cookie, origin: BASE, "cf-connecting-ip": ip },
    body: JSON.stringify({ accept: true, oauth_query: signedQueryOf(consentUrl) }),
  });
  const consent = (await consentResponse.json()) as { url?: string };
  const code = new URL(consent.url ?? "", BASE).searchParams.get("code");
  expect(code, JSON.stringify(consent)).toBeTruthy();

  const tokenResponse = await worker("/api/auth/oauth2/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", "cf-connecting-ip": ip },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code: code as string,
      redirect_uri: REDIRECT_URI,
      client_id: clientId,
      code_verifier: verifier,
      resource: RESOURCE,
    }),
  });
  const tokens = (await tokenResponse.json()) as { access_token?: string };
  expect(tokens.access_token, JSON.stringify(tokens)).toBeTruthy();
  const claims = decodeClaims(tokens.access_token as string);
  return { email: account.email, token: tokens.access_token as string, userId: claims.sub as string, orgId: claims.org_id as string };
}

// The signed part of a Better Auth redirect URL (what its pages send back).
export function signedQueryOf(url: URL): string {
  const signed = new URLSearchParams();
  const names = new Set(url.searchParams.getAll("ba_param"));
  for (const [key, value] of url.searchParams) {
    if (key === "sig" || key === "ba_param" || names.has(key)) signed.append(key, value);
  }
  return signed.toString();
}

export const signUp = async (name: string): Promise<TestUser> => connect(await createAccount(name));

// Signs a token with the server's own key but any claims we like, to test
// the refusals (wrong audience, expired, no company...) and to connect a user
// to a company other than their personal one.
export async function signToken(payload: Record<string, unknown>): Promise<string> {
  const auth = createAuth({ baseURL: env.BETTER_AUTH_URL, secret: env.BETTER_AUTH_SECRET, database: env.AUTH_DB });
  const now = Math.floor(Date.now() / 1000);
  const azp = await testClientId(); // a real registered client, as /mcp requires
  const { token } = await auth.api.signJWT({
    body: { payload: { iss: ISSUER, aud: RESOURCE, azp, scope: "openid", iat: now, exp: now + 600, ...payload } },
  });
  return token;
}

// ---- The default user, for tests that are about notes, not about auth -----

let defaultUser: Promise<TestUser> | undefined;
export const alice = () => (defaultUser ??= signUp("Alice"));

export async function mcp(method: string, params: Record<string, unknown> = {}): Promise<RpcReply> {
  return mcpAs(await alice(), method, params);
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
