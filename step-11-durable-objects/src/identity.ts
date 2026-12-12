import type { AuthInfo } from "@modelcontextprotocol/server";
import { membershipOf, oauthClient } from "./companies";
import { resolvedTenant, tenantTierOf, type TenantContext, type TenantTier } from "./tenant";

// Who is calling, resolved once per request from the verified access token
// (user and company) and the D1 membership table (role and company name).
// Tools receive this; no tool, resource or prompt takes a user or company ID
// as input.
export type Identity = TenantContext;

// The verified token claims we rely on. `sub` is the user, `org_id` is the
// company chosen at connect time (added by customAccessTokenClaims in auth.ts),
// `azp` is the OAuth client (Claude, ChatGPT...).
export type VerifiedClaims = {
  sub?: unknown;
  org_id?: unknown;
  azp?: unknown;
  scope?: unknown;
  exp?: unknown;
};

export type IdentityResult =
  | { ok: true; identity: Identity }
  | { ok: false; status: 403 | 503; message: string };

export async function resolveIdentity(db: D1Database, claims: VerifiedClaims): Promise<IdentityResult> {
  const userId = typeof claims.sub === "string" ? claims.sub : undefined;
  const orgId = typeof claims.org_id === "string" ? claims.org_id : undefined;
  if (!userId || !orgId) {
    return {
      ok: false,
      status: 403,
      message: "This connection has no company. Disconnect the connector, then connect and sign in again.",
    };
  }

  const clientId = typeof claims.azp === "string" ? claims.azp : undefined;

  // Re-read on every request, so removing or demoting someone takes effect
  // on their next call, not when their token expires. The app (OAuth client)
  // that holds the token must also still exist and not be disabled.
  let membership;
  let client;
  let tier: TenantTier | undefined;
  try {
    [membership, client] = await Promise.all([
      membershipOf(db, orgId, userId),
      clientId ? oauthClient(db, clientId) : Promise.resolve(null),
    ]);
    // Only after membership is proven: tenantTierOf may register the company
    // (a control-plane write), which must never happen for a company the
    // caller does not belong to, or one that does not exist.
    if (membership && client && !client.disabled) tier = await tenantTierOf(db, orgId);
  } catch {
    // Never fail open: if we can't check, we don't run the tool.
    return { ok: false, status: 503, message: "The sign-in check is unavailable right now. Try again in a moment." };
  }
  if (!client || client.disabled) {
    return {
      ok: false,
      status: 403,
      message: "This app's access to Stockroom was turned off. Disconnect the connector, then connect and sign in again.",
    };
  }
  if (!membership) {
    return {
      ok: false,
      status: 403,
      message: "You are no longer a member of this company. Disconnect the connector, then connect and sign in again.",
    };
  }
  // Unreachable when membership and client passed, but never guess a tier.
  if (!tier) return { ok: false, status: 503, message: "The sign-in check is unavailable right now. Try again in a moment." };
  return { ok: true, identity: resolvedTenant({ userId, orgId, role: membership.role, companyName: membership.companyName, tier }) };
}

// The MCP SDK passes AuthInfo to the server factory for each request.
// We carry the resolved identity in its `extra` field.
export function toAuthInfo(token: string, claims: VerifiedClaims, resource: string, identity: Identity): AuthInfo {
  return {
    token,
    clientId: typeof claims.azp === "string" ? claims.azp : "unknown",
    scopes: typeof claims.scope === "string" ? claims.scope.split(" ").filter(Boolean) : [],
    ...(typeof claims.exp === "number" ? { expiresAt: claims.exp } : {}),
    resource: new URL(resource),
    extra: { identity },
  };
}

export function identityFrom(authInfo: AuthInfo | undefined): Identity {
  const identity = authInfo?.extra?.identity as Identity | undefined;
  // /mcp only reaches the MCP handler after the token and role checks, so a
  // missing identity is a programming error, not a user error.
  if (!identity) throw new Error("MCP request reached the server without a verified identity");
  return identity;
}
