import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import { daysFromNow, neighborhood } from "./test.setup";

// Scheduled webhooks are covered in automation.test.ts. Fake timers keep them from firing here.
beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe("signed out", () => {
  test("sees only the name and category of available tools", async () => {
    const { t, lender, request, act } = await neighborhood();
    expect(await t.query(api.tools.listPublic, {})).toEqual([{ name: "Cordless drill", category: "power tools" }]);

    await act(lender, await request(), "approve");
    expect(await t.query(api.tools.listPublic, {})).toEqual([]);
  });

  test("cannot call anything else", async () => {
    const { t, toolId, drill, request } = await neighborhood();
    const loanId = await request();
    const { ownerId: userId } = (await t.run((ctx) => ctx.db.get("tools", toolId)))!;
    const calls = [
      () => t.query(api.users.me, {}),
      () => t.query(api.tools.list, {}),
      () => t.query(api.tools.mine, {}),
      () => t.query(api.loans.mine, {}),
      () => t.query(api.loans.incoming, {}),
      () => t.query(api.loans.all, {}),
      () => t.query(api.notifications.problems, {}),
      () => t.mutation(api.users.store, {}),
      () => t.mutation(api.users.setTrusted, { userId, trusted: true }),
      () => t.mutation(api.tools.create, drill),
      () => t.mutation(api.tools.update, { toolId, ...drill }),
      () => t.mutation(api.tools.remove, { toolId }),
      () => t.mutation(api.tools.adminRemove, { toolId }),
      () => t.mutation(api.loans.request, { toolId, startDate: daysFromNow(9), endDate: daysFromNow(9) }),
      () => t.mutation(api.loans.act, { loanId, action: "approve" }),
    ];
    for (const call of calls) await expect(call(), String(call)).rejects.toThrow("Sign in to continue");
  });
});

describe("users", () => {
  test("cannot change someone else's listing", async () => {
    const { bystander, admin, toolId, drill } = await neighborhood();
    for (const user of [bystander, admin]) {
      await expect(user.mutation(api.tools.update, { toolId, ...drill })).rejects.toThrow("your listings");
      await expect(user.mutation(api.tools.remove, { toolId })).rejects.toThrow("your listings");
    }
  });

  test("cannot use admin functions", async () => {
    const { t, lender, toolId } = await neighborhood();
    const { ownerId: userId } = (await t.run((ctx) => ctx.db.get("tools", toolId)))!;
    await expect(lender.mutation(api.users.setTrusted, { userId, trusted: true })).rejects.toThrow("Admins only");
    await expect(lender.mutation(api.tools.adminRemove, { toolId })).rejects.toThrow("Admins only");
    await expect(lender.query(api.loans.all, {})).rejects.toThrow("Admins only");
    await expect(lender.query(api.notifications.problems, {})).rejects.toThrow("Admins only");
  });

  test("signing in again never resets a role", async () => {
    const { admin } = await neighborhood();
    await admin.mutation(api.users.store, {});
    expect(await admin.query(api.users.me, {})).toEqual({ displayName: "Ada Q.", role: "admin" });
  });

  test("need a verified email, and keep names with rare characters", async () => {
    const { t } = await neighborhood();
    const sneaky = t.withIdentity({ name: "Not Lena", email: "lena@example.com", emailVerified: false });
    await expect(sneaky.mutation(api.users.store, {})).rejects.toThrow("Verify your email");

    const taro = t.withIdentity({ name: "Taro 𠮷田", email: "taro@example.com", emailVerified: true });
    await taro.mutation(api.users.store, {});
    expect((await taro.query(api.users.me, {}))?.displayName).toBe("Taro 𠮷.");
  });

  test("never receive an email address", async () => {
    const { lender, borrower, admin, request } = await neighborhood();
    await request();
    const seen = await Promise.all([
      borrower.query(api.tools.list, {}),
      lender.query(api.tools.mine, {}),
      borrower.query(api.loans.mine, {}),
      lender.query(api.loans.incoming, {}),
      admin.query(api.loans.all, {}),
      admin.query(api.users.me, {}),
    ]);
    expect(JSON.stringify(seen)).not.toContain("@example.com");
  });

  test("see only loans they are part of", async () => {
    const { lender, borrower, bystander, request } = await neighborhood();
    await request();
    expect(await borrower.query(api.loans.mine, {})).toHaveLength(1);
    expect(await lender.query(api.loans.incoming, {})).toHaveLength(1);
    expect(await bystander.query(api.loans.mine, {})).toHaveLength(0);
    expect(await bystander.query(api.loans.incoming, {})).toHaveLength(0);
  });
});

describe("admin", () => {
  test("can mark a lender as trusted", async () => {
    const { t, admin, borrower, toolId } = await neighborhood();
    const { ownerId: userId } = (await t.run((ctx) => ctx.db.get("tools", toolId)))!;
    await admin.mutation(api.users.setTrusted, { userId, trusted: true });
    expect((await borrower.query(api.tools.list, {}))[0].ownerTrusted).toBe(true);
  });

  test("can remove a lent-out listing without losing the loan", async () => {
    const { lender, admin, toolId, request, act } = await neighborhood();
    const loanId = await request();
    await act(lender, loanId, "approve");

    await expect(lender.mutation(api.tools.remove, { toolId })).rejects.toThrow("lent out");
    await admin.mutation(api.tools.adminRemove, { toolId });

    await act(lender, loanId, "return");
    expect(await lender.query(api.loans.incoming, {})).toMatchObject([
      { toolName: "Cordless drill", status: "returned" },
    ]);
  });
});

describe("listings", () => {
  test("filter by category and reject bad input", async () => {
    const { lender, drill } = await neighborhood();
    await lender.mutation(api.tools.create, { ...drill, name: "  Tent \n (4p) ", category: "camping" });
    expect(await lender.query(api.tools.list, { category: "camping" })).toMatchObject([{ name: "Tent (4p)" }]);
    await expect(lender.mutation(api.tools.create, { ...drill, name: "   " })).rejects.toThrow("Name is required");
    await expect(lender.mutation(api.tools.create, { ...drill, description: "x".repeat(301) })).rejects.toThrow("300");
  });

  test("deleting one declines its open requests", async () => {
    const { lender, borrower, toolId, request } = await neighborhood();
    await request();
    await lender.mutation(api.tools.remove, { toolId });
    expect(await borrower.query(api.loans.mine, {})).toMatchObject([{ status: "declined" }]);
  });
});

describe("loans", () => {
  test("only the right person can take each step, once", async () => {
    const { lender, borrower, bystander, admin, request, act } = await neighborhood();
    const loanId = await request();
    for (const user of [borrower, bystander, admin]) {
      await expect(act(user, loanId, "approve")).rejects.toThrow("can't do that");
      await expect(act(user, loanId, "decline")).rejects.toThrow("can't do that");
    }
    await expect(act(lender, loanId, "cancel")).rejects.toThrow("can't do that");
    await expect(act(lender, loanId, "return")).rejects.toThrow("already requested");

    await act(lender, loanId, "approve");
    await expect(act(lender, loanId, "approve")).rejects.toThrow("already approved");
    await expect(act(borrower, loanId, "cancel")).rejects.toThrow("already approved");
    await expect(act(borrower, loanId, "return")).rejects.toThrow("can't do that");
    await act(lender, loanId, "return");
  });

  test("reject bad dates, own tools and repeat requests", async () => {
    const { lender, request } = await neighborhood();
    await expect(request(-1, 2)).rejects.toThrow("in the past");
    await expect(request(3, 1)).rejects.toThrow("before the start");
    await expect(request(1, 2, lender)).rejects.toThrow("your own tool");
    await request(1, 2);
    await expect(request(8, 9)).rejects.toThrow("already have an open request");
  });

  test("reject dates that do not exist", async () => {
    const { borrower, toolId } = await neighborhood();
    for (const startDate of ["2999-02-30", "2999-1-1", "soon"]) {
      await expect(
        borrower.mutation(api.loans.request, { toolId, startDate, endDate: "2999-03-01" }),
      ).rejects.toThrow("Pick a start and end date");
    }
  });

  test("cannot overlap an approved loan", async () => {
    const { lender, bystander, request, act } = await neighborhood();
    const first = await request(2, 4);
    const rival = await request(4, 6, bystander);
    await act(lender, first, "approve");

    await expect(act(lender, rival, "approve")).rejects.toThrow("already booked");
    await act(lender, rival, "decline");
    await expect(request(4, 5, bystander)).rejects.toThrow("already booked");
    await request(5, 6, bystander);
  });

  test("stay visible to the lender however many closed requests there are", async () => {
    const { lender, borrower, bystander, request, act } = await neighborhood();
    const active = await request(1, 2, bystander);
    await act(lender, active, "approve");
    for (let i = 0; i < 101; i++) await act(borrower, await request(5, 6), "cancel");

    const incoming = await lender.query(api.loans.incoming, {});
    expect(incoming[0]).toMatchObject({ _id: active, status: "approved" });
    expect(incoming).toHaveLength(101);
  });

  test("a late tool blocks new loans until it is returned", async () => {
    const { lender, bystander, request, act, overdueLoan } = await neighborhood();
    const late = await overdueLoan();
    await expect(request(0, 1, bystander)).rejects.toThrow("already booked");
    await act(lender, late, "return");
    await request(0, 1, bystander);
  });
});

test("roles change only through the internal function", async () => {
  const { t, lender } = await neighborhood();
  await t.mutation(internal.users.setRole, { email: "lena@example.com", role: "admin" });
  expect((await lender.query(api.users.me, {}))?.role).toBe("admin");
  await expect(t.mutation(internal.users.setRole, { email: "nobody@example.com", role: "admin" })).rejects.toThrow();
});
