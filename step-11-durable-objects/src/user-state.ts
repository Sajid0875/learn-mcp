import { DurableObject } from "cloudflare:workers";
import { z } from "zod";
import type { Identity } from "./identity";
import { tenantObjectName } from "./tenant";

// Step 11: per-user state that must be exact and strongly consistent — a
// draft order built over several tool calls, and a write rate limit — lives
// in one Durable Object per signed-in user, defined and bound in this same
// Worker that serves /mcp. The /mcp handler itself stays stateless
// (createMcpHandler, no session): this object holds application state behind
// the verified identity, never an MCP session, and nothing is kept in Worker
// memory between requests. Business records still belong in Neon; this is
// small, short-lived, per-key state only.
//
// The object's name comes only from tenantObjectName(identity) —
// org:<orgId>:user:<userId>, built from the verified token and membership
// check. No tool takes a company or user ID, so the model can never name
// (and therefore reach) another user's object; the same user ID in two
// companies is two different objects.

export const WRITE_LIMIT = 20;
export const WRITE_WINDOW_MS = 60_000;
export const DRAFT_TTL_MS = 24 * 60 * 60 * 1000;

// Storage keys inside the object. Exported so tests can backdate a draft
// (runInDurableObject) to prove the alarm path without waiting a day.
export const DRAFT_KEY = "draft";
export const WRITES_KEY = "writeTimestamps";

const id = z.number().int().min(1).max(2147483647);
const draftItem = z.object({
  productId: id.describe("An existing product in your company (see list_products)."),
  quantity: z.number().int().min(1).max(10000),
}).strict();

export const addToDraftInput = z.object({
  customerId: id.optional().describe("Set (or change) the draft's customer; an existing customer in your company."),
  orderedOn: z.iso.date().optional().describe("Set (or change) the draft's sale date (YYYY-MM-DD)."),
  items: z.array(draftItem).min(1).max(20).optional()
    .describe("Product lines to add. Adding a product already in the draft increases its quantity."),
}).strict().refine(
  input => input.customerId !== undefined || input.orderedOn !== undefined || input.items !== undefined,
  "Give at least one of customerId, orderedOn or items to add to the draft.",
);
export type AddToDraftInput = z.infer<typeof addToDraftInput>;

export const submitDraftInput = z.object({
  orderedOn: z.iso.date().optional()
    .describe("Sale date (YYYY-MM-DD) if the draft has none yet, or to change it before submitting."),
}).strict();

const draftView = z.object({
  draftId: z.uuid(),
  customerId: id.optional(),
  orderedOn: z.iso.date().optional(),
  items: z.array(z.object({ productId: id, quantity: z.number().int().min(1).max(10000) }).strict()),
  complete: z.boolean(),
  missing: z.array(z.string()),
  submitting: z.boolean(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  expiresAt: z.iso.datetime(),
});
export type DraftView = z.infer<typeof draftView>;
export const draftOutput = z.object({ draft: draftView.nullable() });
export const clearDraftOutput = z.object({ cleared: z.boolean() });

type StoredDraft = {
  // Also the create_order requestId at submit time: that is what makes a
  // retried submit_draft replay the saved order instead of duplicating it.
  draftId: string;
  customerId: number | null;
  orderedOn: string | null;
  items: { productId: number; quantity: number }[];
  createdAt: number;
  updatedAt: number;
  // Frozen while a submit is in flight (or its outcome is unknown): the
  // draft cannot be edited until the submit succeeds, is cleared, or fails
  // with a definite validation error. See submit_draft in server.ts.
  submitting: boolean;
};

export type RateLimitResult =
  | { allowed: true; limit: number; remaining: number }
  | { allowed: false; limit: number; retryAfterSeconds: number; retryAt: string };

export type DraftResult = { ok: true; draft: DraftView } | { ok: false; error: string };
export type PrepareSubmitResult =
  | { ok: true; draftId: string; customerId: number; orderedOn: string; items: { productId: number; quantity: number }[] }
  | { ok: false; error: string };

function viewOf(draft: StoredDraft): DraftView {
  const missing = [
    ...(draft.customerId === null ? ["customerId"] : []),
    ...(draft.orderedOn === null ? ["orderedOn"] : []),
    ...(draft.items.length === 0 ? ["items"] : []),
  ];
  return draftView.parse({
    draftId: draft.draftId,
    ...(draft.customerId === null ? {} : { customerId: draft.customerId }),
    ...(draft.orderedOn === null ? {} : { orderedOn: draft.orderedOn }),
    items: draft.items,
    complete: missing.length === 0,
    missing,
    submitting: draft.submitting,
    createdAt: new Date(draft.createdAt).toISOString(),
    updatedAt: new Date(draft.updatedAt).toISOString(),
    expiresAt: new Date(draft.updatedAt + DRAFT_TTL_MS).toISOString(),
  });
}

export class UserState extends DurableObject {
  // The alarm is the clean-up mechanism; this lazy check is the belt to its
  // braces, so a draft untouched for 24 hours is never resurrected or
  // submitted even if an alarm delivery was delayed.
  private async loadDraft(now = Date.now()): Promise<StoredDraft | undefined> {
    const draft = await this.ctx.storage.get<StoredDraft>(DRAFT_KEY);
    if (draft && now - draft.updatedAt >= DRAFT_TTL_MS) {
      await this.ctx.storage.delete(DRAFT_KEY);
      await this.ctx.storage.deleteAlarm();
      return undefined;
    }
    return draft;
  }

  // Sliding window of the last minute's write-tool calls. Because every call
  // for this name reaches this one object and runs in turn, two simultaneous
  // calls cannot both read a stale count (the KV failure this step fixes).
  // Only allowed calls are recorded, so retrying while limited neither
  // succeeds nor pushes the retry time further away.
  async checkWriteLimit(): Promise<RateLimitResult> {
    const now = Date.now();
    const recent = ((await this.ctx.storage.get<number[]>(WRITES_KEY)) ?? [])
      .filter(at => now - at < WRITE_WINDOW_MS);
    if (recent.length >= WRITE_LIMIT) {
      await this.ctx.storage.put(WRITES_KEY, recent);
      const retryAtMs = Math.min(...recent) + WRITE_WINDOW_MS;
      return {
        allowed: false,
        limit: WRITE_LIMIT,
        retryAfterSeconds: Math.max(1, Math.ceil((retryAtMs - now) / 1000)),
        retryAt: new Date(retryAtMs).toISOString(),
      };
    }
    recent.push(now);
    await this.ctx.storage.put(WRITES_KEY, recent);
    return { allowed: true, limit: WRITE_LIMIT, remaining: WRITE_LIMIT - recent.length };
  }

  async viewDraft(): Promise<DraftView | null> {
    const draft = await this.loadDraft();
    return draft ? viewOf(draft) : null;
  }

  async addToDraft(input: AddToDraftInput): Promise<DraftResult> {
    const now = Date.now();
    const existing = await this.loadDraft(now);
    if (existing?.submitting) {
      return { ok: false, error: "This draft is frozen while its submit is in flight or its outcome is unknown. Call submit_draft again to finish it (it will not create a second order), or clear_draft to discard it, before editing." };
    }
    const draft: StoredDraft = existing ?? {
      draftId: crypto.randomUUID(),
      customerId: null,
      orderedOn: null,
      items: [],
      createdAt: now,
      updatedAt: now,
      submitting: false,
    };
    if (input.customerId !== undefined) draft.customerId = input.customerId;
    if (input.orderedOn !== undefined) draft.orderedOn = input.orderedOn;
    // Merge into a copy and validate the whole result first, so a refused
    // add leaves the stored draft exactly as it was.
    const items = draft.items.map(item => ({ ...item }));
    for (const line of input.items ?? []) {
      const found = items.find(item => item.productId === line.productId);
      if (found) found.quantity += line.quantity;
      else items.push({ ...line });
    }
    if (items.length > 20) {
      return { ok: false, error: "A draft holds at most 20 distinct products, like create_order. Remove lines by clearing the draft and starting again, or submit this draft first." };
    }
    const tooMany = items.find(item => item.quantity > 10000);
    if (tooMany) {
      return { ok: false, error: `Product ${tooMany.productId} would reach quantity ${tooMany.quantity}; the most one line can hold is 10000. Add fewer, or clear the draft and start again.` };
    }
    draft.items = items.sort((a, b) => a.productId - b.productId);
    draft.updatedAt = now;
    await this.ctx.storage.put(DRAFT_KEY, draft);
    // One alarm per object: each touch moves the clean-up to 24 hours after
    // the last edit. When nothing arrives, the object simply sleeps; the
    // alarm wakes it once to clear a stale draft.
    await this.ctx.storage.setAlarm(now + DRAFT_TTL_MS);
    return { ok: true, draft: viewOf(draft) };
  }

  async clearDraft(): Promise<{ cleared: boolean }> {
    const cleared = await this.ctx.storage.delete(DRAFT_KEY);
    await this.ctx.storage.deleteAlarm();
    return { cleared };
  }

  // Validate and freeze the draft for submit_draft. Freezing before the Neon
  // write is what makes the retry safe: if the order is saved but the reply
  // (or the clear) is lost, the draft still holds the exact same lines under
  // the exact same draftId, so create_order replays instead of duplicating.
  async prepareSubmit(orderedOn?: string): Promise<PrepareSubmitResult> {
    const draft = await this.loadDraft();
    if (!draft) {
      return { ok: false, error: "There is no draft to submit. Build one with add_to_draft first." };
    }
    if (draft.submitting && orderedOn !== undefined && orderedOn !== draft.orderedOn) {
      return { ok: false, error: "This draft's submit is already in flight or its outcome is unknown, so its date cannot change. Call submit_draft with no arguments to finish it, or clear_draft to discard it." };
    }
    if (!draft.submitting && orderedOn !== undefined) draft.orderedOn = orderedOn;
    const view = viewOf(draft);
    if (!view.complete) {
      // Not frozen: the user can still add what is missing. Persist a date
      // given with this call so it is not lost.
      if (orderedOn !== undefined) {
        draft.updatedAt = Date.now();
        await this.ctx.storage.put(DRAFT_KEY, draft);
        await this.ctx.storage.setAlarm(draft.updatedAt + DRAFT_TTL_MS);
      }
      return { ok: false, error: `The draft is not complete yet: it still needs ${view.missing.join(", ")}. Add the missing parts with add_to_draft, then submit again. Nothing was recorded.` };
    }
    draft.submitting = true;
    draft.updatedAt = Date.now();
    await this.ctx.storage.put(DRAFT_KEY, draft);
    await this.ctx.storage.setAlarm(draft.updatedAt + DRAFT_TTL_MS);
    return {
      ok: true,
      draftId: draft.draftId,
      customerId: draft.customerId as number,
      orderedOn: draft.orderedOn as string,
      items: draft.items,
    };
  }

  // The Neon write failed with a definite validation error (nothing was
  // saved), so unfreeze: the user can fix the draft and submit again.
  async abortSubmit(draftId: string): Promise<void> {
    const draft = await this.ctx.storage.get<StoredDraft>(DRAFT_KEY);
    if (!draft || draft.draftId !== draftId || !draft.submitting) return;
    draft.submitting = false;
    draft.updatedAt = Date.now();
    await this.ctx.storage.put(DRAFT_KEY, draft);
    await this.ctx.storage.setAlarm(draft.updatedAt + DRAFT_TTL_MS);
  }

  // Clear only the draft that was just submitted. If the user cleared it and
  // started a new draft while the submit ran, the new draft is untouched.
  async completeSubmit(draftId: string): Promise<{ cleared: boolean }> {
    const draft = await this.ctx.storage.get<StoredDraft>(DRAFT_KEY);
    if (!draft || draft.draftId !== draftId) return { cleared: false };
    await this.ctx.storage.delete(DRAFT_KEY);
    await this.ctx.storage.deleteAlarm();
    return { cleared: true };
  }

  // Clean up a draft left untouched for 24 hours. The alarm is set on every
  // touch, so it normally fires exactly when the draft goes stale; the age
  // check keeps it correct if it ever fires early (it then reschedules).
  async alarm(): Promise<void> {
    const now = Date.now();
    const draft = await this.ctx.storage.get<StoredDraft>(DRAFT_KEY);
    if (draft) {
      if (now - draft.updatedAt >= DRAFT_TTL_MS) {
        await this.ctx.storage.delete(DRAFT_KEY);
      } else {
        await this.ctx.storage.setAlarm(draft.updatedAt + DRAFT_TTL_MS);
        return;
      }
    }
    // Housekeeping while awake: forget rate-limit timestamps outside the
    // window. (Without a draft there is no alarm; the next checkWriteLimit
    // prunes the at most 20 stored timestamps itself.)
    const recent = ((await this.ctx.storage.get<number[]>(WRITES_KEY)) ?? [])
      .filter(at => now - at < WRITE_WINDOW_MS);
    if (recent.length) await this.ctx.storage.put(WRITES_KEY, recent);
    else await this.ctx.storage.delete(WRITES_KEY);
  }
}

// The one place a tool reaches the caller's object: the name is derived from
// the verified identity, never from tool input.
export function userStateFor(
  env: { USER_STATE: DurableObjectNamespace<UserState> },
  identity: Identity,
): DurableObjectStub<UserState> {
  return env.USER_STATE.getByName(tenantObjectName(identity));
}

// The error a model can act on: what happened, the limit, exactly when to
// try again, and that retrying sooner will not work.
export function rateLimitMessage(result: Extract<RateLimitResult, { allowed: false }>): string {
  return `Rate limit reached: at most ${result.limit} write-tool calls per minute per user, and you have used them all. `
    + `Wait until ${result.retryAt} (about ${result.retryAfterSeconds} seconds) and then try again; `
    + `retrying sooner will not work. Nothing was written by this call. Read-only tools still work meanwhile.`;
}
