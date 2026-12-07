import { exports, env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { callAs, mcpRequest, signToken, signUp, type TestUser } from "./helpers";

let admin: TestUser; // creator of the company, so its admin
let member: TestUser; // added to the admin's company as a member

beforeAll(async () => {
  admin = await signUp("Admin");
  const personal = await signUp("Member");
  await env.AUTH_DB.prepare(
    "INSERT INTO member (id, organizationId, userId, role, createdAt) VALUES (?1, ?2, ?3, 'member', ?4)",
  )
    .bind(`m-${crypto.randomUUID()}`, admin.orgId, personal.userId, new Date().toISOString())
    .run();
  member = { ...personal, orgId: admin.orgId, token: await signToken({ sub: personal.userId, org_id: admin.orgId }) };
});

const setRole = (user: TestUser, role: string) =>
  env.AUTH_DB.prepare("UPDATE member SET role = ?1 WHERE organizationId = ?2 AND userId = ?3").bind(role, user.orgId, user.userId).run();

describe("list_company_members", () => {
  it("lists the company's people for an admin", async () => {
    const result = await callAs(admin, "list_company_members", {});
    expect(result.isError).toBeFalsy();
    const people = result.structuredContent?.members as { userId: string; role: string; email: string; joinedAt: string }[];
    expect(people.map((p) => [p.userId, p.role]).sort()).toEqual(
      [
        [admin.userId, "admin"],
        [member.userId, "member"],
      ].sort(),
    );
    expect(people.find((p) => p.userId === member.userId)?.email).toBe(member.email);
    expect(Number.isNaN(Date.parse(people[0]?.joinedAt ?? ""))).toBe(false);
    expect(result.content[0]?.text).toContain("2 member(s) of Admin's company");
  });

  it("gives a member a clear 403-style error and no data", async () => {
    const result = await callAs(member, "list_company_members", {});
    expect(result.isError).toBe(true);
    expect(result.structuredContent).toBeUndefined();
    expect(result.content[0]?.text).toContain("Only company admins can list members (403)");
    expect(result.content[0]?.text).toContain("Admin's company");
  });

  it("pages with a cursor", async () => {
    const first = await callAs(admin, "list_company_members", { limit: 1 });
    expect(first.structuredContent?.members).toHaveLength(1);
    const cursor = first.structuredContent?.nextCursor as string;
    expect(cursor).toBeTruthy();
    const second = await callAs(admin, "list_company_members", { limit: 1, cursor });
    expect(second.structuredContent?.members).toHaveLength(1);
    expect(second.structuredContent?.nextCursor).toBeUndefined();
    expect(second.structuredContent?.members[0].userId).not.toBe(first.structuredContent?.members[0].userId);
  });

  it("refuses a malformed cursor before touching the database", async () => {
    const result = await callAs(admin, "list_company_members", { cursor: "' OR 1=1 --" });
    expect(result.isError).toBe(true);
  });
});

describe("roles are re-checked on every request", () => {
  it("a promotion works on the next call, with the same token", async () => {
    await setRole(member, "admin");
    try {
      expect((await callAs(member, "list_company_members", {})).isError).toBeFalsy();
    } finally {
      await setRole(member, "member");
    }
    expect((await callAs(member, "list_company_members", {})).isError).toBe(true);
  });

  it("a demotion works on the next call, with the same token", async () => {
    expect((await callAs(admin, "list_company_members", {})).isError).toBeFalsy();
    await setRole(admin, "member");
    try {
      const result = await callAs(admin, "list_company_members", {});
      expect(result.isError).toBe(true);
    } finally {
      await setRole(admin, "admin");
    }
  });

  it("a removed member is refused at /mcp on the next call (403)", async () => {
    const extra = await signUp("Leaver");
    await env.AUTH_DB.prepare("INSERT INTO member (id, organizationId, userId, role, createdAt) VALUES (?1, ?2, ?3, 'member', ?4)")
      .bind(`m-${crypto.randomUUID()}`, admin.orgId, extra.userId, new Date().toISOString())
      .run();
    const token = await signToken({ sub: extra.userId, org_id: admin.orgId });
    const before = await exports.default.fetch(mcpRequest("tools/list", {}, { token }));
    expect(before.status).toBe(200);

    await env.AUTH_DB.prepare("DELETE FROM member WHERE organizationId = ?1 AND userId = ?2").bind(admin.orgId, extra.userId).run();
    const after = await exports.default.fetch(mcpRequest("tools/list", {}, { token }));
    expect(after.status).toBe(403);
    expect(await after.text()).toContain("no longer a member");
  });
});
