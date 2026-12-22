import { ConvexError, v } from "convex/values";
import { internalMutation } from "./_generated/server";

const daysAgo = (days: number) => new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

// Demo neighbors, tools and one overdue loan. The app cannot create a loan that is already overdue,
// so this is how to try the reminder workflow. Pass your own email to be the late borrower:
// npx convex run seed:demo '{"email":"you@example.com"}'
export const demo = internalMutation({
  args: { email: v.optional(v.string()) },
  handler: async (ctx, { email }) => {
    const byEmail = (address: string) =>
      ctx.db
        .query("users")
        .withIndex("by_email", (q) => q.eq("email", address))
        .first();
    if (await byEmail("priya@lendloop.test")) throw new ConvexError("The demo data is already there.");

    const neighbor = (displayName: string, address: string, trusted: boolean) =>
      ctx.db.insert("users", {
        tokenIdentifier: `https://demo.lendloop.test|${address}`,
        displayName,
        email: address,
        role: "user",
        trusted,
      });
    const priya = await neighbor("Priya S.", "priya@lendloop.test", true);
    const marcus = await neighbor("Marcus W.", "marcus@lendloop.test", false);
    const borrowerId = email ? (await byEmail(email))?._id : marcus;
    if (!borrowerId) throw new ConvexError("Sign in to the app once with that email first.");

    const add = async (
      ownerId: typeof priya,
      name: string,
      category: "power tools" | "garden" | "kitchen" | "camping" | "other",
      condition: "like new" | "good" | "well used",
      description: string,
    ) => ctx.db.insert("tools", { ownerId, name, category, condition, description });

    await add(marcus, "Four-person tent", "camping", "good", "Goes up in ten minutes. Includes pegs and a groundsheet.");
    await add(marcus, "Pasta machine", "kitchen", "like new", "Clamps to the counter. Rolls and cuts tagliatelle.");
    await add(priya, "Hedge trimmer", "garden", "good", "Corded, 50 cm blade. Bring your own extension lead.");
    await add(priya, "Extension ladder", "other", "well used", "Reaches 5 m. Two people needed to carry it.");
    const sander = await add(priya, "Orbital sander", "power tools", "good", "With a dust bag and a pack of 120-grit discs.");

    await ctx.db.insert("loans", {
      toolId: sander,
      toolName: "Orbital sander",
      ownerId: priya,
      borrowerId,
      startDate: daysAgo(6),
      endDate: daysAgo(2),
      status: "approved",
    });
  },
});
