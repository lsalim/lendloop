/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import { SIGNATURE_HEADER, TIMESTAMP_HEADER, verify } from "./lib/hmac";
import { MAX_RETRIES } from "./notifications";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");
const SECRET = "test-convex-to-n8n-secret";
const N8N_URL = "http://n8n.test/webhook/lendloop-loan-events";

type Sent = { url: string; headers: Headers; body: string };
let sent: Sent[];
/** What the fake n8n answers, one status per call; the last one repeats. */
let answers: number[];

beforeEach(() => {
  vi.useFakeTimers(); // Date and the scheduler's timers
  vi.setSystemTime(new Date("2027-01-01T12:00:00Z"));
  process.env.CONVEX_TO_N8N_SECRET = SECRET;
  process.env.N8N_LOAN_EVENTS_URL = N8N_URL;
  sent = [];
  answers = [200];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    sent.push({ url, headers: new Headers(init.headers), body: String(init.body) });
    const status = answers[Math.min(sent.length - 1, answers.length - 1)];
    return new Response(null, { status });
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function setup() {
  const t = convexTest(schema, modules);
  async function signIn(name: string) {
    const id = name.toLowerCase();
    const as = t.withIdentity({
      issuer: "https://test.local",
      subject: id,
      tokenIdentifier: `https://test.local|${id}`,
      email: `${id}@test.local`,
      givenName: name,
    });
    await as.mutation(api.users.store, {});
    return as;
  }
  /** Runs everything scheduled so far, retries included. */
  const deliver = () => t.finishAllScheduledFunctions(vi.runAllTimers);
  return { t, signIn, deliver };
}

const drill = { name: "Cordless drill", description: "18V", category: "power_tools", condition: "good" } as const;
const dates = { startDate: "2027-01-05", endDate: "2027-01-07" };
const bodies = () => sent.map((s) => JSON.parse(s.body));
// Notifications queued together are sent side by side, so they can reach n8n
// in any order (each one stands alone). Compare as sorted lists.
const whoGotWhat = () =>
  bodies()
    .map((b) => `${b.event} -> ${b.recipient.firstName}`)
    .sort();

async function annLendsToBen() {
  const { t, signIn, deliver } = setup();
  const ann = await signIn("Ann");
  const ben = await signIn("Ben");
  const toolId = await ann.mutation(api.tools.create, drill);
  const loanId = await ben.mutation(api.loans.request, { toolId, ...dates });
  return { t, ann, ben, toolId, loanId, deliver };
}

describe("loan notifications to n8n", () => {
  test("a new request sends the owner only event, tool name, dates, first name and email", async () => {
    const { loanId, deliver } = await annLendsToBen();
    await deliver();

    expect(sent).toHaveLength(1);
    expect(sent[0].url).toBe(N8N_URL);
    // Exactly these keys: no descriptions, roles or the borrower's details.
    // eventId is the key n8n uses to drop a repeat.
    expect(JSON.parse(sent[0].body)).toStrictEqual({
      eventId: `${loanId}:loan.requested`,
      event: "loan.requested",
      toolName: "Cordless drill",
      ...dates,
      recipient: { firstName: "Ann", email: "ann@test.local" },
    });
  });

  test("each request is signed over timestamp + exact body", async () => {
    const { deliver } = await annLendsToBen();
    await deliver();

    const { headers, body } = sent[0];
    const timestamp = headers.get(TIMESTAMP_HEADER)!;
    const signature = headers.get(SIGNATURE_HEADER)!;
    expect(timestamp).toBe(String(Date.parse("2027-01-01T12:00:00Z") / 1000));
    expect(await verify(SECRET, timestamp, body, signature)).toBe(true);
    expect(await verify("another-secret", timestamp, body, signature)).toBe(false);
    expect(await verify(SECRET, timestamp, body.replace("Ann", "Eve"), signature)).toBe(false);
  });

  test("approve, return and decline tell the borrower", async () => {
    const { ann, ben, toolId, loanId, deliver } = await annLendsToBen();
    await ann.mutation(api.loans.approve, { loanId });
    await ann.mutation(api.loans.markReturned, { loanId });
    const secondId = await ben.mutation(api.loans.request, {
      toolId,
      startDate: "2027-01-10",
      endDate: "2027-01-11",
    });
    await ann.mutation(api.loans.decline, { loanId: secondId });
    await deliver();

    expect(whoGotWhat()).toEqual([
      "loan.approved -> Ben",
      "loan.declined -> Ben",
      "loan.requested -> Ann",
      "loan.requested -> Ann",
      "loan.returned -> Ben",
    ]);
  });

  test("removing a tool declines its open requests and tells the borrower", async () => {
    const { ann, toolId, deliver } = await annLendsToBen();
    await ann.mutation(api.tools.remove, { toolId });
    await deliver();

    expect(bodies()).toContainEqual(
      expect.objectContaining({
        event: "loan.declined",
        toolName: "Cordless drill",
        recipient: { firstName: "Ben", email: "ben@test.local" },
      }),
    );
    expect(whoGotWhat()).toEqual(["loan.declined -> Ben", "loan.requested -> Ann"]);
  });

  test("a refused change sends nothing", async () => {
    const { ben, loanId, deliver } = await annLendsToBen();
    await deliver();
    await expect(ben.mutation(api.loans.approve, { loanId })).rejects.toThrow();
    await deliver();
    expect(sent).toHaveLength(1); // just the request
  });

  test(`n8n down: 1 try + ${MAX_RETRIES} retries, then the failure is saved on the loan`, async () => {
    answers = [500];
    const { t, loanId, deliver } = await annLendsToBen();
    await deliver();

    expect(sent).toHaveLength(1 + MAX_RETRIES);
    const loan = await t.run((ctx) => ctx.db.get("loans", loanId));
    expect(loan?.notifyFailure).toMatchObject({
      event: "loan.requested",
      error: "n8n answered 500",
      attempts: 1 + MAX_RETRIES,
    });
    expect(loan?.status).toBe("pending"); // the request itself still stands
  });

  test("a failed notification shows on the admin page, and only there", async () => {
    answers = [500];
    const { t, ben, loanId, deliver } = await annLendsToBen();
    await deliver();

    const admin = t.withIdentity({ tokenIdentifier: "https://test.local|ann" });
    await t.mutation(internal.users.setRole, { email: "ann@test.local", role: "admin" });
    const [row] = await admin.query(api.admin.listLoans, {});
    expect(row).toMatchObject({
      _id: loanId,
      notifyFailure: { event: "loan.requested", attempts: 1 + MAX_RETRIES, error: "n8n answered 500" },
    });
    // People's own views don't carry it.
    const [mine] = await ben.query(api.loans.myRequests, {});
    expect(mine).not.toHaveProperty("notifyFailure");
  });

  test("a retry that gets through saves no failure", async () => {
    answers = [503, 503, 200];
    const { t, loanId, deliver } = await annLendsToBen();
    await deliver();

    expect(sent).toHaveLength(3);
    const loan = await t.run((ctx) => ctx.db.get("loans", loanId));
    expect(loan?.notifyFailure).toBeUndefined();
    // Each retry is signed afresh, with its own timestamp, but carries the same
    // eventId, so n8n can tell a retry from a new event and send it once.
    expect(new Set(sent.map((s) => s.headers.get(TIMESTAMP_HEADER))).size).toBe(3);
    expect(new Set(bodies().map((b) => b.eventId))).toEqual(new Set([`${loanId}:loan.requested`]));
  });
});
