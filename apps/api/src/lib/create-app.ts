import type { Hook } from "@hono/zod-openapi";
import type { Context, ErrorHandler, MiddlewareHandler, Schema } from "hono";

import { OpenAPIHono } from "@hono/zod-openapi";
import { bodyLimit } from "hono/body-limit";
import { cors } from "hono/cors";
import { HTTPException } from "hono/http-exception";
import { requestId } from "hono/request-id";
import * as HttpStatusCodes from "stoker/http-status-codes";
import { notFound, serveEmojiFavicon } from "stoker/middlewares";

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

export function getClientIp(c: Context<AppBindings>): string {
  // Only trust X-Forwarded-For in production where Caddy sits in front of 127.0.0.1.
  // Use the rightmost entry added by our local reverse proxy if multiple exist,
  // or x-real-ip, falling back to "local".
  if (env.NODE_ENV === "production") {
    const xff = c.req.header("x-forwarded-for");
    if (xff) {
      const hops = xff.split(",").map(s => s.trim()).filter(Boolean);
      const clientHop = hops.at(-1);
      if (clientHop)
        return clientHop;
    }
    const realIp = c.req.header("x-real-ip")?.trim();
    if (realIp)
      return realIp;
  }
  return "local";
}

type RateLimitOptions = {
  windowMs: number;
  max: number;
  keyFn: (c: Context<AppBindings>) => string;
  message?: string;
  skipInTest?: boolean;
};

export function createRateLimiter(options: RateLimitOptions): MiddlewareHandler<AppBindings> {
  const buckets = new Map<string, { count: number; resetAt: number }>();
  const skipInTest = options.skipInTest ?? true;

  return async (c, next) => {
    if (skipInTest && env.NODE_ENV === "test") {
      await next();
      return;
    }

    const now = Date.now();
    if (buckets.size > 5000) {
      for (const [k, entry] of buckets) {
        if (entry.resetAt <= now)
          buckets.delete(k);
      }
    }

    const key = options.keyFn(c);
    const current = buckets.get(key);

    if (!current || current.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + options.windowMs });
      await next();
      return;
    }

    if (current.count >= options.max) {
      const retryAfterSec = Math.max(1, Math.ceil((current.resetAt - now) / 1000));
      c.header("Retry-After", String(retryAfterSec));
      return c.json(
        { message: options.message ?? "Too many requests, please try again later" },
        HttpStatusCodes.TOO_MANY_REQUESTS,
      );
    }

    current.count += 1;
    await next();
  };
}

const appOnError: ErrorHandler<AppBindings> = (err, c) => {
  if (err instanceof HTTPException && err.status < 500) {
    return c.json({ message: err.message }, err.status);
  }

  c.var.logger?.error({ err }, "Unhandled server error");
  return c.json(
    { message: "Internal Server Error" },
    HttpStatusCodes.INTERNAL_SERVER_ERROR,
  );
};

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
  app.onError(appOnError);
  return app;
}

export function createTestApp<S extends Schema>(router: AppOpenAPI<S>) {
  return createApp().route("/", router);
}
