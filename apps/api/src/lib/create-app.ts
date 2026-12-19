import type { Hook } from "@hono/zod-openapi";
import type { Schema } from "hono";

import { OpenAPIHono } from "@hono/zod-openapi";
import { bodyLimit } from "hono/body-limit";
import { cors } from "hono/cors";
import { requestId } from "hono/request-id";
import * as HttpStatusCodes from "stoker/http-status-codes";
import { notFound, onError, serveEmojiFavicon } from "stoker/middlewares";

import env from "@/env";
import { pinoLogger } from "@/middlewares/pino-logger";

import type { AppBindings, AppOpenAPI } from "./types";

const MAX_BODY_BYTES = 100 * 1024; // 100 KiB

const allowedOrigins = env.CORS_ORIGIN
  .split(",")
  .map(entry => entry.trim())
  .filter(Boolean);

export function isOriginAllowed(origin: string, patterns: string[] = allowedOrigins): boolean {
  if (!origin)
    return false;

  for (const pattern of patterns) {
    if (pattern === "*")
      return true;
    if (pattern === origin)
      return true;

    const wildcardIndex = pattern.indexOf("://*.");
    if (wildcardIndex !== -1) {
      const expectedScheme = pattern.slice(0, wildcardIndex + 3);
      const suffix = pattern.slice(wildcardIndex + 4); // includes leading "."
      try {
        const parsed = new URL(origin);
        if (
          `${parsed.protocol}//` === expectedScheme
          && parsed.port === ""
          && parsed.hostname.endsWith(suffix)
          && parsed.hostname.length > suffix.length
        ) {
          return true;
        }
      }
      catch {
        // invalid origin header — ignore
      }
    }
  }

  return false;
}

const validationHook: Hook<unknown, AppBindings, string, unknown> = (result, c) => {
  if (!result.success) {
    const firstIssue = result.error.issues[0];
    const field = firstIssue?.path?.length ? `${firstIssue.path.join(".")}: ` : "";
    const message = firstIssue
      ? `${field}${firstIssue.message}`
      : "Validation failed";

    return c.json(
      {
        success: false,
        message,
        error: {
          name: result.error.name,
          issues: result.error.issues,
        },
      },
      HttpStatusCodes.UNPROCESSABLE_ENTITY,
    );
  }
};

export function createRouter() {
  return new OpenAPIHono<AppBindings>({
    strict: false,
    defaultHook: validationHook,
  });
}

export default function createApp() {
  const app = createRouter();
  app
    .use(requestId())
    .use(serveEmojiFavicon("💬"))
    .use(pinoLogger())
    .use(
      "*",
      cors({
        origin: (origin) => {
          if (!origin)
            return "*";
          if (allowedOrigins.includes("*"))
            return origin;
          return isOriginAllowed(origin) ? origin : undefined;
        },
        allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allowHeaders: ["Content-Type", "Authorization"],
        maxAge: 86400,
      }),
    )
    .use(
      "*",
      bodyLimit({
        maxSize: MAX_BODY_BYTES,
        onError: c => c.json({ message: "Payload too large" }, HttpStatusCodes.REQUEST_TOO_LONG),
      }),
    );

  app.notFound(notFound);
  app.onError(onError);
  return app;
}

export function createTestApp<S extends Schema>(router: AppOpenAPI<S>) {
  return createApp().route("/", router);
}
