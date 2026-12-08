import { cimd } from "@better-auth/cimd";
import { mcp } from "@better-auth/mcp";
import { betterAuth } from "better-auth";
import { jwt, organization } from "better-auth/plugins";
import { fetchClientMetadataResource } from "./cimd-fetch";
import { companyForConsent, firstCompanyOf } from "./companies";

// Better Auth is this server's OAuth authorization server. It is built per
// request from `env` (createAuth is cheap: no network calls), so nothing about
// one request is kept in the Worker's memory for the next. All auth data
// (users, sessions, OAuth clients, consents, signing keys, companies and
// memberships) lives in the D1 database bound as AUTH_DB.

export type AuthConfig = {
  /** The Worker's public URL, e.g. https://learn-mcp-step-06.<you>.workers.dev */
  baseURL: string;
  /** Signs cookies and encrypts the JWT signing keys at rest. A Wrangler secret. */
  secret: string;
  /** D1 binding. Optional only so Better Auth's CLI can load this config to generate the schema. */
  database?: D1Database;
};

// The MCP endpoint is the protected resource. Every access token is bound to
// this exact URL (its `aud` claim), so a token issued for another server, or
// another step's Worker, is refused here.
export function mcpResourceUrl(baseURL: string): string {
  return new URL("/mcp", baseURL).href;
}

// Better Auth serves its routes under this path (sign-in, OAuth, JWKS...).
export const AUTH_BASE_PATH = "/api/auth";

export function createAuth(config: AuthConfig) {
  const db = config.database;

  // Every user belongs to a company: a personal one, with the user as its
  // admin (organization plugin's creatorRole below). The slug is fixed per
  // user, so this can never make a second personal company.
  const createPersonalCompany = async (user: { id: string; name: string }): Promise<string> => {
    const company = await auth.api.createOrganization({
      body: { name: `${user.name}'s company`, slug: `personal-${user.id.toLowerCase()}`, userId: user.id },
    });
    if (!company) throw new Error("Could not create the personal company");
    return company.id;
  };

  const auth = betterAuth({
    appName: "Stockroom",
    baseURL: config.baseURL,
    basePath: AUTH_BASE_PATH,
    secret: config.secret,
    // Better Auth recognises a D1 binding and talks to it directly.
    ...(db ? { database: db } : {}),

    // Sign-in method: email and password (no outside account or extra secrets).
    // Email verification is off because this bootcamp server sends no email,
    // so an email address proves nothing here (see invitations below). A
    // client-ready server would send one (requireEmailVerification).
    emailAndPassword: { enabled: true, autoSignIn: true, minPasswordLength: 10 },

    // Counters live in D1, not in the Worker's memory, so the limit holds
    // across every copy of the Worker.
    rateLimit: { enabled: true, storage: "database" },
    // On Cloudflare the caller's IP is in cf-connecting-ip, which Cloudflare
    // sets itself (a client can't fake it). Rate limits are counted per IP.
    advanced: { ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] } },

    telemetry: { enabled: false },

    databaseHooks: {
      user: {
        create: {
          // Create the personal company at sign-up. D1 can't roll back the
          // user row if this fails, so a failure is logged and the consent
          // step below creates the company instead: the user is never stuck.
          after: async (user) => {
            try {
              await createPersonalCompany(user);
            } catch (error) {
              console.error("personal company not created at sign-up; consent will retry", error instanceof Error ? error.message : "unknown error");
            }
          },
        },
      },
      session: {
        create: {
          // A new session starts in the user's first company, so the OAuth
          // consent below knows which company the connector is for.
          before: async (session) => {
            if (!db) return { data: session };
            const orgId = await firstCompanyOf(db, session.userId);
            return { data: { ...session, activeOrganizationId: orgId } };
          },
        },
      },
    },

    plugins: [
      // Signs access tokens as JWTs and publishes the public keys (JWKS), so
      // /mcp can check a token's signature without a database call.
      jwt(),

      // Companies (tenants), members and roles. The creator of a company is
      // its admin; everyone else added later is a member.
      // Invitations stay off in this step: accepting one requires a verified
      // email, and this server sends no verification email. Otherwise anyone
      // could sign up with an invited address and join that company.
      organization({ creatorRole: "admin", requireEmailVerificationOnInvitation: true }),

      // The OAuth 2.1 authorization server for MCP. It also serves
      // /.well-known/oauth-protected-resource (RFC 9728) and the
      // authorization-server metadata (RFC 8414) that clients read after a 401.
      mcp({
        resource: mcpResourceUrl(config.baseURL),
        loginPage: "/sign-in",
        consentPage: "/consent",
        // Fallback only: clients that don't support Client ID Metadata
        // Documents may still register themselves (Dynamic Client
        // Registration), which the 2026-07-28 spec deprecates but allows.
        allowDynamicClientRegistration: true,
        allowUnauthenticatedClientRegistration: true,
        // Native clients (a desktop app with an http://127.0.0.1 callback)
        // often leave application_type out; treat those as native so they can
        // register, without loosening the rules for web clients.
        clientRegistrationDefaultApplicationType: "infer",
        // Better Auth saves the /mcp resource as a row in D1 ("seeding").
        // Rebuilt per request on Workers, it would re-read that row every
        // time, so it remembers per Worker copy that the row exists. That is
        // a set of config values (table name, mode, resource URL), never user
        // or company data, and losing it only costs one extra read.
        resourceSeedScope: "process",

        // The company a connection is for. Consent is stored per company, and
        // the authorization code, access token and refresh token all carry it
        // as their referenceId. It is the session's active company, checked
        // against the membership table, never a value the client sends.
        postLogin: {
          page: "/sign-in",
          shouldRedirect: () => false,
          consentReferenceId: async ({ user, session }) => {
            if (!db) return undefined;
            const active = typeof session.activeOrganizationId === "string" ? session.activeOrganizationId : undefined;
            const company = await companyForConsent(db, user.id, active);
            // No company yet (its creation failed at sign-up): create it now.
            return company?.id ?? (await createPersonalCompany(user));
          },
        },
        // Puts that company into the access token as `org_id`, so /mcp knows
        // the company from the verified token alone.
        customAccessTokenClaims: ({ referenceId }) => (referenceId ? { org_id: referenceId } : {}),
      }),

      // Client ID Metadata Documents: the preferred way for Claude and
      // ChatGPT to identify themselves. Their client_id is an https URL to a
      // JSON document describing the client, which we fetch (see cimd-fetch).
      cimd({ fetchClientMetadataResource, metadataProfile: "mcp-2026-07-28" }),
    ],
  });

  return auth;
}

export type Auth = ReturnType<typeof createAuth>;
