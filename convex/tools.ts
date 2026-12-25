import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type MutationCtx } from "./_generated/server";
import { requireUser } from "./lib/auth";
import {
  categoryValidator,
  conditionValidator,
  DESCRIPTION_MAX,
  NAME_MAX,
} from "./lib/tools";

const LIST_LIMIT = 100;

const toolFields = {
  name: v.string(),
  description: v.string(),
  category: categoryValidator,
  condition: conditionValidator,
};

function cleanText(value: string, field: string, max: number, required: boolean) {
  const text = value.trim();
  if (required && text.length === 0) throw new ConvexError(`${field} is required.`);
  if (text.length > max) throw new ConvexError(`${field} must be ${max} characters or fewer.`);
  return text;
}

/** Loads a tool and checks the signed-in user owns it. */
async function getOwnTool(ctx: MutationCtx, toolId: Id<"tools">, user: Doc<"users">) {
  const tool = await ctx.db.get("tools", toolId);
  if (tool === null) throw new ConvexError("Tool not found.");
  if (tool.ownerId !== user._id) throw new ConvexError("You can only change your own tools.");
  return tool;
}

export const create = mutation({
  args: toolFields,
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    return await ctx.db.insert("tools", {
      ownerId: user._id,
      name: cleanText(args.name, "Name", NAME_MAX, true),
      description: cleanText(args.description, "Description", DESCRIPTION_MAX, false),
      category: args.category,
      condition: args.condition,
    });
  },
});

export const update = mutation({
  args: { toolId: v.id("tools"), ...toolFields },
  handler: async (ctx, { toolId, ...args }) => {
    const user = await requireUser(ctx);
    await getOwnTool(ctx, toolId, user);
    await ctx.db.patch("tools", toolId, {
      name: cleanText(args.name, "Name", NAME_MAX, true),
      description: cleanText(args.description, "Description", DESCRIPTION_MAX, false),
      category: args.category,
      condition: args.condition,
    });
  },
});

export const remove = mutation({
  args: { toolId: v.id("tools") },
  handler: async (ctx, { toolId }) => {
    const user = await requireUser(ctx);
    await getOwnTool(ctx, toolId, user);

    const approved = await ctx.db
      .query("loans")
      .withIndex("by_tool_status", (q) => q.eq("toolId", toolId).eq("status", "approved"))
      .first();
    if (approved !== null) {
      throw new ConvexError("This tool has an approved loan. Mark it returned before deleting.");
    }

    // Answer open requests instead of leaving them pending on a missing tool.
    const pending = await ctx.db
      .query("loans")
      .withIndex("by_tool_status", (q) => q.eq("toolId", toolId).eq("status", "pending"))
      .take(LIST_LIMIT);
    for (const loan of pending) {
      await ctx.db.patch("loans", loan._id, { status: "declined" });
    }

    await ctx.db.delete("tools", toolId);
  },
});

/** All tools for signed-in users, newest first, optionally one category. */
export const list = query({
  args: { category: v.optional(categoryValidator) },
  handler: async (ctx, { category }) => {
    const user = await requireUser(ctx);
    const tools = category
      ? await ctx.db
          .query("tools")
          .withIndex("by_category", (q) => q.eq("category", category))
          .order("desc")
          .take(LIST_LIMIT)
      : await ctx.db.query("tools").order("desc").take(LIST_LIMIT);

    // Owners: first name only.
    const ownerIds = [...new Set(tools.map((t) => t.ownerId))];
    const owners = await Promise.all(ownerIds.map((id) => ctx.db.get("users", id)));
    const firstNames = new Map(ownerIds.map((id, i) => [id, owners[i]?.firstName ?? "Unknown"]));

    return tools.map((t) => ({
      _id: t._id,
      name: t.name,
      description: t.description,
      category: t.category,
      condition: t.condition,
      ownerFirstName: firstNames.get(t.ownerId)!,
      isMine: t.ownerId === user._id,
    }));
  },
});

/** The signed-in user's own listings. */
export const mine = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    const tools = await ctx.db
      .query("tools")
      .withIndex("by_owner", (q) => q.eq("ownerId", user._id))
      .order("desc")
      .take(LIST_LIMIT);
    return tools.map((t) => ({
      _id: t._id,
      name: t.name,
      description: t.description,
      category: t.category,
      condition: t.condition,
    }));
  },
});
