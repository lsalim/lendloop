import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { internalMutation, internalQuery, type QueryCtx } from "./_generated/server";

// Reminders for late loans: approved, and the end date has passed.
// n8n calls these through the signed HTTP routes in http.ts once a day:
//   1. due        - which loans need a reminder today
//   2. claim      - save loanId + date before sending (created: false = skip it)
//   3. markSent   - write the status back after sending

const OVERDUE_LIMIT = 200;

export function reminderFor(ctx: QueryCtx, loanId: Id<"loans">, date: string) {
  return ctx.db
    .query("reminders")
    .withIndex("by_loan_date", (q) => q.eq("loanId", loanId).eq("date", date))
    .unique();
}

/**
 * Overdue loans not yet reminded on `today`, with only what the reminder
 * needs: tool name, dates, and the borrower's first name and email.
 * loanId and date are the key n8n sends back to save the reminder.
 */
export const due = internalQuery({
  args: { today: v.string() },
  handler: async (ctx, { today }) => {
    const late = await ctx.db
      .query("loans")
      .withIndex("by_status_end", (q) => q.eq("status", "approved").lt("endDate", today))
      .take(OVERDUE_LIMIT);

    const due = [];
    for (const loan of late) {
      if ((await reminderFor(ctx, loan._id, today)) !== null) continue; // already handled today
      const [tool, borrower] = await Promise.all([
        ctx.db.get("tools", loan.toolId),
        ctx.db.get("users", loan.borrowerId),
      ]);
      if (borrower === null) continue;
      due.push({
        loanId: loan._id,
        date: today,
        event: "loan.overdue" as const,
        toolName: tool?.name ?? "Removed tool",
        startDate: loan.startDate,
        endDate: loan.endDate,
        recipient: { firstName: borrower.firstName, email: borrower.email },
      });
    }
    return due;
  },
});

const reminderKey = { loanId: v.string(), date: v.string() };

/**
 * Saves the reminder before n8n sends it. If that loanId + date is already
 * saved, it changes nothing and answers created: false, and n8n doesn't send:
 * running the workflow twice, or retrying this call, sends one reminder.
 */
export const claim = internalMutation({
  args: reminderKey,
  handler: async (ctx, { loanId, date }) => {
    const id = ctx.db.normalizeId("loans", loanId);
    const loan = id === null ? null : await ctx.db.get("loans", id);
    if (loan === null) return { ok: false as const, error: "Unknown loan" };

    if ((await reminderFor(ctx, loan._id, date)) !== null) return { ok: true as const, created: false };
    await ctx.db.insert("reminders", { loanId: loan._id, date, claimedAt: Date.now() });
    return { ok: true as const, created: true };
  },
});

/** Writes back that the reminder was sent. Doing it again changes nothing. */
export const markSent = internalMutation({
  args: reminderKey,
  handler: async (ctx, { loanId, date }) => {
    const id = ctx.db.normalizeId("loans", loanId);
    const reminder = id === null ? null : await reminderFor(ctx, id, date);
    if (reminder === null) return { ok: false as const, error: "No saved reminder for this loan and date" };

    if (reminder.sentAt !== undefined) return { ok: true as const, updated: false };
    await ctx.db.patch("reminders", reminder._id, { sentAt: Date.now() });
    return { ok: true as const, updated: true };
  },
});
