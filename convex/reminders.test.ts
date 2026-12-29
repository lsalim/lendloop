/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { sign, SIGNATURE_HEADER, signedHeaders, TIMESTAMP_HEADER } from "./lib/hmac";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");
const SECRET = "test-n8n-to-convex-secret";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2027-01-10T09:00:00Z")); // today is 2027-01-10 (UTC)
  process.env.N8N_TO_CONVEX_SECRET = SECRET;
});
afterEach(() => {
  vi.useRealTimers();
});

/** Ann lends to Ben: one late loan, plus loans that must not get reminders. */
async function setup() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const user = (name: string) =>
      ctx.db.insert("users", {
        tokenIdentifier: `https://test.local|${name}`,
        firstName: name,
        email: `${name.toLowerCase()}@test.local`,
        role: "user",
      });
    const ann = await user("Ann");
    const ben = await user("Ben");
    await ctx.db.insert("users", {
      tokenIdentifier: "https://test.local|Ada",
      firstName: "Ada",
      email: "ada@test.local",
      role: "admin",
    });
    const tool = (name: string) =>
      ctx.db.insert("tools", { ownerId: ann, name, description: "", category: "garden", condition: "good" });
    const loan = (toolId: Id<"tools">, status: "approved" | "returned" | "pending", startDate: string, endDate: string) =>
      ctx.db.insert("loans", { toolId, ownerId: ann, borrowerId: ben, startDate, endDate, status });

    const late = await loan(await tool("Hedge trimmer"), "approved", "2027-01-05", "2027-01-09");
    await loan(await tool("Drill"), "approved", "2027-01-08", "2027-01-10"); // due back today: not late yet
    await loan(await tool("Tent"), "returned", "2027-01-01", "2027-01-03"); // late, but returned
    await loan(await tool("Saw"), "pending", "2027-01-01", "2027-01-03"); // never approved
    return { late, ben };
  });

  const getOverdue = async (headers?: Record<string, string>) =>
    t.fetch("/n8n/overdue", {
      method: "GET",
      headers: headers ?? (await signedHeaders(SECRET, "/n8n/overdue", Date.now())),
    });
  const post = async (path: string, body: string, secret = SECRET, signedBody = body) =>
    t.fetch(path, {
      method: "POST",
      headers: { "content-type": "application/json", ...(await signedHeaders(secret, signedBody, Date.now())) },
      body,
    });
  const postReminder = (body: string, secret?: string, signedBody?: string) =>
    post("/n8n/reminders", body, secret, signedBody);
  const postSent = (body: string, secret?: string, signedBody?: string) =>
    post("/n8n/reminders/sent", body, secret, signedBody);
  /** What the n8n workflow does: get the list, save each, send if new, write back "sent". */
  async function runWorkflow() {
    const { reminders } = await (await getOverdue()).json();
    let sent = 0;
    for (const r of reminders) {
      const key = JSON.stringify({ loanId: r.loanId, date: r.date });
      if (!(await (await postReminder(key)).json()).created) continue;
      sent++; // the mock email
      expect((await postSent(key)).status).toBe(200);
    }
    return sent;
  }
  const savedReminders = () => t.run((ctx) => ctx.db.query("reminders").collect());
  const admin = t.withIdentity({ tokenIdentifier: "https://test.local|Ada" });
  const adminLoan = async (loanId: Id<"loans">) =>
    (await admin.query(api.admin.listLoans, {})).find((l) => l._id === loanId);
  return { t, ...ids, getOverdue, postReminder, postSent, runWorkflow, savedReminders, adminLoan };
}

describe("overdue reminders", () => {
  test("the overdue list needs a fresh signature over the path", async () => {
    const { getOverdue } = await setup();
    const now = Date.now();
    expect((await getOverdue({})).status).toBe(401);
    expect((await getOverdue(await signedHeaders("wrong-secret", "/n8n/overdue", now))).status).toBe(401);
    expect((await getOverdue(await signedHeaders(SECRET, "/n8n/ping", now))).status).toBe(401);
    const old = String(Math.floor(now / 1000) - 6 * 60);
    const stale = { [TIMESTAMP_HEADER]: old, [SIGNATURE_HEADER]: await sign(SECRET, old, "/n8n/overdue") };
    expect((await getOverdue(stale)).status).toBe(401);
  });

  test("lists only late loans, with only what the reminder needs", async () => {
    const { getOverdue, late } = await setup();
    const res = await getOverdue();
    expect(res.status).toBe(200);
    expect(await res.json()).toStrictEqual({
      reminders: [
        {
          loanId: late,
          date: "2027-01-10",
          event: "loan.overdue",
          toolName: "Hedge trimmer",
          startDate: "2027-01-05",
          endDate: "2027-01-09",
          recipient: { firstName: "Ben", email: "ben@test.local" },
        },
      ],
    });
  });

  test("run twice: one reminder", async () => {
    const { runWorkflow, savedReminders, getOverdue } = await setup();
    expect(await runWorkflow()).toBe(1);
    expect(await runWorkflow()).toBe(0);
    const saved = await savedReminders();
    expect(saved).toHaveLength(1);
    // Saved before sending, and the status written back after.
    expect(saved[0]).toMatchObject({ date: "2027-01-10", claimedAt: expect.any(Number), sentAt: expect.any(Number) });
    // The second run doesn't even see the loan: it was reminded today.
    expect(await (await getOverdue()).json()).toStrictEqual({ reminders: [] });
  });

  test("saving the same loan and day again changes nothing", async () => {
    const { postReminder, savedReminders, late } = await setup();
    const body = JSON.stringify({ loanId: late, date: "2027-01-10" });
    expect(await (await postReminder(body)).json()).toStrictEqual({ created: true });
    const [first] = await savedReminders();

    vi.setSystemTime(new Date("2027-01-10T09:03:00Z")); // e.g. a retry from n8n
    expect(await (await postReminder(body)).json()).toStrictEqual({ created: false });
    expect(await savedReminders()).toStrictEqual([first]);
  });

  test("a late loan is reminded once a day until it's returned", async () => {
    const { t, late, runWorkflow } = await setup();
    expect(await runWorkflow()).toBe(1);
    vi.setSystemTime(new Date("2027-01-11T09:00:00Z"));
    expect(await runWorkflow()).toBe(2); // the trimmer again, and the drill is late now too

    await t.run((ctx) => ctx.db.patch("loans", late, { status: "returned" }));
    vi.setSystemTime(new Date("2027-01-12T09:00:00Z"));
    expect(await runWorkflow()).toBe(1); // just the drill
  });

  test("saving a reminder needs a valid signature over the exact body", async () => {
    const { postReminder, savedReminders, late, ben } = await setup();
    const body = JSON.stringify({ loanId: late, date: "2027-01-10" });

    expect((await postReminder(body, "wrong-secret")).status).toBe(401);
    expect((await postReminder(body, SECRET, body.replace("10", "11"))).status).toBe(401);
    expect(await savedReminders()).toHaveLength(0);

    // Signed, but not a usable request.
    expect((await postReminder("not json")).status).toBe(400);
    expect((await postReminder(JSON.stringify({ loanId: late, date: "soon" }))).status).toBe(400);
    expect((await postReminder(JSON.stringify({ loanId: "nope", date: "2027-01-10" }))).status).toBe(404);
    expect((await postReminder(JSON.stringify({ loanId: ben, date: "2027-01-10" }))).status).toBe(404); // a user id
    expect(await savedReminders()).toHaveLength(0);
  });

  test("a reminder saved but never confirmed sent shows on the admin page, and isn't sent twice", async () => {
    const { late, postReminder, postSent, runWorkflow, adminLoan } = await setup();
    const key = JSON.stringify({ loanId: late, date: "2027-01-10" });
    expect(await adminLoan(late)).toMatchObject({ unconfirmedReminder: null });

    // n8n saved it, then failed before sending (the error workflow alerts on that).
    expect(await (await postReminder(key)).json()).toStrictEqual({ created: true });
    expect(await adminLoan(late)).toMatchObject({ unconfirmedReminder: "2027-01-10" });
    expect(await runWorkflow()).toBe(0); // still at most one a day

    expect(await (await postSent(key)).json()).toStrictEqual({ updated: true });
    expect(await adminLoan(late)).toMatchObject({ unconfirmedReminder: null });
  });

  test("writing back 'sent' again changes nothing", async () => {
    const { late, postReminder, postSent, savedReminders } = await setup();
    const key = JSON.stringify({ loanId: late, date: "2027-01-10" });
    await postReminder(key);
    expect(await (await postSent(key)).json()).toStrictEqual({ updated: true });
    const [first] = await savedReminders();

    vi.setSystemTime(new Date("2027-01-10T09:02:00Z")); // a retry from n8n
    expect(await (await postSent(key)).json()).toStrictEqual({ updated: false });
    expect(await savedReminders()).toStrictEqual([first]);
  });

  test("writing back 'sent' needs a valid signature and a saved reminder", async () => {
    const { late, postSent, savedReminders } = await setup();
    const key = JSON.stringify({ loanId: late, date: "2027-01-10" });
    expect((await postSent(key, "wrong-secret")).status).toBe(401);
    expect((await postSent(key)).status).toBe(404); // nothing saved for that loan and day
    expect(await savedReminders()).toHaveLength(0);
  });
});
