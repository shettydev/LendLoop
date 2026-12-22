import { ConvexError, v } from "convex/values";
import { internalMutation, mutation, query } from "./_generated/server";
import { findUser, requireAdmin } from "./access";

export const me = query({
  args: {},
  handler: async (ctx) => {
    const user = await findUser(ctx);
    return user && { displayName: user.displayName, role: user.role };
  },
});

// Called after sign-in. Takes no arguments: everything comes from the verified token.
export const store = mutation({
  args: {},
  handler: async (ctx) => {
    const existing = await findUser(ctx);
    const identity = (await ctx.auth.getUserIdentity())!;
    if (!identity.email) {
      throw new ConvexError("The sign-in token has no email. Check the Clerk setup in the README.");
    }

    // Notifications go to this address, and roles are granted by it, so it must belong to the caller.
    if (!identity.emailVerified) throw new ConvexError("Verify your email address to continue.");

    const [first, ...rest] = (identity.name ?? "").split(/\s+/).filter(Boolean);
    const [initial] = rest.at(-1) ?? ""; // Destructuring keeps characters like 𠮷 whole.
    const displayName = first ? (initial ? `${first} ${initial}.` : first) : "Neighbor";
    const profile = { displayName, email: identity.email };

    if (!existing) {
      await ctx.db.insert("users", {
        ...profile,
        tokenIdentifier: identity.tokenIdentifier,
        role: "user",
        trusted: false,
      });
    } else if (existing.displayName !== displayName || existing.email !== identity.email) {
      await ctx.db.patch("users", existing._id, profile);
    }
  },
});

export const setTrusted = mutation({
  args: { userId: v.id("users"), trusted: v.boolean() },
  handler: async (ctx, { userId, trusted }) => {
    await requireAdmin(ctx);
    await ctx.db.patch("users", userId, { trusted });
  },
});

// Internal on purpose: roles change only from the CLI or dashboard.
// npx convex run users:setRole '{"email":"you@example.com","role":"admin"}'
export const setRole = internalMutation({
  args: { email: v.string(), role: v.union(v.literal("user"), v.literal("admin")) },
  handler: async (ctx, { email, role }) => {
    const users = await ctx.db
      .query("users")
      .withIndex("by_email", (q) => q.eq("email", email))
      .take(2);
    if (users.length !== 1) throw new ConvexError(`Expected exactly one user with that email, found ${users.length === 0 ? "none" : "several"}.`);
    await ctx.db.patch("users", users[0]._id, { role });
  },
});
