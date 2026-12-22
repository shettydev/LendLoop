import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { env, internalAction, internalMutation, query, type MutationCtx } from "./_generated/server";
import { requireAdmin } from "./access";
import { today } from "./dates";
import { sign, SIGNATURE_HEADER } from "./signing";

const SECOND = 1000;
const RETRY_DELAYS = [30 * SECOND, 2 * 60 * SECOND, 8 * 60 * SECOND];
// Longer than every retry above plus n8n's own, so only a lost run gets here.
const EXPIRE_AFTER = 30 * 60 * SECOND;

// Saves the notification in the same transaction as the loan change, so neither exists without
// the other. n8n is called afterwards and can be down without blocking anyone.
export async function notify(
  ctx: MutationCtx,
  fields: Pick<Doc<"notifications">, "loanId" | "recipientId" | "kind">,
) {
  const id = await ctx.db.insert("notifications", {
    ...fields,
    day: today(),
    status: "pending",
    updatedAt: Date.now(),
  });
  await ctx.scheduler.runAfter(0, internal.notifications.dispatch, { id, attempt: 0 });
  await ctx.scheduler.runAfter(EXPIRE_AFTER, internal.notifications.giveUp, { id });
}

// Tells n8n that something happened. Only the ID is sent: n8n claims the details separately.
export const dispatch = internalAction({
  args: { id: v.id("notifications"), attempt: v.number() },
  handler: async (ctx, { id, attempt }) => {
    try {
      const body = JSON.stringify({ id, sentAt: Date.now() });
      const response = await fetch(env.N8N_WEBHOOK_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          [SIGNATURE_HEADER]: await sign(env.N8N_WEBHOOK_SECRET, body),
        },
        body,
        signal: AbortSignal.timeout(10 * SECOND),
      });
      if (!response.ok) throw new Error(`n8n answered ${response.status}`);
    } catch (error) {
      const reason = `Webhook failed: ${error instanceof Error ? error.message : "unknown error"}`;
      console.error(reason, { id, attempt });
      if (attempt < RETRY_DELAYS.length) {
        await ctx.scheduler.runAfter(RETRY_DELAYS[attempt], internal.notifications.dispatch, {
          id,
          attempt: attempt + 1,
        });
      } else {
        await ctx.runMutation(internal.notifications.giveUp, { id, error: reason });
      }
    }
  },
});

// Ends a notification nobody reported on, so it shows up as a problem instead of staying "pending".
export const giveUp = internalMutation({
  args: { id: v.id("notifications"), error: v.optional(v.string()) },
  handler: async (ctx, { id, error }) => {
    const notification = await ctx.db.get("notifications", id);
    if (notification?.status !== "pending") return;
    await ctx.db.patch("notifications", id, {
      status: notification.claimedBy ? "unconfirmed" : "failed",
      error: error ?? "n8n never reported a result",
      updatedAt: Date.now(),
    });
  },
});

// Only one n8n run can hold a notification. The same run may ask again (its request was retried),
// and a failed one can be picked up by a later run.
const claimable = (n: Doc<"notifications">, runId: string) =>
  n.status === "failed" || (n.status === "pending" && (!n.claimedBy || n.claimedBy === runId));

// The only place an email address leaves Convex: one recipient, only the fields the message uses.
async function claimed(ctx: MutationCtx, id: Id<"notifications">, runId: string) {
  await ctx.db.patch("notifications", id, { status: "pending", claimedBy: runId, error: undefined, updatedAt: Date.now() });
  await ctx.scheduler.runAfter(EXPIRE_AFTER, internal.notifications.giveUp, { id });

  const { loanId, recipientId, kind } = (await ctx.db.get("notifications", id))!;
  const loan = (await ctx.db.get("loans", loanId))!;
  const recipient = (await ctx.db.get("users", recipientId))!;
  const other = await ctx.db.get("users", recipientId === loan.ownerId ? loan.borrowerId : loan.ownerId);
  return {
    id,
    kind,
    to: recipient.email,
    neighbor: other?.displayName ?? "Your neighbor",
    toolName: loan.toolName,
    startDate: loan.startDate,
    endDate: loan.endDate,
  };
}

export const claim = internalMutation({
  args: { id: v.id("notifications"), runId: v.string() },
  handler: async (ctx, { id, runId }) => {
    const notification = await ctx.db.get("notifications", id);
    return notification && claimable(notification, runId) ? [await claimed(ctx, id, runId)] : [];
  },
});

// Finds overdue loans and claims today's reminder for each, in one transaction. Asking twice on the
// same day returns only what has not been sent.
export const claimOverdue = internalMutation({
  args: { runId: v.string() },
  handler: async (ctx, { runId }) => {
    const day = today();
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_status_end", (q) => q.eq("status", "approved").lt("endDate", day))
      // shortcut: 500 overdue loans per run; page through them past that.
      .take(500);

    const reminders = [];
    for (const loan of loans) {
      const existing = await ctx.db
        .query("notifications")
        .withIndex("by_loan_kind_day", (q) => q.eq("loanId", loan._id).eq("kind", "overdue").eq("day", day))
        .unique();
      if (existing && !claimable(existing, runId)) continue;
      const id =
        existing?._id ??
        (await ctx.db.insert("notifications", {
          loanId: loan._id,
          recipientId: loan.borrowerId,
          kind: "overdue",
          day,
          status: "pending",
          updatedAt: Date.now(),
        }));
      reminders.push(await claimed(ctx, id, runId));
    }
    return reminders;
  },
});

// Write-back from n8n. "sent" is final, so a repeated or late report changes nothing.
export const report = internalMutation({
  args: {
    id: v.id("notifications"),
    status: v.union(v.literal("sent"), v.literal("failed")),
    error: v.optional(v.string()),
  },
  handler: async (ctx, { id, status, error }) => {
    const notification = await ctx.db.get("notifications", id);
    if (!notification || notification.status === "sent" || notification.status === status) return;
    await ctx.db.patch("notifications", id, { status, error: error?.slice(0, 200), updatedAt: Date.now() });
  },
});

export const problems = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const found = await Promise.all(
      (["failed", "unconfirmed"] as const).map((status) =>
        ctx.db
          .query("notifications")
          .withIndex("by_status", (q) => q.eq("status", status))
          .order("desc")
          .take(20),
      ),
    );
    return Promise.all(
      found.flat().map(async ({ _id, loanId, kind, status, error, updatedAt }) => ({
        _id,
        kind,
        status,
        error,
        updatedAt,
        toolName: (await ctx.db.get("loans", loanId))?.toolName ?? "Unknown tool",
      })),
    );
  },
});
