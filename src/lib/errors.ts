import { ConvexError } from "convex/values";

/** The message a Convex function threw on purpose, or a generic one. */
export function errorMessage(error: unknown): string {
  if (error instanceof ConvexError && typeof error.data === "string") return error.data;
  return "Something went wrong. Please try again.";
}
