import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import { categoryValidator, conditionValidator } from "./lib/tools";

export const roleValidator = v.union(v.literal("user"), v.literal("admin"));

// pending -> approved -> returned, or pending -> declined
export const loanStatusValidator = v.union(
  v.literal("pending"),
  v.literal("approved"),
  v.literal("declined"),
  v.literal("returned"),
);

export default defineSchema({
  users: defineTable({
    // Clerk identity (issuer + subject). The only link to the Clerk account.
    tokenIdentifier: v.string(),
    // Only what notifications need: first name and email.
    firstName: v.string(),
    email: v.string(),
    role: roleValidator,
    // Set by an admin. Shown as a "Trusted Lender" badge on this user's tools.
    trusted: v.optional(v.boolean()),
  })
    .index("by_token", ["tokenIdentifier"])
    .index("by_email", ["email"]),

  tools: defineTable({
    ownerId: v.id("users"),
    name: v.string(),
    description: v.string(),
    category: categoryValidator,
    condition: conditionValidator,
  })
    .index("by_owner", ["ownerId"])
    .index("by_category", ["category"]),

  loans: defineTable({
    toolId: v.id("tools"),
    // The tool's owner, copied at request time so "incoming" is one index read.
    ownerId: v.id("users"),
    borrowerId: v.id("users"),
    startDate: v.string(), // "YYYY-MM-DD", included
    endDate: v.string(), // "YYYY-MM-DD", included
    status: loanStatusValidator,
    // Set when a notification still failed after its retries (task 10).
    notifyFailure: v.optional(
      v.object({
        event: v.string(),
        error: v.string(),
        attempts: v.number(),
        failedAt: v.number(),
      }),
    ),
  })
    .index("by_tool_status", ["toolId", "status"])
    .index("by_owner", ["ownerId"])
    .index("by_borrower", ["borrowerId"])
    .index("by_status_end", ["status", "endDate"]),

  // One row per overdue reminder. The key is loanId + date (a UTC day): the
  // reminder mutation looks it up first and changes nothing if it exists, so
  // a loan gets at most one reminder a day however often n8n runs.
  reminders: defineTable({
    loanId: v.id("loans"),
    date: v.string(), // "YYYY-MM-DD"
    sentAt: v.number(),
  }).index("by_loan_date", ["loanId", "date"]),
});
