import type { OrderedQuery } from "convex/server";
import { ConvexError, v } from "convex/values";
import type { DataModel, Doc, Id } from "./_generated/dataModel";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { requireAdmin, requireUser } from "./access";
import { isDate, today } from "./dates";
import { notify } from "./notifications";

// Every status change after the request: who may do it, from which status, and who hears about it.
const ACTIONS = {
  approve: { by: "ownerId", from: "requested", to: "approved", tell: "borrowerId" },
  decline: { by: "ownerId", from: "requested", to: "declined", tell: "borrowerId" },
  cancel: { by: "borrowerId", from: "requested", to: "cancelled", tell: "ownerId" },
  return: { by: "ownerId", from: "approved", to: "returned", tell: "borrowerId" },
} as const;

export async function applyAction(ctx: MutationCtx, loan: Doc<"loans">, action: keyof typeof ACTIONS) {
  const { to, tell } = ACTIONS[action];
  await ctx.db.patch("loans", loan._id, { status: to });
  await notify(ctx, { loanId: loan._id, recipientId: loan[tell], kind: to });
}

export function approvedLoans(ctx: QueryCtx, toolId: Id<"tools">) {
  return ctx.db
    .query("loans")
    .withIndex("by_tool_status", (q) => q.eq("toolId", toolId).eq("status", "approved"))
    .collect();
}

async function requireFree(ctx: QueryCtx, { toolId, startDate, endDate }: Pick<Doc<"loans">, "toolId" | "startDate" | "endDate">) {
  const day = today();
  const clash = (await approvedLoans(ctx, toolId)).find((loan) => {
    // A late tool is still out, so it blocks up to today.
    const busyUntil = loan.endDate > day ? loan.endDate : day;
    return startDate <= busyUntil && endDate >= loan.startDate;
  });
  if (clash) throw new ConvexError("This tool is already booked for some of those days.");
}

export const request = mutation({
  args: { toolId: v.id("tools"), startDate: v.string(), endDate: v.string() },
  handler: async (ctx, { toolId, startDate, endDate }) => {
    const user = await requireUser(ctx);
    const tool = await ctx.db.get("tools", toolId);
    if (!tool) throw new ConvexError("This tool is no longer listed.");
    if (tool.ownerId === user._id) throw new ConvexError("This is your own tool.");

    if (!isDate(startDate) || !isDate(endDate)) throw new ConvexError("Pick a start and end date.");
    if (startDate < today()) throw new ConvexError("The start date is in the past.");
    if (endDate < startDate) throw new ConvexError("The end date is before the start date.");
    await requireFree(ctx, { toolId, startDate, endDate });

    const open = await ctx.db
      .query("loans")
      .withIndex("by_tool_status", (q) => q.eq("toolId", toolId).eq("status", "requested"))
      .collect();
    if (open.some((loan) => loan.borrowerId === user._id)) {
      throw new ConvexError("You already have an open request for this tool.");
    }

    const loanId = await ctx.db.insert("loans", {
      toolId,
      toolName: tool.name,
      ownerId: tool.ownerId,
      borrowerId: user._id,
      startDate,
      endDate,
      status: "requested",
    });
    await notify(ctx, { loanId, recipientId: tool.ownerId, kind: "requested" });
    return loanId;
  },
});

export const act = mutation({
  args: {
    loanId: v.id("loans"),
    action: v.union(v.literal("approve"), v.literal("decline"), v.literal("cancel"), v.literal("return")),
  },
  handler: async (ctx, { loanId, action }) => {
    const user = await requireUser(ctx);
    const loan = await ctx.db.get("loans", loanId);
    const { by, from } = ACTIONS[action];
    if (!loan || loan[by] !== user._id) throw new ConvexError("You can't do that on this request.");
    if (loan.status !== from) throw new ConvexError(`This request is already ${loan.status}.`);
    if (action === "approve") {
      if (loan.endDate < today()) throw new ConvexError("These dates have passed.");
      await requireFree(ctx, loan);
    }
    await applyAction(ctx, loan, action);
  },
});

async function loanView(ctx: QueryCtx, loan: Doc<"loans">) {
  const [lender, borrower, activity] = await Promise.all([
    ctx.db.get("users", loan.ownerId),
    ctx.db.get("users", loan.borrowerId),
    ctx.db
      .query("notifications")
      .withIndex("by_loan", (q) => q.eq("loanId", loan._id))
      .order("desc")
      .take(3),
  ]);
  return {
    _id: loan._id,
    toolName: loan.toolName,
    startDate: loan.startDate,
    endDate: loan.endDate,
    status: loan.status,
    lenderName: lender?.displayName ?? "Former neighbor",
    borrowerName: borrower?.displayName ?? "Former neighbor",
    activity: activity.map(({ _id, kind, status, updatedAt }) => ({ _id, kind, status, updatedAt })),
  };
}

// shortcut: each view shows up to 100 loans per open status and the newest 100 closed ones;
// paginate past that.
const LIMIT = 100;

// Open loans come first and have their own limit, so closed ones can never push them out of view.
async function loanViews(
  ctx: QueryCtx,
  withStatus: (status: Doc<"loans">["status"]) => OrderedQuery<DataModel["loans"]>,
) {
  const [requested, approved, ...closed] = await Promise.all(
    (["requested", "approved", "declined", "cancelled", "returned"] as const).map((status) =>
      withStatus(status).take(LIMIT),
    ),
  );
  const newestClosed = closed
    .flat()
    .sort((a, b) => b._creationTime - a._creationTime)
    .slice(0, LIMIT);
  return Promise.all([...requested, ...approved, ...newestClosed].map((loan) => loanView(ctx, loan)));
}

export const mine = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    return loanViews(ctx, (status) =>
      ctx.db
        .query("loans")
        .withIndex("by_borrower", (q) => q.eq("borrowerId", user._id).eq("status", status))
        .order("desc"),
    );
  },
});

export const incoming = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    return loanViews(ctx, (status) =>
      ctx.db
        .query("loans")
        .withIndex("by_owner", (q) => q.eq("ownerId", user._id).eq("status", status))
        .order("desc"),
    );
  },
});

export const all = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    return loanViews(ctx, (status) =>
      ctx.db
        .query("loans")
        .withIndex("by_status_end", (q) => q.eq("status", status))
        .order("desc"),
    );
  },
});
