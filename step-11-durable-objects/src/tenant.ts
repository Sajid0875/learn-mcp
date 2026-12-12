import type { Role } from "./companies";

export type TenantTier = "shared" | "enterprise";

// Only resolveIdentity creates this object. Tool inputs must never become a
// tenant context: the brand makes accidental structural casts stand out.
const tenantContext = Symbol("verified tenant context");
export type TenantContext = Readonly<{
  orgId: string;
  userId: string;
  role: Role;
  companyName: string;
  tier: TenantTier;
  [tenantContext]: true;
}>;

export function resolvedTenant(input: Omit<TenantContext, typeof tenantContext>): TenantContext {
  return { ...input, [tenantContext]: true };
}

function safePart(part: string): string {
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(part)) throw new Error("INVALID_TENANT_KEY_PART");
  return part;
}

export function tenantKey(ctx: TenantContext, ...parts: string[]): string {
  return [`org:${safePart(ctx.orgId)}`, ...parts.map(safePart)].join(":");
}

export function tenantObjectName(ctx: TenantContext): string {
  return `org:${safePart(ctx.orgId)}:user:${safePart(ctx.userId)}`;
}

export type TenantEnvelope = Readonly<{ orgId: string; userId: string; requestId: string }>;

export function tenantTierOf(db: D1Database, orgId: string): Promise<TenantTier> {
  return db.batch([
    db.prepare("INSERT OR IGNORE INTO tenant_registry (organizationId) VALUES (?1)").bind(orgId),
    db.prepare("SELECT tier FROM tenant_registry WHERE organizationId = ?1").bind(orgId),
  ]).then(([, result]) => {
    const row = result.results[0] as { tier?: unknown } | undefined;
    return row?.tier === "enterprise" ? "enterprise" : "shared";
  });
}
