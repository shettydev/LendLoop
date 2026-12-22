import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { requireAdmin, requireUser } from "./access";
import { applyAction, approvedLoans } from "./loans";
import { toolFields } from "./schema";

// shortcut: lists show the newest 200 tools; switch to usePaginatedQuery past that.
const LIMIT = 200;

async function toolView(ctx: QueryCtx, tool: Doc<"tools">, viewerId: Id<"users">) {
  const owner = await ctx.db.get("users", tool.ownerId);
  const loans = await approvedLoans(ctx, tool._id);
  return {
    _id: tool._id,
    name: tool.name,
    category: tool.category,
    condition: tool.condition,
    description: tool.description,
    ownerId: tool.ownerId,
    ownerName: owner?.displayName ?? "Former neighbor",
    ownerTrusted: owner?.trusted ?? false,
    isMine: tool.ownerId === viewerId,
    // Dates only. Who borrowed it is between the lender and the borrower.
    booked: loans
      .map(({ startDate, endDate }) => ({ startDate, endDate }))
      .sort((a, b) => a.startDate.localeCompare(b.startDate)),
  };
}

// The only function that works signed out: names and categories, nothing else. Booked tools are
// left out entirely, so nobody can work out from here when a tool is away.
export const listPublic = query({
  args: {},
  handler: async (ctx) => {
    const tools = await ctx.db.query("tools").order("desc").take(LIMIT);
    const available = [];
    for (const tool of tools) {
      if ((await approvedLoans(ctx, tool._id)).length === 0) {
        available.push({ name: tool.name, category: tool.category });
      }
    }
    return available;
  },
});

export const list = query({
  args: { category: v.optional(toolFields.category) },
  handler: async (ctx, { category }) => {
    const user = await requireUser(ctx);
    const tools = category
      ? ctx.db.query("tools").withIndex("by_category", (q) => q.eq("category", category))
      : ctx.db.query("tools");
    return Promise.all((await tools.order("desc").take(LIMIT)).map((t) => toolView(ctx, t, user._id)));
  },
});

export const mine = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    const tools = await ctx.db
      .query("tools")
      .withIndex("by_owner", (q) => q.eq("ownerId", user._id))
      .order("desc")
      .take(LIMIT);
    return Promise.all(tools.map((t) => toolView(ctx, t, user._id)));
  },
});

function clean(value: string, label: string, max: number) {
  const text = value.trim().replace(/\s+/g, " ");
  if (!text) throw new ConvexError(`${label} is required.`);
  if (text.length > max) throw new ConvexError(`${label} must be ${max} characters or fewer.`);
  return text;
}

const cleanFields = <T extends { name: string; description: string }>(fields: T) => ({
  ...fields,
  name: clean(fields.name, "Name", 60),
  description: clean(fields.description, "Description", 300),
});

export const create = mutation({
  args: toolFields,
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    return await ctx.db.insert("tools", { ...cleanFields(args), ownerId: user._id });
  },
});

async function requireOwnTool(ctx: QueryCtx, toolId: Id<"tools">) {
  const user = await requireUser(ctx);
  const tool = await ctx.db.get("tools", toolId);
  if (!tool || tool.ownerId !== user._id) throw new ConvexError("That isn't one of your listings.");
  return tool;
}

export const update = mutation({
  args: { toolId: v.id("tools"), ...toolFields },
  handler: async (ctx, { toolId, ...fields }) => {
    await requireOwnTool(ctx, toolId);
    await ctx.db.patch("tools", toolId, cleanFields(fields));
  },
});

async function deleteTool(ctx: MutationCtx, toolId: Id<"tools">) {
  const open = await ctx.db
    .query("loans")
    .withIndex("by_tool_status", (q) => q.eq("toolId", toolId).eq("status", "requested"))
    .collect();
  for (const loan of open) await applyAction(ctx, loan, "decline");
  await ctx.db.delete("tools", toolId);
}

export const remove = mutation({
  args: { toolId: v.id("tools") },
  handler: async (ctx, { toolId }) => {
    await requireOwnTool(ctx, toolId);
    if ((await approvedLoans(ctx, toolId)).length > 0) {
      throw new ConvexError("This tool is lent out. Mark the loan returned first.");
    }
    await deleteTool(ctx, toolId);
  },
});

// Works even while the tool is lent out. The loan stays open until the lender closes it.
export const adminRemove = mutation({
  args: { toolId: v.id("tools") },
  handler: async (ctx, { toolId }) => {
    await requireAdmin(ctx);
    if (await ctx.db.get("tools", toolId)) await deleteTool(ctx, toolId);
  },
});
