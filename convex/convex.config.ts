import { defineApp } from "convex/server";
import { v } from "convex/values";

const app = defineApp({
  env: {
    // Clerk "Frontend API URL", e.g. https://verb-noun-00.clerk.accounts.dev
    CLERK_JWT_ISSUER_DOMAIN: v.string(),
    // HMAC secrets, one per direction (see convex/lib/hmac.ts).
    // Convex signs what it sends to n8n with this one:
    CONVEX_TO_N8N_SECRET: v.string(),
    // and checks what n8n sends to Convex with this one:
    N8N_TO_CONVEX_SECRET: v.string(),
    // n8n webhook for loan events (workflow 1), e.g.
    // http://localhost:5678/webhook/lendloop-loan-events
    N8N_LOAN_EVENTS_URL: v.string(),
  },
});

export default app;
