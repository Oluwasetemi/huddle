import { createMiddleware } from "hono/factory";
import { sign, verify } from "hono/jwt";
import { Buffer } from "node:buffer";
import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import * as HttpStatusCodes from "stoker/http-status-codes";

import db from "@/db";
import env from "@/env";

import type { AppBindings } from "./types";

const SCRYPT_OPTS = { N: 16384, r: 8, p: 1, maxmem: 32 * 1024 * 1024 } as const;
const MAX_CONCURRENT_SCRYPT = 8;

let activeScrypt = 0;
const scryptQueue: Array<() => void> = [];

function runWithScryptLimit<T>(fn: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const start = () => {
      activeScrypt += 1;
      fn()
        .then(resolve, reject)
        .finally(() => {
          activeScrypt -= 1;
          const next = scryptQueue.shift();
          if (next)
            next();
        });
    };

    if (activeScrypt < MAX_CONCURRENT_SCRYPT) {
      start();
    }
    else {
      scryptQueue.push(start);
    }
  });
}

function scryptAsync(password: string, salt: string): Promise<Buffer> {
  return runWithScryptLimit(
    () =>
      new Promise<Buffer>((resolve, reject) => {
        scrypt(password, salt, 64, SCRYPT_OPTS, (err, derivedKey) => {
          if (err)
            reject(err);
          else
            resolve(derivedKey);
        });
      }),
  );
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString("hex");
  const hash = (await scryptAsync(password, salt)).toString("hex");
  return `scrypt$${salt}$${hash}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [algo, salt, hashHex] = stored.split("$");
  if (algo !== "scrypt" || !salt || !hashHex)
    return false;
  try {
    const hash = Buffer.from(hashHex, "hex");
    const test = await scryptAsync(password, salt);
    if (hash.length !== test.length)
      return false;
    return timingSafeEqual(hash, test);
  }
  catch {
    return false;
  }
}

// Constant-time dummy hash for unknown-email logins to prevent account-enumeration timing leaks.
export const DUMMY_PASSWORD_HASH
  = "scrypt$00000000000000000000000000000000$000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000";

export type JwtPayload = {
  sub: number;
  email: string;
  name: string;
  exp?: number;
  iat?: number;
};

const DEFAULT_JWT_TTL_SECONDS = 7 * 24 * 60 * 60;

export function parseExpiresInSeconds(value: string): number {
  const trimmed = value.trim();
  const match = /^(\d+)([smhd])?$/i.exec(trimmed);
  if (!match)
    return DEFAULT_JWT_TTL_SECONDS;

  const amount = Number(match[1]);
  if (!Number.isFinite(amount) || amount <= 0)
    return DEFAULT_JWT_TTL_SECONDS;

  const unit = match[2]?.toLowerCase() ?? "s";
  const multipliers: Record<string, number> = {
    s: 1,
    m: 60,
    h: 60 * 60,
    d: 24 * 60 * 60,
  };

  return amount * (multipliers[unit] ?? 1);
}

export async function signToken(user: { id: number; email: string; name: string }): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const ttl = parseExpiresInSeconds(env.JWT_EXPIRES_IN);
  const payload: JwtPayload = {
    sub: user.id,
    email: user.email,
    name: user.name,
    iat: now,
    exp: now + ttl,
  };
  return sign(payload, env.JWT_SECRET, "HS256");
}

export async function verifyToken(token: string): Promise<JwtPayload> {
  return (await verify(token, env.JWT_SECRET, "HS256")) as unknown as JwtPayload;
}

function getBearerToken(header: string | undefined): string | null {
  if (!header)
    return null;
  const [scheme, token] = header.split(" ");
  if (scheme?.toLowerCase() !== "bearer" || !token)
    return null;
  return token;
}

// Seam: requireAuth — the only way protected handlers learn the caller.
// Verifies JWT and confirms the user still exists in the database.
export const requireAuth = createMiddleware<AppBindings>(async (c, next) => {
  const token = getBearerToken(c.req.header("authorization"));
  if (!token) {
    return c.json({ message: "Unauthorized" }, HttpStatusCodes.UNAUTHORIZED);
  }
  try {
    const payload = await verifyToken(token);
    if (!payload.sub || typeof payload.sub !== "number") {
      return c.json({ message: "Unauthorized" }, HttpStatusCodes.UNAUTHORIZED);
    }
    const found = await db.query.users.findFirst({
      where(fields, ops) {
        return ops.eq(fields.id, payload.sub);
      },
    });
    if (!found) {
      return c.json({ message: "Unauthorized" }, HttpStatusCodes.UNAUTHORIZED);
    }
    c.set("userId", found.id);
    c.set("user", { id: found.id, name: found.name, email: found.email });
    await next();
  }
  catch {
    return c.json({ message: "Unauthorized" }, HttpStatusCodes.UNAUTHORIZED);
  }
});
