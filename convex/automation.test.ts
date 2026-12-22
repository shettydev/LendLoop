import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api } from "./_generated/api";
import { sign } from "./signing";
import { neighborhood } from "./test.setup";

const WEBHOOK_SECRET = "convex-to-n8n";
const CALLBACK_SECRET = "n8n-to-convex";
const webhook = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubEnv("N8N_WEBHOOK_URL", "http://n8n.test/webhook");
  vi.stubEnv("N8N_WEBHOOK_SECRET", WEBHOOK_SECRET);
  vi.stubEnv("N8N_CALLBACK_SECRET", CALLBACK_SECRET);
  vi.stubGlobal("fetch", webhook.mockReset().mockImplementation(async () => new Response(null, { status: 202 })));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function setup() {
  const hood = await neighborhood();
  const { t } = hood;
  // Calls Convex the way n8n does.
  const call = async (
    path: string,
    fields: object,
    { secret = CALLBACK_SECRET, sentAt = Date.now(), signedPath = path } = {},
  ) => {
    const body = JSON.stringify({ ...fields, path: signedPath, sentAt });
    const response = await t.fetch(path, {
      method: "POST",
      headers: { "x-lendloop-signature": await sign(secret, body) },
      body,
    });
    return { status: response.status, result: (await response.json()).result };
  };
  const notifications = () => t.run((ctx) => ctx.db.query("notifications").collect());
  // Two minutes at a time, so retries happen before the 30-minute expiry as they do in real life.
  const runScheduled = () => t.finishAllScheduledFunctions(() => vi.advanceTimersByTime(120_000));
  return { ...hood, call, notifications, runScheduled };
}

describe("signatures", () => {
  test("reject a wrong secret, an old request, another endpoint's request and no signature", async () => {
    const { t, call } = await setup();
    const run = {};
    expect((await call("/n8n/overdue", run)).status).toBe(200);
    expect((await call("/n8n/overdue", run, { secret: WEBHOOK_SECRET })).status).toBe(401);
    expect((await call("/n8n/overdue", run, { sentAt: Date.now() - 6 * 60_000 })).status).toBe(401);
    expect((await call("/n8n/overdue", run, { signedPath: "/n8n/report" })).status).toBe(401);
    expect((await t.fetch("/n8n/overdue", { method: "POST", body: "{}" })).status).toBe(401);
  });

  test("the webhook is signed and carries no personal data", async () => {
    const { request, notifications, runScheduled } = await setup();
    await request();
    await runScheduled();

    const [, init] = webhook.mock.calls[0];
    const body = String(init!.body);
    expect(new Headers(init!.headers).get("x-lendloop-signature")).toBe(await sign(WEBHOOK_SECRET, body));
    expect(Object.keys(JSON.parse(body)).sort()).toEqual(["id", "sentAt"]);
    expect(JSON.parse(body).id).toBe((await notifications())[0]._id);
  });
});

describe("request notifications", () => {
  test("tell the other person about every status change", async () => {
    const { t, lender, borrower, request, act, notifications } = await setup();
    const first = await request();
    await act(borrower, first, "cancel");
    const second = await request();
    await act(lender, second, "approve");
    await act(lender, second, "return");
    await act(lender, await request(), "decline");

    const emails = await t.run(async (ctx) =>
      Promise.all(
        (await ctx.db.query("notifications").collect()).map(
          async (n) => `${n.kind} → ${(await ctx.db.get("users", n.recipientId))!.email.split("@")[0]}`,
        ),
      ),
    );
    expect(emails).toEqual([
      "requested → lena",
      "cancelled → lena",
      "requested → lena",
      "approved → bo",
      "returned → bo",
      "requested → lena",
      "declined → bo",
    ]);
    expect(await notifications()).toHaveLength(7);
  });

  test("can be claimed by one run, which gets only what the message needs", async () => {
    const { request, call, notifications } = await setup();
    await request();
    const [{ _id: id }] = await notifications();

    const { result } = await call("/n8n/claim", { id, runId: "run-1" });
    expect(Object.keys(result[0]).sort()).toEqual(
      ["endDate", "id", "kind", "neighbor", "startDate", "to", "toolName"].sort(),
    );
    expect(result[0]).toMatchObject({ kind: "requested", to: "lena@example.com", neighbor: "Bo R." });

    expect((await call("/n8n/claim", { id, runId: "run-2" })).result).toEqual([]);
    expect((await call("/n8n/claim", { id, runId: "run-1" })).result).toHaveLength(1);
    await call("/n8n/report", { id, status: "sent" });
    expect((await call("/n8n/claim", { id, runId: "run-1" })).result).toEqual([]);
  });

  test("retry when n8n is down, then show as failed", async () => {
    const { admin, request, notifications, runScheduled } = await setup();
    webhook.mockImplementation(async () => new Response(null, { status: 503 }));
    await request();
    await runScheduled();

    expect(webhook).toHaveBeenCalledTimes(4);
    expect(await notifications()).toMatchObject([{ status: "failed", error: "Webhook failed: n8n answered 503" }]);
    expect(await admin.query(api.notifications.problems, {})).toMatchObject([
      { toolName: "Cordless drill", status: "failed" },
    ]);
  });

  test("a run that dies after claiming is shown as unconfirmed and not sent again", async () => {
    const { request, call, notifications, runScheduled } = await setup();
    await request();
    const [{ _id: id }] = await notifications();
    await call("/n8n/claim", { id, runId: "run-1" });
    await runScheduled();

    expect(await notifications()).toMatchObject([{ status: "unconfirmed" }]);
    expect((await call("/n8n/claim", { id, runId: "run-2" })).result).toEqual([]);
  });
});

describe("overdue reminders", () => {
  test("are created once per loan per day, claimed once and written back once", async () => {
    const { borrower, call, notifications, overdueLoan } = await setup();
    await overdueLoan();
    const reminders = async () => (await notifications()).filter((n) => n.kind === "overdue");

    // The list holds IDs only. Asking again before anything is sent returns the same reminder.
    const { result } = await call("/n8n/overdue", {});
    const [{ id }] = result;
    expect(result).toEqual([{ id }]);
    expect((await call("/n8n/overdue", {})).result).toEqual([{ id }]);

    expect((await call("/n8n/claim", { id, runId: "run-1" })).result).toMatchObject([
      { kind: "overdue", to: "bo@example.com", neighbor: "Lena P." },
    ]);
    expect((await call("/n8n/claim", { id, runId: "run-2" })).result).toEqual([]);
    expect((await call("/n8n/overdue", {})).result).toEqual([]);

    await call("/n8n/report", { id, status: "sent" });
    const sentOnce = await reminders();
    vi.advanceTimersByTime(1000);
    await call("/n8n/report", { id, status: "sent" });
    await call("/n8n/report", { id, status: "failed", error: "late duplicate" });
    expect(await reminders()).toEqual(sentOnce);
    expect((await call("/n8n/overdue", {})).result).toEqual([]);
    expect((await borrower.query(api.loans.mine, {}))[0].activity[0]).toMatchObject({ kind: "overdue", status: "sent" });

    vi.setSystemTime(Date.now() + 24 * 60 * 60 * 1000);
    expect((await call("/n8n/overdue", {})).result).toHaveLength(1);
  });

  test("a failed reminder can be picked up by a later run the same day", async () => {
    const { call, overdueLoan } = await setup();
    await overdueLoan();
    const [{ id }] = (await call("/n8n/overdue", {})).result;
    await call("/n8n/claim", { id, runId: "run-1" });
    await call("/n8n/report", { id, status: "failed", error: "Mail server refused" });
    expect((await call("/n8n/overdue", {})).result).toEqual([{ id }]);
    expect((await call("/n8n/claim", { id, runId: "run-2" })).result).toHaveLength(1);
  });

  test("one that no run ever claims is shown as failed", async () => {
    const { call, notifications, overdueLoan, runScheduled } = await setup();
    await overdueLoan();
    await call("/n8n/overdue", {});
    await runScheduled();
    expect((await notifications()).find((n) => n.kind === "overdue")).toMatchObject({ status: "failed" });
  });

  test("skip loans that are returned or not yet due", async () => {
    const { lender, request, act, call, overdueLoan } = await setup();
    await act(lender, await overdueLoan(), "return");
    await act(lender, await request(0, 0), "approve");
    expect((await call("/n8n/overdue", {})).result).toEqual([]);
  });
});

test("an email that no longer makes sense is skipped", async () => {
  const { lender, borrower, request, act, call, notifications, overdueLoan } = await setup();
  await act(borrower, await request(), "cancel");
  const [asked] = await notifications();
  expect((await call("/n8n/claim", { id: asked._id, runId: "run-1" })).result).toEqual([]);

  const late = await overdueLoan();
  const [{ id }] = (await call("/n8n/overdue", {})).result;
  await act(lender, late, "return");
  expect((await call("/n8n/claim", { id, runId: "run-1" })).result).toEqual([]);

  const skipped = (await notifications()).filter((n) => n.status === "skipped");
  expect(skipped.map((n) => n.kind)).toEqual(["requested", "overdue"]);
});

test("automation functions are not public", () => {
  // Compile-time check: these exist only on `internal`.
  // @ts-expect-error claim is internal
  void api.notifications.claim;
  // @ts-expect-error setRole is internal
  void api.users.setRole;
});
