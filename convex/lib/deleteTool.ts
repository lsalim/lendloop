import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { queueLoanEvent } from "./notify";

const PENDING_LIMIT = 100;

/**
 * Deletes a tool and declines its open requests, so borrowers get an answer
 * (and a notification) instead of a request left pending on a missing tool. Past loans stay as
 * history and show the tool as "Removed tool". Callers check permissions.
 */
export async function deleteTool(ctx: MutationCtx, toolId: Id<"tools">) {
  const pending = await ctx.db
    .query("loans")
    .withIndex("by_tool_status", (q) => q.eq("toolId", toolId).eq("status", "pending"))
    .take(PENDING_LIMIT);
  for (const loan of pending) {
    await ctx.db.patch("loans", loan._id, { status: "declined" });
    await queueLoanEvent(ctx, loan, "loan.declined"); // before the delete, so it has the tool's name
  }
  await ctx.db.delete("tools", toolId);
}
