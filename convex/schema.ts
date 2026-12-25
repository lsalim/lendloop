import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import { categoryValidator, conditionValidator } from "./lib/tools";

export const roleValidator = v.union(v.literal("user"), v.literal("admin"));

export default defineSchema({
  users: defineTable({
    // Clerk identity (issuer + subject). The only link to the Clerk account.
    tokenIdentifier: v.string(),
    // Only what notifications need: first name and email.
    firstName: v.string(),
    email: v.string(),
    role: roleValidator,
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
});
