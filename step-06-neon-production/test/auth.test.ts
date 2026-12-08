import { env, exports } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";
import { toRole } from "../src/companies";
import {
  BASE,
  connect,
  createAccount,
  decodeClaims,
  ISSUER,
  mcpAs,
  mcpRequest,
  RESOURCE,

  signToken,
  signUp,
  testClientId,
  worker,
} from "./helpers";

const fetchWorker = (request: Request) => exports.default.fetch(request);

describe("discovery", () => {
  it("answers /mcp without a token with 401 and the protected-resource metadata URL", async () => {
    const response = await fetchWorker(mcpRequest("tools/list"));
    expect(response.status).toBe(401);
    const header = response.headers.get("www-authenticate") ?? "";
    expect(header).toMatch(/^Bearer /);
    expect(header).toContain(`resource_metadata="${BASE}/.well-known/oauth-protected-resource`);
  });

  it("publishes protected-resource metadata naming this server's auth server", async () => {
    for (const path of ["/.well-known/oauth-protected-resource", "/.well-known/oauth-protected-resource/mcp"]) {
      const response = await fetchWorker(new Request(BASE + path));
      expect(response.status, path).toBe(200);
      const metadata = (await response.json()) as Record<string, unknown>;
      expect(metadata.resource).toBe(RESOURCE);
      expect(metadata.authorization_servers).toEqual([ISSUER]);
      expect(metadata.bearer_methods_supported).toEqual(["header"]);
    }
  });

  it("publishes authorization-server metadata with CIMD support and PKCE", async () => {
    const response = await fetchWorker(new Request(`${BASE}/.well-known/oauth-authorization-server/api/auth`));
    expect(response.status).toBe(200);
    expect(response.headers.get("access-control-allow-origin")).toBe("*");
    const metadata = (await response.json()) as Record<string, unknown>;
    expect(metadata.issuer).toBe(ISSUER);
    expect(metadata.client_id_metadata_document_supported).toBe(true);
    expect(metadata.code_challenge_methods_supported).toContain("S256");
    expect(metadata.registration_endpoint).toBe(`${ISSUER}/oauth2/register`);
  });
});

describe("sign-in through OAuth", () => {
  it("issues a token bound to /mcp that carries the user and their personal company", async () => {
    const user = await signUp("Bilal");
    const claims = decodeClaims(user.token);
    // Bound to this /mcp (the userinfo endpoint is added because of the openid scope).
    expect([claims.aud].flat()).toContain(RESOURCE);
    expect(claims.iss).toBe(ISSUER);
    expect(typeof claims.org_id).toBe("string");
    const reply = await mcpAs(user, "tools/list");
    expect(reply.result?.tools.map((t: { name: string }) => t.name)).toContain("list_company_members");
  });
});

describe("token checks on /mcp", () => {
  const status = async (token: string) => (await fetchWorker(mcpRequest("tools/list", {}, { token }))).status;

  it("accepts a token signed by this server for this /mcp", async () => {
    const user = await signUp("Chen");
    expect(await status(await signToken({ sub: user.userId, org_id: user.orgId }))).toBe(200);
  });

  it("refuses a token for another audience", async () => {
    const user = await signUp("Dana");
    const token = await signToken({ sub: user.userId, org_id: user.orgId, aud: "https://other.example/mcp" });
    expect(await status(token)).toBe(401);
  });

  it("refuses an expired token", async () => {
    const user = await signUp("Emre");
    const past = Math.floor(Date.now() / 1000) - 3600;
    const token = await signToken({ sub: user.userId, org_id: user.orgId, iat: past - 600, exp: past });
    expect(await status(token)).toBe(401);
  });

  it("refuses a token from another issuer", async () => {
    const user = await signUp("Farah");
    const token = await signToken({ sub: user.userId, org_id: user.orgId, iss: "https://evil.example" });
    expect(await status(token)).toBe(401);
  });

  it("refuses a token whose signature was tampered with", async () => {
    const user = await signUp("Gul");
    const [header, payload, signature] = user.token.split(".");
    const forged = { ...decodeClaims(user.token), org_id: "someone-elses-company" };
    const forgedPayload = btoa(JSON.stringify(forged)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    expect(await status(`${header}.${forgedPayload}.${signature}`)).toBe(401);
    expect(await status(`${header}.${payload}.${signature}x`)).toBe(401);
  });

  it("refuses a token with no company (403, reconnect)", async () => {
    const user = await signUp("Hamza");
    const response = await fetchWorker(mcpRequest("tools/list", {}, { token: await signToken({ sub: user.userId }) }));
    expect(response.status).toBe(403);
    expect(await response.text()).toContain("connect and sign in again");
  });

  it("refuses a valid token for a company the user doesn't belong to (403)", async () => {
    const alice = await signUp("Iqra");
    const bob = await signUp("Jamal");
    const response = await fetchWorker(
      mcpRequest("tools/list", {}, { token: await signToken({ sub: bob.userId, org_id: alice.orgId }) }),
    );
    expect(response.status).toBe(403);
    expect(await response.text()).toContain("no longer a member");
  });

  it("refuses a token in the query string (only the Authorization header counts)", async () => {
    const user = await signUp("Kiran");
    const request = mcpRequest("tools/list");
    const withQuery = new Request(`${RESOURCE}?access_token=${user.token}`, request);
    expect((await fetchWorker(withQuery)).status).toBe(401);
  });
});

describe("personal company on first sign-in", () => {
  it("creates exactly one company per user, with the user as admin", async () => {
    const user = await signUp("Laila");
    const rows = await env.AUTH_DB.prepare("SELECT organizationId, role FROM member WHERE userId = ?1")
      .bind(user.userId)
      .all<{ organizationId: string; role: string }>();
    expect(rows.results).toEqual([{ organizationId: user.orgId, role: "admin" }]);
  });
});


describe("more refusals at /mcp", () => {
  afterEach(() => vi.restoreAllMocks());

  it("refuses a wrong auth scheme (Basic) with 401", async () => {
    const request = mcpRequest("tools/list");
    request.headers.set("authorization", `Basic ${btoa("user:pass")}`);
    expect((await fetchWorker(request)).status).toBe(401);
  });

  it("refuses Better Auth's own session JWT, which is not issued for /mcp", async () => {
    const account = await createAccount("Mona");
    const response = await worker("/api/auth/token", { headers: { cookie: account.cookie } });
    const { token } = (await response.json()) as { token?: string };
    expect(token).toBeTruthy();
    expect((await fetchWorker(mcpRequest("tools/list", {}, { token: token as string }))).status).toBe(401);
  });

  it("refuses a token whose app was disabled (403), on the next call", async () => {
    const user = await signUp("Nadia");
    const clientId = await testClientId();
    expect((await fetchWorker(mcpRequest("tools/list", {}, { token: user.token }))).status).toBe(200);
    await env.AUTH_DB.prepare("UPDATE oauthClient SET disabled = 1 WHERE clientId = ?1").bind(clientId).run();
    try {
      const response = await fetchWorker(mcpRequest("tools/list", {}, { token: user.token }));
      expect(response.status).toBe(403);
      expect(await response.text()).toContain("access to Stockroom was turned off");
    } finally {
      await env.AUTH_DB.prepare("UPDATE oauthClient SET disabled = 0 WHERE clientId = ?1").bind(clientId).run();
    }
  });

  it("answers 503 with Retry-After, and never runs the tool, when the role check can't reach D1", async () => {
    const user = await signUp("Omar");
    const realPrepare = env.AUTH_DB.prepare.bind(env.AUTH_DB);
    vi.spyOn(env.AUTH_DB, "prepare").mockImplementation((sql: string) => {
      if (sql.includes("FROM member m JOIN organization")) throw new Error("D1 is down");
      return realPrepare(sql);
    });
    const response = await fetchWorker(mcpRequest("tools/call", { name: "describe_schema", arguments: {} }, { token: user.token }));
    expect(response.status).toBe(503);
    expect(response.headers.get("retry-after")).toBe("5");
    expect(await response.text()).not.toContain("D1 is down");
  });
});

describe("sign-in and consent refuse other websites", () => {
  it("refuses a sign-in POST from another origin", async () => {
    const account = await createAccount("Pari");
    const response = await worker("/api/auth/sign-in/email", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "https://evil.example", "cf-connecting-ip": account.ip },
      body: JSON.stringify({ email: account.email, password: "correct-horse-battery" }),
    });
    expect(response.status).toBe(403);
  });

  it("refuses a consent POST from another origin, even with the user's cookie", async () => {
    const account = await createAccount("Qasim");
    const response = await worker("/api/auth/oauth2/consent", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: account.cookie, origin: "https://evil.example" },
      body: JSON.stringify({ accept: true }),
    });
    expect(response.status).toBe(403);
  });
});

describe("the consent page", () => {
  const consentFor = async (cookie: string, clientId: string) =>
    (await worker(`/consent?client_id=${encodeURIComponent(clientId)}&scope=openid`, { headers: { cookie } })).text();

  it("names the app, where it sends you back, the company, and warns that a self-registered app is unverified", async () => {
    const account = await createAccount("Rania");
    const html = await consentFor(account.cookie, await testClientId());
    expect(html).toContain("<strong>vitest</strong> wants to use Stockroom as you, in <strong>Rania&#39;s company</strong>");
    expect(html).toContain("127.0.0.1:9999");
    expect(html).toContain("registered itself and its name is not verified");
    expect(html).toContain('id="allow"');
  });

  it("escapes an app name that contains HTML", async () => {
    const response = await worker("/api/auth/oauth2/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        client_name: '<img src=x onerror="alert(1)">',
        redirect_uris: ["http://127.0.0.1:9998/cb"],
        token_endpoint_auth_method: "none",
      }),
    });
    const { client_id } = (await response.json()) as { client_id: string };
    const html = await consentFor((await createAccount("Sana")).cookie, client_id);
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
  });

  it("shows no Allow button for an unknown app", async () => {
    const html = await consentFor((await createAccount("Tariq")).cookie, "not-a-registered-client");
    expect(html).toContain("isn't valid");
    expect(html).not.toContain('id="allow"');
  });
});

describe("a user whose personal company is missing", () => {
  it("gets one created at consent, so connecting still works", async () => {
    const account = await createAccount("Umar");
    const user = await env.AUTH_DB.prepare("SELECT id FROM user WHERE email = ?1").bind(account.email).first<{ id: string }>();
    // As if creating the company had failed at sign-up.
    await env.AUTH_DB.prepare("DELETE FROM organization WHERE id IN (SELECT organizationId FROM member WHERE userId = ?1)")
      .bind(user?.id)
      .run();
    const connected = await connect(account);
    expect(connected.orgId).toBeTruthy();
    expect((await mcpAs(connected, "tools/list")).result?.tools.length).toBeGreaterThan(0);
  });
});

describe("invitations stay off without verified email", () => {
  it("doesn't let someone who signs up with an invited address join that company", async () => {
    const admin = await createAccount("Vera");
    const orgRow = await env.AUTH_DB.prepare(
      "SELECT m.organizationId AS orgId FROM member m JOIN user u ON u.id = m.userId WHERE u.email = ?1",
    )
      .bind(admin.email)
      .first<{ orgId: string }>();
    const invitedEmail = `new-hire-${crypto.randomUUID()}@example.test`;
    const invite = await worker("/api/auth/organization/invite-member", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: admin.cookie, origin: BASE, "cf-connecting-ip": admin.ip },
      body: JSON.stringify({ email: invitedEmail, role: "member", organizationId: orgRow?.orgId }),
    });
    const invitation = (await invite.json().catch(() => ({}))) as { id?: string };
    // An admin can still create an invitation; it just can't be accepted.
    expect(invitation.id).toBeTruthy();

    const attacker = await createAccount("Mallory", invitedEmail);
    const accept = await worker("/api/auth/organization/accept-invitation", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: attacker.cookie, origin: BASE, "cf-connecting-ip": attacker.ip },
      body: JSON.stringify({ invitationId: invitation.id }),
    });
    expect(accept.status).toBe(403);
    const joined = await env.AUTH_DB.prepare(
      "SELECT COUNT(*) AS n FROM member m JOIN user u ON u.id = m.userId WHERE u.email = ?1 AND m.organizationId = ?2",
    )
      .bind(invitedEmail, orgRow?.orgId)
      .first<{ n: number }>();
    expect(joined?.n).toBe(0);
  });
});

describe("toRole", () => {
  it("treats admin and owner as admin, and anything else as member", () => {
    expect(toRole("admin")).toBe("admin");
    expect(toRole("owner")).toBe("admin");
    expect(toRole("member,admin")).toBe("admin");
    expect(toRole("member")).toBe("member");
    expect(toRole("")).toBe("member");
  });
});
