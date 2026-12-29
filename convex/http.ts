import { httpRouter } from "convex/server";
import { internal } from "./_generated/api";
import { env, httpAction } from "./_generated/server";
import { todayUtc } from "./lib/dates";
import { verifyRequest } from "./lib/hmac";

// Routes n8n calls. Every one needs a fresh signature made with
// N8N_TO_CONVEX_SECRET (see lib/hmac.ts); anything else gets 401 and no data.

const http = httpRouter();

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const unauthorized = () => json(401, { error: "Invalid or expired signature" });

/** The path n8n signs for GET requests: pathname plus any query string. */
function signedPath(request: Request) {
  const url = new URL(request.url);
  return url.pathname + url.search;
}

function fromN8n(request: Request, message: string) {
  return verifyRequest(request, env.N8N_TO_CONVEX_SECRET, message, Date.now());
}

/** Signed connection check: 200 for a good signature, 401 otherwise. */
http.route({
  path: "/n8n/ping",
  method: "GET",
  handler: httpAction(async (_ctx, request) => {
    if (!(await fromN8n(request, signedPath(request)))) return unauthorized();
    return json(200, { ok: true });
  }),
});

/** Overdue loans not reminded today. Signed over timestamp + path. */
http.route({
  path: "/n8n/overdue",
  method: "GET",
  handler: httpAction(async (ctx, request) => {
    if (!(await fromN8n(request, signedPath(request)))) return unauthorized();
    const reminders = await ctx.runQuery(internal.reminders.due, { today: todayUtc() });
    return json(200, { reminders });
  }),
});

/** Reads a signed {"loanId", "date"} body, or answers 401/400. */
async function reminderKey(request: Request): Promise<{ loanId: string; date: string } | Response> {
  const body = await request.text();
  if (!(await fromN8n(request, body))) return unauthorized();

  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return json(400, { error: "Body must be JSON" });
  }
  const { loanId, date } = (parsed ?? {}) as Record<string, unknown>;
  if (typeof loanId !== "string" || typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return json(400, { error: "Expected {loanId, date: YYYY-MM-DD}" });
  }
  return { loanId, date };
}

/**
 * Saves a reminder before n8n sends it: body {"loanId", "date"}, signed over
 * timestamp + raw body. Answers {"created": true} the first time for that loan
 * and day, then false (and n8n doesn't send).
 */
http.route({
  path: "/n8n/reminders",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const key = await reminderKey(request);
    if (key instanceof Response) return key;
    const result = await ctx.runMutation(internal.reminders.claim, key);
    return result.ok ? json(200, { created: result.created }) : json(404, { error: result.error });
  }),
});

/** Writes back that the reminder was sent. Same body and signature; repeats change nothing. */
http.route({
  path: "/n8n/reminders/sent",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const key = await reminderKey(request);
    if (key instanceof Response) return key;
    const result = await ctx.runMutation(internal.reminders.markSent, key);
    return result.ok ? json(200, { updated: result.updated }) : json(404, { error: result.error });
  }),
});

export default http;
