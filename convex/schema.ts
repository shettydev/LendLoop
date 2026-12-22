import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import { CATEGORIES, CONDITIONS } from "./options";

export const toolFields = {
  name: v.string(),
  category: v.union(...CATEGORIES.map((c) => v.literal(c))),
  condition: v.union(...CONDITIONS.map((c) => v.literal(c))),
  description: v.string(),
};

export default defineSchema({
  users: defineTable({
    tokenIdentifier: v.string(),
    // "Priya S.", the only form of the name we keep.
    displayName: v.string(),
    // Personal data. Leaves Convex only when n8n claims a notification.
    email: v.string(),
    role: v.union(v.literal("user"), v.literal("admin")),
    trusted: v.boolean(),
  })
    .index("by_token", ["tokenIdentifier"])
    .index("by_email", ["email"]),

  tools: defineTable({ ...toolFields, ownerId: v.id("users") })
    .index("by_owner", ["ownerId"])
    .index("by_category", ["category"]),

  // A borrow request and the loan it becomes are the same record.
  loans: defineTable({
    toolId: v.id("tools"),
    toolName: v.string(), // Kept so history survives the listing.
    ownerId: v.id("users"),
    borrowerId: v.id("users"),
    startDate: v.string(),
    endDate: v.string(),
    status: v.union(
      v.literal("requested"),
      v.literal("approved"),
      v.literal("declined"),
      v.literal("cancelled"),
      v.literal("returned"),
    ),
  })
    .index("by_tool_status", ["toolId", "status"])
    .index("by_owner", ["ownerId", "status"])
    .index("by_borrower", ["borrowerId", "status"])
    .index("by_status_end", ["status", "endDate"]),

  // Outbox for n8n and the activity log shown on each loan.
  notifications: defineTable({
    loanId: v.id("loans"),
    recipientId: v.id("users"),
    kind: v.union(
      v.literal("requested"),
      v.literal("approved"),
      v.literal("declined"),
      v.literal("cancelled"),
      v.literal("returned"),
      v.literal("overdue"),
    ),
    day: v.string(), // With loanId and kind, makes a reminder unique per day.
    status: v.union(
      v.literal("pending"),
      v.literal("sent"),
      v.literal("failed"),
      // n8n claimed it but never reported back. It may have been sent, so it is not retried.
      v.literal("unconfirmed"),
      // The loan moved on before the email went out, so it would only confuse.
      v.literal("skipped"),
    ),
    claimedBy: v.optional(v.string()),
    error: v.optional(v.string()),
    updatedAt: v.number(),
  })
    .index("by_loan", ["loanId"])
    .index("by_loan_kind_day", ["loanId", "kind", "day"])
    .index("by_status", ["status"]),
});
