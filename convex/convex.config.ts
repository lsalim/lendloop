import { defineApp } from "convex/server";
import { v } from "convex/values";

const app = defineApp({
  env: {
    // Clerk "Frontend API URL", e.g. https://verb-noun-00.clerk.accounts.dev
    CLERK_JWT_ISSUER_DOMAIN: v.string(),
  },
});

export default app;
