import { v, type Infer } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";

export const loanEventValidator = v.union(
  v.literal("loan.requested"),
  v.literal("loan.approved"),
  v.literal("loan.declined"),
  v.literal("loan.returned"),
);
export type LoanEvent = Infer<typeof loanEventValidator>;

/**
 * Everything n8n gets. Nothing else about the loan or the people leaves Convex.
 * eventId ("loanId:event") is the same on every retry; each event happens at
 * most once per loan, so n8n drops an eventId it has seen and sends nothing twice.
 */
export const notificationValidator = v.object({
  eventId: v.string(),
  event: loanEventValidator,
  toolName: v.string(),
  startDate: v.string(),
  endDate: v.string(),
  recipient: v.object({ firstName: v.string(), email: v.string() }),
});
export type Notification = Infer<typeof notificationValidator>;

/**
 * Queues a notification for a loan event. It runs after this mutation commits,
 * so a failed send can't undo the change, and nothing is sent if it rolls back.
 * A new request goes to the owner; every answer goes to the borrower.
 */
export async function queueLoanEvent(
  ctx: MutationCtx,
  loan: Pick<Doc<"loans">, "_id" | "toolId" | "ownerId" | "borrowerId" | "startDate" | "endDate">,
  event: LoanEvent,
) {
  const recipientId = event === "loan.requested" ? loan.ownerId : loan.borrowerId;
  const [tool, recipient] = await Promise.all([
    ctx.db.get("tools", loan.toolId),
    ctx.db.get("users", recipientId),
  ]);
  if (recipient === null) return;
  const notification: Notification = {
    eventId: `${loan._id}:${event}`,
    event,
    toolName: tool?.name ?? "Removed tool",
    startDate: loan.startDate,
    endDate: loan.endDate,
    recipient: { firstName: recipient.firstName, email: recipient.email },
  };
  await ctx.scheduler.runAfter(0, internal.notifications.send, {
    loanId: loan._id,
    notification,
    attempt: 1,
  });
}
