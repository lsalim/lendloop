import { v } from "convex/values";
import { internal } from "./_generated/api";
import { env, internalAction, internalMutation } from "./_generated/server";
import { signedHeaders } from "./lib/hmac";
import { notificationValidator } from "./lib/notify";

// Convex actions don't retry by themselves, so this one does: the first try,
// then up to 3 retries with growing gaps, then the failure is saved on the loan.
export const MAX_RETRIES = 3;
const RETRY_DELAYS_MS = [2_000, 10_000, 30_000];
// A hung n8n counts as a failed try instead of holding the action open.
const REQUEST_TIMEOUT_MS = 10_000;

/** POSTs one signed notification to n8n. Internal: only Convex can call it. */
export const send = internalAction({
  args: { loanId: v.id("loans"), notification: notificationValidator, attempt: v.number() },
  handler: async (ctx, { loanId, notification, attempt }) => {
    const body = JSON.stringify(notification);
    let error: string;
    try {
      const response = await fetch(env.N8N_LOAN_EVENTS_URL, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          // Signed over timestamp + this exact body, fresh for every attempt.
          ...(await signedHeaders(env.CONVEX_TO_N8N_SECRET, body, Date.now())),
        },
        body,
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (response.ok) return;
      error = `n8n answered ${response.status}`;
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }

    if (attempt <= MAX_RETRIES) {
      await ctx.scheduler.runAfter(RETRY_DELAYS_MS[attempt - 1], internal.notifications.send, {
        loanId,
        notification,
        attempt: attempt + 1,
      });
      return;
    }
    await ctx.runMutation(internal.notifications.recordFailure, {
      loanId,
      event: notification.event,
      error,
      attempts: attempt,
    });
  },
});

export const recordFailure = internalMutation({
  args: { loanId: v.id("loans"), event: v.string(), error: v.string(), attempts: v.number() },
  handler: async (ctx, { loanId, event, error, attempts }) => {
    const loan = await ctx.db.get("loans", loanId);
    if (loan === null) return;
    console.error(`Notification ${event} for loan ${loanId} failed after ${attempts} tries: ${error}`);
    await ctx.db.patch("loans", loanId, {
      notifyFailure: { event, error, attempts, failedAt: Date.now() },
    });
  },
});
