import { v } from "convex/values";

// Shared by Convex functions and the UI. Values from the design canvas.
export const CATEGORIES = ["power_tools", "garden", "kitchen", "camping"] as const;
export type Category = (typeof CATEGORIES)[number];
export const CATEGORY_LABELS: Record<Category, string> = {
  power_tools: "Power tools",
  garden: "Garden",
  kitchen: "Kitchen",
  camping: "Camping",
};
export const categoryValidator = v.union(
  v.literal("power_tools"),
  v.literal("garden"),
  v.literal("kitchen"),
  v.literal("camping"),
);

export const CONDITIONS = ["like_new", "good", "used"] as const;
export type Condition = (typeof CONDITIONS)[number];
export const CONDITION_LABELS: Record<Condition, string> = {
  like_new: "Like new",
  good: "Good",
  used: "Used",
};
export const conditionValidator = v.union(
  v.literal("like_new"),
  v.literal("good"),
  v.literal("used"),
);

export const NAME_MAX = 80;
export const DESCRIPTION_MAX = 500;
