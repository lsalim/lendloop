import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { internalMutation, internalQuery, type QueryCtx } from "./_generated/server";

// Reminders for late loans: approved, and the end date has passed.
// n8n calls these through the signed HTTP routes in http.ts once a day.

const OVERDUE_LIMIT = 200;

function reminderFor(ctx: QueryCtx, loanId: Id<"loans">, date: string) {
  return ctx.db
    .query("reminders")
    .withIndex("by_loan_date", (q) => q.eq("loanId", loanId).eq("date", date))
    .unique();
}

/**
 * Overdue loans not yet reminded on `today`, with only what the reminder
 * needs: tool name, dates, and the borrower's first name and email.
 * loanId and date are the key n8n sends back to record the reminder.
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
      if ((await reminderFor(ctx, loan._id, today)) !== null) continue; // reminded today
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

/**
 * Saves that a loan was reminded on `date`. If that loanId + date is already
 * saved, it changes nothing and says so: n8n sends the reminder only when
 * `created` is true, so running the workflow twice sends one reminder.
 */
export const record = internalMutation({
  args: { loanId: v.string(), date: v.string() },
  handler: async (ctx, { loanId, date }) => {
    const id = ctx.db.normalizeId("loans", loanId);
    const loan = id === null ? null : await ctx.db.get("loans", id);
    if (loan === null) return { ok: false as const, error: "Unknown loan" };

    if ((await reminderFor(ctx, loan._id, date)) !== null) return { ok: true as const, created: false };
    await ctx.db.insert("reminders", { loanId: loan._id, date, sentAt: Date.now() });
    return { ok: true as const, created: true };
  },
});
