import { env } from "cloudflare:workers";
import { runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { callAs, createAccount, connect, signToken, signUp, type TestUser } from "./helpers";
import { resolvedTenant, tenantObjectName } from "../src/tenant";
import { DRAFT_KEY, WRITE_LIMIT } from "../src/user-state";

// Step 11 contract tests, runnable offline: drafts and the rate limit live
// in the caller's UserState Durable Object, so no Neon database is needed
// except for a successful submit_draft (that path is covered by the
// cross-tenant DB suite). Every test uses its own fresh user: tests that
// share a user share one object, so a rate-limit test would otherwise spend
// a draft test's calls.

const stubFor = (user: TestUser) => env.USER_STATE.getByName(tenantObjectName(
  resolvedTenant({ orgId: user.orgId, userId: user.userId, role: "admin", companyName: "Test", tier: "shared" }),
));

describe("draft orders in the user's Durable Object (step 11)", () => {
  it("builds a draft over several calls, merges lines, and clears it", async () => {
    const user = await signUp("DraftBuilder");
    expect((await callAs(user, "view_draft", {})).structuredContent?.draft).toBeNull();

    const first = await callAs(user, "add_to_draft", { customerId: 2, items: [{ productId: 1, quantity: 2 }] });
    expect(first.isError).not.toBe(true);
    expect(first.structuredContent?.draft).toMatchObject({
      customerId: 2, items: [{ productId: 1, quantity: 2 }],
      complete: false, missing: ["orderedOn"], submitting: false,
    });

    const second = await callAs(user, "add_to_draft", {
      orderedOn: "2026-12-08",
      items: [{ productId: 1, quantity: 3 }, { productId: 2, quantity: 1 }],
    });
    expect(second.structuredContent?.draft).toMatchObject({
      customerId: 2, orderedOn: "2026-12-08",
      items: [{ productId: 1, quantity: 5 }, { productId: 2, quantity: 1 }],
      complete: true, missing: [],
    });
    // Same draft across calls, with a 24-hour expiry from the last touch.
    expect(second.structuredContent?.draft.draftId).toBe(first.structuredContent?.draft.draftId);
    const draft = second.structuredContent?.draft;
    expect(Date.parse(draft.expiresAt) - Date.parse(draft.updatedAt)).toBe(24 * 60 * 60 * 1000);

    // An incomplete draft cannot be submitted, and says what is missing.
    const other = await signUp("DraftIncomplete");
    await callAs(other, "add_to_draft", { items: [{ productId: 1, quantity: 1 }] });
    const refused = await callAs(other, "submit_draft", {});
    expect(refused.isError).toBe(true);
    expect(refused.content[0]?.text).toContain("customerId");
    expect(refused.content[0]?.text).toContain("orderedOn");

    const cleared = await callAs(user, "clear_draft", {});
    expect(cleared.structuredContent).toEqual({ cleared: true });
    expect((await callAs(user, "view_draft", {})).structuredContent?.draft).toBeNull();
    expect((await callAs(user, "clear_draft", {})).structuredContent).toEqual({ cleared: false });
  });

  it("never shares a draft between users, or between companies for the same user", async () => {
    // Object names come from the verified company and user only.
    const inA = resolvedTenant({ orgId: "company_a", userId: "same_user", role: "admin", companyName: "A", tier: "shared" });
    const inB = resolvedTenant({ orgId: "company_b", userId: "same_user", role: "admin", companyName: "B", tier: "shared" });
    expect(tenantObjectName(inA)).toBe("org:company_a:user:same_user");
    expect(tenantObjectName(inB)).toBe("org:company_b:user:same_user");
    expect(tenantObjectName(inA)).not.toBe(tenantObjectName(inB));

    const alice = await signUp("DraftAlice");
    const bob = await signUp("DraftBob");
    await callAs(alice, "add_to_draft", { customerId: 2, orderedOn: "2026-12-08", items: [{ productId: 1, quantity: 7 }] });
    // Bob's draft is his own: empty, and clearing it cannot touch Alice's.
    expect((await callAs(bob, "view_draft", {})).structuredContent?.draft).toBeNull();
    expect((await callAs(bob, "clear_draft", {})).structuredContent).toEqual({ cleared: false });
    expect((await callAs(alice, "view_draft", {})).structuredContent?.draft.items)
      .toEqual([{ productId: 1, quantity: 7 }]);

    // The same user, connected to a second company they belong to, gets a
    // different object there: no draft leaks across the company boundary.
    const account = await createAccount("DraftTwoCompanies");
    const member = await connect(account);
    await env.AUTH_DB.prepare(
      "INSERT INTO member (id, organizationId, userId, role, createdAt) VALUES (?1, ?2, ?3, 'member', ?4)",
    ).bind(crypto.randomUUID(), alice.orgId, member.userId, Date.now()).run();
    const inAliceOrg: TestUser = {
      ...member, orgId: alice.orgId,
      token: await signToken({ sub: member.userId, org_id: alice.orgId }),
    };
    await callAs(member, "add_to_draft", { customerId: 1, items: [{ productId: 3, quantity: 1 }] });
    expect((await callAs(inAliceOrg, "view_draft", {})).structuredContent?.draft).toBeNull();
    expect((await callAs(member, "view_draft", {})).structuredContent?.draft.customerId).toBe(1);

    // Draft tools take no company or user ID: extra fields are refused.
    for (const [name, args] of [
      ["add_to_draft", { customerId: 1, orgId: bob.orgId }],
      ["view_draft", { userId: bob.userId }],
      ["clear_draft", { orgId: bob.orgId }],
      ["submit_draft", { userId: bob.userId }],
    ] as const) {
      const reply = await callAs(alice, name, args);
      expect(reply.isError, name).toBe(true);
    }
  });

  it("freezes the draft when a submit's outcome is unknown, so a retry cannot duplicate", async () => {
    // Offline, Neon is unreachable, so a complete draft's submit fails
    // ambiguously: the design must keep the exact draft frozen for a safe
    // replay (same draftId as the create_order requestId), not lose or
    // half-edit it.
    const user = await signUp("DraftFrozen");
    await callAs(user, "add_to_draft", { customerId: 2, orderedOn: "2026-12-08", items: [{ productId: 1, quantity: 1 }] });
    const submit = await callAs(user, "submit_draft", {});
    expect(submit.isError).toBe(true);
    expect(submit.content[0]?.text).toContain("submit_draft again");
    expect(submit.content[0]?.text).toContain("never creates a second order");

    const view = await callAs(user, "view_draft", {});
    expect(view.structuredContent?.draft.submitting).toBe(true);
    const edit = await callAs(user, "add_to_draft", { items: [{ productId: 2, quantity: 1 }] });
    expect(edit.isError).toBe(true);
    expect(edit.content[0]?.text).toContain("frozen");
    // The escape hatch always works.
    expect((await callAs(user, "clear_draft", {})).structuredContent).toEqual({ cleared: true });
  });

  it("clears a draft untouched for 24 hours via its alarm, and only then", async () => {
    const user = await signUp("DraftAlarm");
    await callAs(user, "add_to_draft", { customerId: 2, items: [{ productId: 1, quantity: 1 }] });
    const stub = stubFor(user);

    // The alarm is scheduled for 24 hours after the touch; running it early
    // reschedules instead of clearing a fresh draft.
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    expect((await callAs(user, "view_draft", {})).structuredContent?.draft).not.toBeNull();

    // Backdate the draft past 24 hours (as if nobody touched it for a day),
    // then the alarm clears it.
    await runInDurableObject(stub, async (_instance, state) => {
      const draft = await state.storage.get<{ updatedAt: number }>(DRAFT_KEY);
      if (!draft) throw new Error("draft missing");
      draft.updatedAt = Date.now() - 25 * 60 * 60 * 1000;
      await state.storage.put(DRAFT_KEY, draft);
      await state.storage.setAlarm(Date.now() + 1000);
    });
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    expect((await callAs(user, "view_draft", {})).structuredContent?.draft).toBeNull();
  });
});

describe("per-user write rate limit (step 11)", () => {
  it("allows exactly 20 simultaneous write checks and refuses the rest", async () => {
    // Truly simultaneous calls against one object: the count is exact
    // because every call for this name reaches the same object in turn.
    const user = await signUp("RateSimultaneous");
    const stub = stubFor(user);
    const results = await Promise.all(
      Array.from({ length: WRITE_LIMIT + 5 }, () => stub.checkWriteLimit()),
    );
    expect(results.filter(r => r.allowed)).toHaveLength(WRITE_LIMIT);
    const refused = results.filter(r => !r.allowed);
    expect(refused).toHaveLength(5);
    for (const result of refused) {
      if (!result.allowed) {
        expect(result.limit).toBe(WRITE_LIMIT);
        expect(result.retryAfterSeconds).toBeGreaterThan(0);
        expect(result.retryAfterSeconds).toBeLessThanOrEqual(60);
      }
    }
    // Another user has their own object and their own allowance.
    const other = await signUp("RateOtherUser");
    expect((await stubFor(other).checkWriteLimit()).allowed).toBe(true);
  });

  it("checks the limit at the start of every write tool, with a recoverable error", async () => {
    const user = await signUp("RateToolLevel");
    for (let i = 0; i < WRITE_LIMIT; i++) {
      const reply = await callAs(user, "clear_draft", {});
      expect(reply.isError, `write ${i + 1}`).not.toBe(true);
    }
    // The 21st write in the minute is refused before it runs, whichever
    // write tool it is, and says when to try again.
    for (const [name, args] of [
      ["add_to_draft", { customerId: 1 }],
      ["create_order", {
        requestId: crypto.randomUUID(), customerId: 1, orderedOn: "2026-12-08",
        items: [{ productId: 1, quantity: 1 }],
      }],
      ["submit_draft", {}],
    ] as const) {
      const reply = await callAs(user, name, args);
      expect(reply.isError, name).toBe(true);
      expect(reply.content[0]?.text, name).toContain("Rate limit reached");
      expect(reply.content[0]?.text, name).toContain("20 write-tool calls per minute");
      expect(reply.content[0]?.text, name).toContain("retrying sooner will not work");
      expect(reply.content[0]?.text, name).toContain("Nothing was written");
    }
    // Read-only tools still work while limited.
    const view = await callAs(user, "view_draft", {});
    expect(view.isError).not.toBe(true);
    expect(view.structuredContent?.draft).toBeNull();
  });
});
