import { convexTest } from "convex-test";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import schema from "./schema";

const modules = import.meta.glob(["./**/*.ts", "./_generated/*.js", "!./**/*.test.ts"]);

export const DAY = 24 * 60 * 60 * 1000;
export const daysFromNow = (days: number) => new Date(Date.now() + days * DAY).toISOString().slice(0, 10);

const drill = {
  name: "Cordless drill",
  category: "power tools" as const,
  condition: "good" as const,
  description: "18V, two batteries",
};

// A lender with one tool, a borrower, a bystander and an admin.
export async function neighborhood() {
  const t = convexTest(schema, modules);
  const signIn = async (name: string) => {
    const user = t.withIdentity({
      name,
      email: `${name.split(" ")[0].toLowerCase()}@example.com`,
      emailVerified: true,
    });
    await user.mutation(api.users.store, {});
    return user;
  };
  const [lender, borrower, bystander, admin] = [
    await signIn("Lena Park"),
    await signIn("Bo Reyes"),
    await signIn("Sam Cole"),
    await signIn("Ada Quinn"),
  ];
  await t.run(async (ctx) => {
    const user = (await ctx.db.query("users").collect()).find((u) => u.email === "ada@example.com")!;
    await ctx.db.patch("users", user._id, { role: "admin" });
  });
  const toolId = await lender.mutation(api.tools.create, drill);

  const request = (from = 1, to = 3, who = borrower) =>
    who.mutation(api.loans.request, { toolId, startDate: daysFromNow(from), endDate: daysFromNow(to) });
  const act = (who: typeof lender, loanId: Id<"loans">, action: "approve" | "decline" | "cancel" | "return") =>
    who.mutation(api.loans.act, { loanId, action });
  // Requests cannot start in the past, so tests move an approved loan back in time.
  const overdueLoan = async () => {
    const loanId = await request();
    await act(lender, loanId, "approve");
    await t.run((ctx) => ctx.db.patch("loans", loanId, { startDate: daysFromNow(-5), endDate: daysFromNow(-2) }));
    return loanId;
  };

  return { t, lender, borrower, bystander, admin, toolId, drill, request, act, overdueLoan };
}
