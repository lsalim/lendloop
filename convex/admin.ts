import { ConvexError, v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { mutation, query, type QueryCtx } from "./_generated/server";
import { requireAdmin } from "./lib/auth";
import { deleteTool } from "./lib/deleteTool";

// Every function here starts with requireAdmin: hiding the page is not the check.

const LIST_LIMIT = 200;

async function usersById(ctx: QueryCtx, ids: Id<"users">[]) {
  const unique = [...new Set(ids)];
  const users = await Promise.all(unique.map((id) => ctx.db.get("users", id)));
  return new Map(unique.map((id, i) => [id, users[i]]));
}

/** Every listing with its owner's first name and Trusted Lender status. */
export const listTools = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const tools = await ctx.db.query("tools").order("desc").take(LIST_LIMIT);
    const owners = await usersById(ctx, tools.map((t) => t.ownerId));
    return tools.map((t) => {
      const owner = owners.get(t.ownerId);
      return {
        _id: t._id,
        name: t.name,
        category: t.category,
        ownerId: t.ownerId,
        ownerFirstName: owner?.firstName ?? "Unknown",
        ownerTrusted: owner?.trusted === true,
      };
    });
  },
});

/**
 * Every loan, newest first, with first names only. Also what went wrong with
 * its automation, so failures are never silent: a notification n8n never got
 * (after Convex's retries), and the latest reminder if n8n saved it but never
 * wrote back that it was sent.
 */
export const listLoans = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const loans = await ctx.db.query("loans").order("desc").take(LIST_LIMIT);
    const toolIds = [...new Set(loans.map((l) => l.toolId))];
    const tools = await Promise.all(toolIds.map((id) => ctx.db.get("tools", id)));
    const toolNames = new Map(toolIds.map((id, i) => [id, tools[i]?.name ?? "Removed tool"]));
    const people = await usersById(ctx, loans.flatMap((l) => [l.ownerId, l.borrowerId]));
    const latestReminders = await Promise.all(
      loans.map((l) =>
        ctx.db
          .query("reminders")
          .withIndex("by_loan_date", (q) => q.eq("loanId", l._id))
          .order("desc")
          .first(),
      ),
    );
    return loans.map((l, i) => ({
      _id: l._id,
      toolName: toolNames.get(l.toolId)!,
      lenderFirstName: people.get(l.ownerId)?.firstName ?? "Unknown",
      borrowerFirstName: people.get(l.borrowerId)?.firstName ?? "Unknown",
      startDate: l.startDate,
      endDate: l.endDate,
      status: l.status,
      notifyFailure: l.notifyFailure ?? null,
      unconfirmedReminder:
        latestReminders[i] && latestReminders[i].sentAt === undefined ? latestReminders[i].date : null,
    }));
  },
});

/**
 * Removes any listing. Unlike an owner, an admin may remove a tool that is out
 * on loan; the owner can still mark that loan returned.
 */
export const removeTool = mutation({
  args: { toolId: v.id("tools") },
  handler: async (ctx, { toolId }) => {
    await requireAdmin(ctx);
    const tool = await ctx.db.get("tools", toolId);
    if (tool === null) throw new ConvexError("Tool not found.");
    await deleteTool(ctx, toolId);
  },
});

export const setTrusted = mutation({
  args: { userId: v.id("users"), trusted: v.boolean() },
  handler: async (ctx, { userId, trusted }) => {
    await requireAdmin(ctx);
    const user = await ctx.db.get("users", userId);
    if (user === null) throw new ConvexError("User not found.");
    await ctx.db.patch("users", userId, { trusted });
  },
});
