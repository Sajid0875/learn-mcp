import { env } from "cloudflare:workers";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { callAs, clearNotes, mcpAs, signToken, signUp, type TestUser } from "./helpers";

// Every note key is org:<orgId>:user:<userId>:note:<id>, built from the
// verified token only. These tests prove one user can't reach another's notes,
// whether they are in different companies or in the same one.

let alice: TestUser; // Alice's personal company
let bob: TestUser; // Bob's personal company (a different company)
let carol: TestUser; // Carol, added as a member of Alice's company

beforeAll(async () => {
  [alice, bob] = await Promise.all([signUp("Alice"), signUp("Bob")]);
  const carolPersonal = await signUp("Carol");
  // An admin adding Carol to Alice's company (what an invite would do).
  await env.AUTH_DB.prepare(
    "INSERT INTO member (id, organizationId, userId, role, createdAt) VALUES (?1, ?2, ?3, 'member', ?4)",
  )
    .bind(crypto.randomUUID(), alice.orgId, carolPersonal.userId, new Date().toISOString())
    .run();
  // Carol connects choosing Alice's company: same company, different user.
  const token = await signToken({ sub: carolPersonal.userId, org_id: alice.orgId });
  carol = { ...carolPersonal, orgId: alice.orgId, token };
});

beforeEach(clearNotes);

async function aliceNote(): Promise<string> {
  const created = await callAs(alice, "create_note", { title: "Alice's plan", body: "Visit Karachi Foods.", account: "Karachi Foods" });
  expect(created.isError).toBeFalsy();
  return created.structuredContent?.note.id as string;
}

for (const [label, other] of [
  ["a user in another company", () => bob],
  ["another user in the same company", () => carol],
] as const) {
  describe(`${label} can't reach Alice's notes`, () => {
    it("doesn't see them in list_notes or resources/list", async () => {
      const id = await aliceNote();
      const list = await callAs(other(), "list_notes", {});
      expect(list.structuredContent?.notes).toEqual([]);
      const resources = (await mcpAs(other(), "resources/list")).result?.resources as { uri: string }[];
      expect(resources.map((r) => r.uri)).not.toContain(`note://${id}`);
    });

    it("can't read one by id, and gets the same answer as for a note that doesn't exist", async () => {
      const id = await aliceNote();
      const read = await callAs(other(), "get_note", { id });
      expect(read.isError).toBe(true);
      expect(read.content[0]?.text).toBe(`No note with id '${id}'. Call list_notes to see the notes that exist.`);
      const resource = await mcpAs(other(), "resources/read", { uri: `note://${id}` });
      expect(resource.error?.code).toBe(-32602);
    });

    it("can't delete one, and Alice still has it", async () => {
      const id = await aliceNote();
      const deleted = await callAs(other(), "delete_note", { id });
      expect(deleted.isError).toBe(true);
      const read = await callAs(alice, "get_note", { id });
      expect(read.structuredContent?.note.id).toBe(id);
    });
  });
}

describe("storage keys", () => {
  it("prefixes every note with the company and the owner's user id", async () => {
    const id = await aliceNote();
    const { keys } = await env.NOTES.list();
    expect(keys.map((k) => k.name)).toEqual([`org:${alice.orgId}:user:${alice.userId}:note:${id}`]);
  });

  it("gives each user their own list", async () => {
    await aliceNote();
    await callAs(carol, "create_note", { title: "Carol's plan", body: "Call Lahore Traders." });
    const aliceTitles = (await callAs(alice, "list_notes", {})).structuredContent?.notes.map((n: { title: string }) => n.title);
    const carolTitles = (await callAs(carol, "list_notes", {})).structuredContent?.notes.map((n: { title: string }) => n.title);
    expect(aliceTitles).toEqual(["Alice's plan"]);
    expect(carolTitles).toEqual(["Carol's plan"]);
  });
});
