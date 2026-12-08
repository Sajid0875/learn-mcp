// Reads of the organization plugin's tables in D1 (`organization`, `member`,
// `user`). Plain SQL, so the role check is easy to read and test. Every query
// is scoped by the company ID that came from the verified token.

export type Role = "admin" | "member";

export type Membership = { role: Role; companyName: string };

// The organization plugin stores roles as text, and a member can hold several
// ("admin,member"). The plugin's built-in "owner" role counts as admin here.
export function toRole(stored: string): Role {
  const roles = stored.split(",").map((r) => r.trim());
  return roles.includes("admin") || roles.includes("owner") ? "admin" : "member";
}

export async function membershipOf(db: D1Database, orgId: string, userId: string): Promise<Membership | null> {
  const row = await db
    .prepare(
      `SELECT m.role AS role, o.name AS companyName
         FROM member m JOIN organization o ON o.id = m.organizationId
        WHERE m.organizationId = ?1 AND m.userId = ?2`,
    )
    .bind(orgId, userId)
    .first<{ role: string; companyName: string }>();
  return row ? { role: toRole(row.role), companyName: row.companyName } : null;
}

// The company a connection is for: the session's active company if the user
// still belongs to it, otherwise the first company they joined. Used by the
// consent step (auth.ts) and shown on the consent page, so both agree.
export async function companyForConsent(
  db: D1Database,
  userId: string,
  activeOrgId: string | undefined,
): Promise<{ id: string; name: string } | null> {
  if (activeOrgId) {
    const membership = await membershipOf(db, activeOrgId, userId);
    if (membership) return { id: activeOrgId, name: membership.companyName };
  }
  const first = await firstCompanyOf(db, userId);
  if (!first) return null;
  const membership = await membershipOf(db, first, userId);
  return membership ? { id: first, name: membership.companyName } : null;
}

// The company a user joined first (their personal company, for a new user).
export async function firstCompanyOf(db: D1Database, userId: string): Promise<string | null> {
  const row = await db
    .prepare(`SELECT organizationId FROM member WHERE userId = ?1 ORDER BY createdAt, id LIMIT 1`)
    .bind(userId)
    .first<{ organizationId: string }>();
  return row?.organizationId ?? null;
}

export type CompanyMember = { userId: string; name: string; email: string; role: Role; joinedAt: string };

// One page of a company's members, ordered by member id (stable and unique),
// so the cursor is just the last member id of the previous page.
export async function listCompanyMembers(
  db: D1Database,
  orgId: string,
  options: { limit: number; cursor?: string },
): Promise<{ members: CompanyMember[]; nextCursor?: string }> {
  const { results } = await db
    .prepare(
      `SELECT m.id AS memberId, u.id AS userId, u.name AS name, u.email AS email, m.role AS role, m.createdAt AS joinedAt
         FROM member m JOIN user u ON u.id = m.userId
        WHERE m.organizationId = ?1 AND m.id > ?2
        ORDER BY m.id
        LIMIT ?3`,
    )
    .bind(orgId, options.cursor ?? "", options.limit + 1)
    .all<{ memberId: string; userId: string; name: string; email: string; role: string; joinedAt: string | number }>();

  const page = results.slice(0, options.limit);
  const members = page.map((row) => ({
    userId: row.userId,
    name: row.name,
    email: row.email,
    role: toRole(row.role),
    joinedAt: new Date(row.joinedAt).toISOString(),
  }));
  const last = page.at(-1);
  return results.length > options.limit && last ? { members, nextCursor: last.memberId } : { members };
}

export async function inviteCompanyMember(db: D1Database, orgId: string, inviterId: string, email: string): Promise<{ expiresAt: string }> {
  const existing = await db.prepare(`SELECT id FROM member m JOIN user u ON u.id=m.userId WHERE m.organizationId=?1 AND lower(u.email)=lower(?2)`).bind(orgId, email).first();
  if (existing) throw new Error("ALREADY_A_MEMBER");
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  await db.prepare(`INSERT INTO invitation (id, organizationId, email, role, status, expiresAt, createdAt, inviterId)
    VALUES (?1, ?2, ?3, 'member', 'pending', ?4, ?5, ?6)`)
    .bind(crypto.randomUUID(), orgId, email.toLowerCase(), expiresAt, new Date().toISOString(), inviterId).run();
  return { expiresAt };
}

export async function removeCompanyMember(db: D1Database, orgId: string, requesterId: string, email: string): Promise<void> {
  const target = await db.prepare(`SELECT m.id AS memberId, m.userId AS userId, m.role AS role FROM member m JOIN user u ON u.id=m.userId WHERE m.organizationId=?1 AND lower(u.email)=lower(?2)`).bind(orgId, email).first<{ memberId: string; userId: string; role: string }>();
  if (!target) throw new Error("MEMBER_NOT_FOUND");
  if (target.userId === requesterId) throw new Error("CANNOT_REMOVE_SELF");
  if (toRole(target.role) === "admin") {
    const admins = await db.prepare(`SELECT count(*) AS count FROM member WHERE organizationId=?1 AND (role LIKE '%admin%' OR role LIKE '%owner%')`).bind(orgId).first<{ count: number }>();
    if ((admins?.count ?? 0) <= 1) throw new Error("CANNOT_REMOVE_LAST_ADMIN");
  }
  await db.prepare("DELETE FROM member WHERE id=?1 AND organizationId=?2").bind(target.memberId, orgId).run();
}

// The OAuth client (Claude, ChatGPT...) named in a token's `azp` claim, as
// stored when it registered. /mcp refuses tokens of a deleted or disabled
// client, and the consent page shows who is asking.
export type OAuthClientInfo = {
  clientId: string;
  name: string | null;
  redirectUris: string[];
  /** "cimd" when the client identified itself with a metadata document. */
  discovery: string | null;
  disabled: boolean;
};

export async function oauthClient(db: D1Database, clientId: string): Promise<OAuthClientInfo | null> {
  const row = await db
    .prepare(`SELECT clientId, name, redirectUris, clientDiscoveryId, disabled FROM oauthClient WHERE clientId = ?1`)
    .bind(clientId)
    .first<{ clientId: string; name: string | null; redirectUris: string; clientDiscoveryId: string | null; disabled: number | null }>();
  if (!row) return null;
  let redirectUris: string[] = [];
  try {
    const parsed: unknown = JSON.parse(row.redirectUris);
    redirectUris = Array.isArray(parsed) ? parsed.filter((u): u is string => typeof u === "string") : [String(parsed)];
  } catch {
    redirectUris = row.redirectUris.split(/[\s,]+/).filter(Boolean);
  }
  return {
    clientId: row.clientId,
    name: row.name,
    redirectUris,
    discovery: row.clientDiscoveryId,
    disabled: Boolean(row.disabled),
  };
}
