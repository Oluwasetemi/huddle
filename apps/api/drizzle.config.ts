import { defineConfig } from "drizzle-kit";

import env from "@/env";

export default defineConfig({
  schema: "./src/db/schema.ts",
  out: "./src/db/migrations",
  dialect: env.DATABASE_AUTH_TOKEN ? "turso" : "sqlite",
  dbCredentials: env.DATABASE_AUTH_TOKEN
    ? {
        url: env.DATABASE_URL,
        authToken: env.DATABASE_AUTH_TOKEN,
      }
    : {
        url: env.DATABASE_URL,
      },
});
