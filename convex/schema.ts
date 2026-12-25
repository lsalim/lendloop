import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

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
});
