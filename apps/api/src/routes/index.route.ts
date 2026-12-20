import { createRoute, z } from "@hono/zod-openapi";
import * as HttpStatusCodes from "stoker/http-status-codes";
import { jsonContent } from "stoker/openapi/helpers";

import { checkDatabaseHealth } from "@/db/bootstrap";
import env from "@/env";
import { createRouter } from "@/lib/create-app";

const indexResponseSchema = z.object({
  name: z.string(),
  message: z.string(),
  status: z.literal("ok"),
  docs: z.string(),
  openapi: z.string(),
  health: z.string(),
});

const healthResponseSchema = z.object({
  status: z.enum(["ok", "degraded"]),
  database: z.enum(["ok", "error"]),
  commit: z.string(),
  timestamp: z.string(),
});

const router = createRouter()
  .openapi(
    createRoute({
      tags: ["Index"],
      method: "get",
      path: "/",
      summary: "API metadata",
      responses: {
        [HttpStatusCodes.OK]: jsonContent(indexResponseSchema, "Huddle API Index"),
      },
    }),
    (c) => {
      return c.json(
        {
          name: "Huddle API",
          message: "Huddle API",
          status: "ok" as const,
          docs: "/reference",
          openapi: "/doc",
          health: "/health",
        },
        HttpStatusCodes.OK,
      );
    },
  )
  .openapi(
    createRoute({
      tags: ["Health"],
      method: "get",
      path: "/health",
      summary: "Health check",
      description: "Checks API process and database connectivity for hosting readiness probes.",
      responses: {
        [HttpStatusCodes.OK]: jsonContent(healthResponseSchema, "Service is healthy"),
        [HttpStatusCodes.SERVICE_UNAVAILABLE]: jsonContent(healthResponseSchema, "Database unavailable"),
      },
    }),
    async (c) => {
      const dbOk = await checkDatabaseHealth();
      c.header("Cache-Control", "no-store");
      return c.json(
        {
          status: dbOk ? ("ok" as const) : ("degraded" as const),
          database: dbOk ? ("ok" as const) : ("error" as const),
          commit: env.APP_COMMIT_SHA ?? "dev",
          timestamp: new Date().toISOString(),
        },
        dbOk ? HttpStatusCodes.OK : HttpStatusCodes.SERVICE_UNAVAILABLE,
      );
    },
  );

export default router;
