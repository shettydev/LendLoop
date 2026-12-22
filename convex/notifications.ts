import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import { env, internalAction, internalMutation, query, type MutationCtx } from "./_generated/server";
import { requireAdmin } from "./access";
import { today } from "./dates";
import { sign, SIGNATURE_HEADER } from "./signing";

const SECOND = 1000;
const RETRY_DELAYS = [30 * SECOND, 2 * 60 * SECOND, 8 * 60 * SECOND];
// Longer than every retry above plus n8n's own, so only a lost run gets here.
const EXPIRE_AFTER = 30 * 60 * SECOND;

type NewNotification = Pick<Doc<"notifications">, "loanId" | "recipientId" | "kind">;

async function enqueue(ctx: MutationCtx, fields: NewNotification) {
  const id = await ctx.db.insert("notifications", {
    ...fields,
    day: today(),
    status: "pending",
    updatedAt: Date.now(),
  });
  await ctx.scheduler.runAfter(EXPIRE_AFTER, internal.notifications.giveUp, { id });
  return id;
}

// Saves the notification in the same transaction as the loan change, so neither exists without
// the other. n8n is called afterwards and can be down without blocking anyone.
export async function notify(ctx: MutationCtx, fields: NewNotification) {
  const id = await enqueue(ctx, fields);
  await ctx.scheduler.runAfter(0, internal.notifications.dispatch, { id, attempt: 0 });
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

// Gives one n8n run the right to send a notification, and the details to do it. Everyone else gets
// an empty list, so repeated webhooks, overlapping runs and restarted runs never email twice.
// This is the only place an email address leaves Convex.
export const claim = internalMutation({
  args: { id: v.id("notifications"), runId: v.string() },
  handler: async (ctx, { id, runId }) => {
    const notification = await ctx.db.get("notifications", id);
    if (!notification) return [];
    const { status, claimedBy, loanId, recipientId, kind } = notification;
    // The same run may ask again: its first request may have been answered without it noticing.
    if (status !== "failed" && !(status === "pending" && (!claimedBy || claimedBy === runId))) return [];

    const loan = (await ctx.db.get("loans", loanId))!;
    const outdated =
      (kind === "requested" && loan.status !== "requested") || (kind === "overdue" && loan.status !== "approved");
    await ctx.db.patch("notifications", id, {
      status: outdated ? "skipped" : "pending",
      claimedBy: runId,
      error: undefined,
      updatedAt: Date.now(),
    });
    if (outdated) return [];
    await ctx.scheduler.runAfter(EXPIRE_AFTER, internal.notifications.giveUp, { id });

    const recipient = (await ctx.db.get("users", recipientId))!;
    const neighbor = await ctx.db.get("users", recipientId === loan.ownerId ? loan.borrowerId : loan.ownerId);
    return [
      {
        id,
        kind,
        to: recipient.email,
        neighbor: neighbor?.displayName ?? "Your neighbor",
        toolName: loan.toolName,
        startDate: loan.startDate,
        endDate: loan.endDate,
      },
    ];
  },
});

// Finds overdue loans and returns the IDs of today's reminders that still need sending. Each loan
// gets one reminder per day, however often this is called.
export const overdue = internalMutation({
  args: {},
  handler: async (ctx) => {
    const day = today();
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_status_end", (q) => q.eq("status", "approved").lt("endDate", day))
      // shortcut: 500 overdue loans per run; page through them past that.
      .take(500);

    const reminders = [];
    for (const { _id: loanId, borrowerId } of loans) {
      const existing = await ctx.db
        .query("notifications")
        .withIndex("by_loan_kind_day", (q) => q.eq("loanId", loanId).eq("kind", "overdue").eq("day", day))
        .unique();
      if (!existing) {
        reminders.push({ id: await enqueue(ctx, { loanId, recipientId: borrowerId, kind: "overdue" }) });
      } else if (existing.status === "failed" || (existing.status === "pending" && !existing.claimedBy)) {
        reminders.push({ id: existing._id });
      }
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
