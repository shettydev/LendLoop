import { defineApp } from "convex/server";
import { v } from "convex/values";

// Declared here so a deploy fails when one is missing.
export default defineApp({
  env: {
    CLERK_JWT_ISSUER_DOMAIN: v.string(),
    N8N_WEBHOOK_URL: v.string(),
    N8N_WEBHOOK_SECRET: v.string(),
    N8N_CALLBACK_SECRET: v.string(),
  },
});
