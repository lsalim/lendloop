import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { requireUser } from "./lib/auth";
import { queueLoanEvent } from "./lib/notify";
import {
  addDays,
  assertIsoDate,
  daysInRange,
  MAX_LOAN_DAYS,
  rangesOverlap,
  todayUtc,
} from "./lib/dates";

const LIST_LIMIT = 100;
// Approved, not-yet-returned loans on one tool can't overlap, so there are few.
const APPROVED_LIMIT = 100;

async function approvedLoans(ctx: QueryCtx | MutationCtx, toolId: Id<"tools">) {
  return await ctx.db
    .query("loans")
    .withIndex("by_tool_status", (q) => q.eq("toolId", toolId).eq("status", "approved"))
    .take(APPROVED_LIMIT);
}

/**
 * The reason these dates can't be approved for this tool, or null.
 * An approved loan past its end date is late: the tool stays out until the
 * owner marks it returned, so it blocks every new approval.
 */
async function dateConflict(
  ctx: MutationCtx,
  toolId: Id<"tools">,
  range: { startDate: string; endDate: string },
): Promise<string | null> {
  const today = todayUtc();
  for (const loan of await approvedLoans(ctx, toolId)) {
    if (loan.endDate < today) return "This tool is overdue and must be returned first.";
    if (rangesOverlap(loan, range)) return "These dates overlap an approved loan.";
  }
  return null;
}

/** Loads a loan and checks the signed-in user owns its tool. */
async function getLoanAsOwner(ctx: MutationCtx, loanId: Id<"loans">, user: Doc<"users">) {
  const loan = await ctx.db.get("loans", loanId);
  if (loan === null) throw new ConvexError("Request not found.");
  if (loan.ownerId !== user._id) {
    throw new ConvexError("Only the tool's owner can do this.");
  }
  return loan;
}

function assertStatus(loan: Doc<"loans">, expected: Doc<"loans">["status"], action: string) {
  if (loan.status !== expected) {
    throw new ConvexError(`Can't ${action} a request that is ${loan.status}.`);
  }
}

/** Borrower asks for a tool for a date range. */
export const request = mutation({
  args: { toolId: v.id("tools"), startDate: v.string(), endDate: v.string() },
  handler: async (ctx, { toolId, startDate, endDate }) => {
    const user = await requireUser(ctx);
    const tool = await ctx.db.get("tools", toolId);
    if (tool === null) throw new ConvexError("Tool not found.");
    if (tool.ownerId === user._id) throw new ConvexError("You can't borrow your own tool.");

    assertIsoDate(startDate, "Start date");
    assertIsoDate(endDate, "End date");
    // One day of slack: "today" in the borrower's time zone can be yesterday in UTC.
    if (startDate < addDays(todayUtc(), -1)) {
      throw new ConvexError("Start date can't be in the past.");
    }
    if (endDate < startDate) throw new ConvexError("End date must be on or after the start date.");
    if (daysInRange(startDate, endDate) > MAX_LOAN_DAYS) {
      throw new ConvexError(`A loan can be at most ${MAX_LOAN_DAYS} days.`);
    }

    const pending = await ctx.db
      .query("loans")
      .withIndex("by_tool_status", (q) => q.eq("toolId", toolId).eq("status", "pending"))
      .take(LIST_LIMIT);
    if (pending.some((l) => l.borrowerId === user._id)) {
      throw new ConvexError("You already have a pending request for this tool.");
    }

    // Early warning only; approve checks again, and that check is the one that counts.
    const conflict = await dateConflict(ctx, toolId, { startDate, endDate });
    if (conflict) throw new ConvexError(conflict);

    const loan = { toolId, ownerId: tool.ownerId, borrowerId: user._id, startDate, endDate };
    const loanId = await ctx.db.insert("loans", { ...loan, status: "pending" });
    await queueLoanEvent(ctx, { _id: loanId, ...loan }, "loan.requested");
    return loanId;
  },
});

/** Owner approves. Refused if the dates overlap another approved loan. */
export const approve = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, { loanId }) => {
    const user = await requireUser(ctx);
    const loan = await getLoanAsOwner(ctx, loanId, user);
    assertStatus(loan, "pending", "approve");
    if (loan.endDate < todayUtc()) throw new ConvexError("These dates have already passed.");

    // Runs in the same transaction as the patch: two approvals racing for the
    // same days can't both commit.
    const conflict = await dateConflict(ctx, loan.toolId, loan);
    if (conflict) throw new ConvexError(conflict);

    await ctx.db.patch("loans", loanId, { status: "approved" });
    await queueLoanEvent(ctx, loan, "loan.approved");
  },
});

export const decline = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, { loanId }) => {
    const user = await requireUser(ctx);
    const loan = await getLoanAsOwner(ctx, loanId, user);
    assertStatus(loan, "pending", "decline");
    await ctx.db.patch("loans", loanId, { status: "declined" });
    await queueLoanEvent(ctx, loan, "loan.declined");
  },
});

export const markReturned = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, { loanId }) => {
    const user = await requireUser(ctx);
    const loan = await getLoanAsOwner(ctx, loanId, user);
    assertStatus(loan, "approved", "mark returned");
    await ctx.db.patch("loans", loanId, { status: "returned" });
    await queueLoanEvent(ctx, loan, "loan.returned");
  },
});

/** Joins tool names and the other person's first name onto loans. */
async function withNames(ctx: QueryCtx, loans: Doc<"loans">[], other: "ownerId" | "borrowerId") {
  const toolIds = [...new Set(loans.map((l) => l.toolId))];
  const userIds = [...new Set(loans.map((l) => l[other]))];
  const [tools, users] = await Promise.all([
    Promise.all(toolIds.map((id) => ctx.db.get("tools", id))),
    Promise.all(userIds.map((id) => ctx.db.get("users", id))),
  ]);
  const toolNames = new Map(toolIds.map((id, i) => [id, tools[i]?.name ?? "Removed tool"]));
  const firstNames = new Map(userIds.map((id, i) => [id, users[i]?.firstName ?? "Unknown"]));
  return loans.map((l) => ({
    _id: l._id,
    toolId: l.toolId,
    toolName: toolNames.get(l.toolId)!,
    otherFirstName: firstNames.get(l[other])!,
    startDate: l.startDate,
    endDate: l.endDate,
    status: l.status,
  }));
}

/** Requests I made, newest first. otherFirstName is the owner. */
export const myRequests = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_borrower", (q) => q.eq("borrowerId", user._id))
      .order("desc")
      .take(LIST_LIMIT);
    return await withNames(ctx, loans, "ownerId");
  },
});

/** Requests for my tools, newest first. otherFirstName is the borrower. */
export const incoming = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_owner", (q) => q.eq("ownerId", user._id))
      .order("desc")
      .take(LIST_LIMIT);
    return await withNames(ctx, loans, "borrowerId");
  },
});
