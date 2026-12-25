import { ConvexError, v } from "convex/values";
import { internalMutation, mutation, query } from "./_generated/server";
import { getCurrentUser } from "./lib/auth";
import { roleValidator } from "./schema";

/**
 * Called by the client after sign-in. Creates the user once, then keeps the
 * name and email in step with Clerk. Everything comes from the verified token,
 * nothing from arguments, and the role is never changed here.
 */
export const store = mutation({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (identity === null) throw new ConvexError("You must be signed in.");
    if (!identity.email) throw new ConvexError("Your account needs an email address.");

    // Clerk sends these only if the session token is customised to include
    // them (Clerk Dashboard > Sessions > Customize session token). An unset name arrives as an empty string.
    const firstName = identity.givenName || identity.name?.split(" ")[0] || "there";
    const email = identity.email;

    const existing = await ctx.db
      .query("users")
      .withIndex("by_token", (q) => q.eq("tokenIdentifier", identity.tokenIdentifier))
      .unique();

    if (existing !== null) {
      if (existing.firstName !== firstName || existing.email !== email) {
        await ctx.db.patch("users", existing._id, { firstName, email });
      }
      return existing._id;
    }

    return await ctx.db.insert("users", {
      tokenIdentifier: identity.tokenIdentifier,
      firstName,
      email,
      role: "user",
    });
  },
});

/** The current user's own profile, or null. */
export const me = query({
  args: {},
  handler: async (ctx) => {
    const user = await getCurrentUser(ctx);
    if (user === null) return null;
    return { _id: user._id, firstName: user.firstName, role: user.role };
  },
});

/**
 * Not callable from the app. Run from the CLI:
 *   npx convex run users:setRole '{"email":"you@example.com","role":"admin"}'
 */
export const setRole = internalMutation({
  args: { email: v.string(), role: roleValidator },
  handler: async (ctx, { email, role }) => {
    const user = await ctx.db
      .query("users")
      .withIndex("by_email", (q) => q.eq("email", email))
      .unique();
    if (user === null) throw new ConvexError(`No user with email ${email}. Sign in once first.`);
    await ctx.db.patch("users", user._id, { role });
    return { email, role };
  },
});
