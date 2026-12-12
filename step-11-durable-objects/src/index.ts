import { requireMcpAuth } from "@better-auth/mcp";
import { localhostAllowedOrigins } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { AUTH_BASE_PATH, createAuth, mcpResourceUrl } from "./auth";
import { companyForConsent, oauthClient } from "./companies";
import { identityFrom, resolveIdentity, toAuthInfo } from "./identity";
import { consentPage, signInPage } from "./pages";
import { createServer } from "./server";

// Step 11: the per-user Durable Object class must be exported from the
// Worker entrypoint so Cloudflare can instantiate it (bound as USER_STATE
// in wrangler.jsonc). The /mcp handler below stays stateless.
export { UserState } from "./user-state";

// Requests that carry a browser Origin header must come from one of these
// hostnames (a guard against web pages calling /mcp from a user's browser).
// Server-to-server clients like Claude and ChatGPT send no Origin. Never "*".
// Localhost stays allowed on the deployed Worker on purpose: the MCP
// Inspector runs on your own machine (http://localhost:6274) and is how you
// test the deployed /mcp. A web page can't use it without a valid token.
const allowedOriginHostnames = [...localhostAllowedOrigins(), "chatgpt.com", "chat.openai.com"];

// Created once, when the Worker starts; it holds no request data. For every
// request it calls the factory with that request's verified AuthInfo, and the
// factory builds a fresh McpServer for exactly that user and company.
const mcpHandler = createMcpHandler((ctx) => createServer(identityFrom(ctx.authInfo)), {
  route: "/mcp",
  allowedOriginHostnames,
});

// Public discovery and token endpoints are called by browser-based MCP
// clients (such as the MCP Inspector) from another origin. They need CORS,
// but never cookies, so "*" without credentials is safe here. The sign-in
// and consent endpoints are same-origin and get no CORS headers.
const PUBLIC_CORS_PATHS = [
  "/.well-known/",
  `${AUTH_BASE_PATH}/oauth2/token`,
  `${AUTH_BASE_PATH}/oauth2/register`,
  `${AUTH_BASE_PATH}/jwks`,
];
const isPublicCorsPath = (path: string) => PUBLIC_CORS_PATHS.some((p) => path.startsWith(p));

function withPublicCors(response: Response): Response {
  const headers = new Headers(response.headers);
  headers.set("access-control-allow-origin", "*");
  headers.set("access-control-allow-methods", "GET, POST, OPTIONS");
  headers.set("access-control-allow-headers", "authorization, content-type, mcp-protocol-version");
  headers.set("access-control-max-age", "86400");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

function jsonRpcError(status: number, message: string): Response {
  // A 503 is temporary, so tell the client when to try again.
  const headers = status === 503 ? { "retry-after": "5" } : undefined;
  return Response.json({ jsonrpc: "2.0", error: { code: -32000, message }, id: null }, { status, headers });
}

// Better Auth for this request (see auth.ts: built per request from env).
const authFor = (env: Env) => createAuth({ baseURL: env.BETTER_AUTH_URL, secret: env.BETTER_AUTH_SECRET, database: env.AUTH_DB });

export default {
  async fetch(request, workerEnv, ctx): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;

    // ---- The MCP endpoint: token first, then role, then tools ------------
    if (path === "/mcp") {
      // CORS preflight carries no token; the MCP handler answers it.
      if (request.method === "OPTIONS") return mcpHandler(request, workerEnv, ctx);

      const auth = authFor(workerEnv);
      const resource = mcpResourceUrl(workerEnv.BETTER_AUTH_URL);

      // requireMcpAuth checks the bearer token's signature (against this
      // server's own JWKS), issuer, audience (= this /mcp URL) and expiry, and
      // that it names a client (azp). resolveIdentity then checks that client
      // still exists and isn't disabled, and the user's membership and role.
      // With no token or a bad one it answers 401 with
      // WWW-Authenticate: Bearer resource_metadata="…/.well-known/oauth-protected-resource/mcp",
      // which is how Claude and ChatGPT discover where to sign in.
      const protectedMcp = requireMcpAuth(
        auth,
        async (verifiedRequest, claims) => {
          const result = await resolveIdentity(workerEnv.AUTH_DB, claims);
          if (!result.ok) return jsonRpcError(result.status, result.message);

          const token = verifiedRequest.headers.get("authorization")?.replace(/^(Bearer|DPoP)\s+/i, "") ?? "";
          return mcpHandler.fetch(verifiedRequest, { authInfo: toAuthInfo(token, claims, resource, result.identity) });
        },
        { resource },
      );
      return protectedMcp(request);
    }

    // ---- Sign-in and consent pages ---------------------------------------
    if (path === "/sign-in" && request.method === "GET") return signInPage();
    if (path === "/consent" && request.method === "GET") {
      // Filled in from D1: who is asking (the stored client, never the query
      // string's word for it) and which company the connection will be for.
      const clientId = url.searchParams.get("client_id") ?? "";
      const [client, session] = await Promise.all([
        clientId ? oauthClient(workerEnv.AUTH_DB, clientId) : Promise.resolve(null),
        authFor(workerEnv).api.getSession({ headers: request.headers }),
      ]);
      const active = session && typeof session.session.activeOrganizationId === "string" ? session.session.activeOrganizationId : undefined;
      const company = session ? await companyForConsent(workerEnv.AUTH_DB, session.user.id, active) : null;
      return consentPage({ client, company, scope: url.searchParams.get("scope") ?? "" });
    }

    // ---- Better Auth: OAuth endpoints, sign-in API, discovery metadata ----
    if (path.startsWith(`${AUTH_BASE_PATH}/`) || path.startsWith("/.well-known/")) {
      if (request.method === "OPTIONS" && isPublicCorsPath(path)) return withPublicCors(new Response(null, { status: 204 }));
      const response = await authFor(workerEnv).handler(request);
      return isPublicCorsPath(path) ? withPublicCors(response) : response;
    }

    if (path === "/") {
      return new Response("Stockroom MCP server. Connect your MCP client to /mcp; you will be asked to sign in.\n", {
        headers: { "content-type": "text/plain; charset=utf-8" },
      });
    }

    return new Response("Not found\n", { status: 404 });
  },
} satisfies ExportedHandler<Env>;
