import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { initializeDatabase } from "@/db/bootstrap";
import env from "@/env";
import { parseExpiresInSeconds } from "@/lib/auth";
import { createTestApp } from "@/lib/create-app";

import router from "./auth.index";

if (env.NODE_ENV !== "test") {
  throw new Error("NODE_ENV must be 'test'");
}

const app = createTestApp(router);

describe("auth routes (through entry point)", () => {
  beforeAll(async () => {
    await initializeDatabase();
  });

  afterAll(() => {});

  const user = { name: "Ada", email: "ada@huddle.test", password: "password123" };
  let token = "";

  it("parses JWT_EXPIRES_IN strings cleanly", () => {
    expect(parseExpiresInSeconds("7d")).toBe(7 * 24 * 60 * 60);
    expect(parseExpiresInSeconds("24h")).toBe(24 * 60 * 60);
    expect(parseExpiresInSeconds("30m")).toBe(30 * 60);
    expect(parseExpiresInSeconds("90s")).toBe(90);
    expect(parseExpiresInSeconds("120")).toBe(120);
    expect(parseExpiresInSeconds("invalid")).toBe(7 * 24 * 60 * 60);
  });

  it("rejects invalid registration with standardized message + error.issues", async () => {
    const res = await app.request("/auth/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "not-an-email" }),
    });
    expect(res.status).toBe(422);
    const json = await res.json() as {
      success: boolean;
      message: string;
      error: { issues: unknown[] };
    };
    expect(json.success).toBe(false);
    expect(typeof json.message).toBe("string");
    expect(json.message.length).toBeGreaterThan(0);
    expect(json.error.issues.length).toBeGreaterThan(0);
  });

  it("rejects whitespace-only name on registration", async () => {
    const res = await app.request("/auth/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "   ", email: "blank@huddle.test", password: "password123" }),
    });
    expect(res.status).toBe(422);
    const json = await res.json() as { message: string };
    expect(json.message).toContain("name");
  });

  it("registers a user + returns token without passwordHash", async () => {
    const res = await app.request("/auth/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(user),
    });
    expect(res.status).toBe(200);
    const json = await res.json() as { user: Record<string, unknown>; token: string };
    expect(json.user.email).toBe(user.email);
    expect(json.token.length).toBeGreaterThan(10);
    expect("passwordHash" in json.user).toBe(false);
    token = json.token;
  });

  it("rejects duplicate registration", async () => {
    const res = await app.request("/auth/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(user),
    });
    expect(res.status).toBe(409);
    const json = await res.json() as { message: string };
    expect(json.message).toBe("Email already in use");
  });

  it("rejects bad password", async () => {
    const res = await app.request("/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: user.email, password: "wrong-password" }),
    });
    expect(res.status).toBe(401);
    const json = await res.json() as { message: string };
    expect(json.message).toBe("Invalid email or password");
  });

  it("logs in + /auth/me works with token and no-store cache header", async () => {
    const login = await app.request("/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: user.email, password: user.password }),
    });
    expect(login.status).toBe(200);
    const { token: t } = await login.json() as { token: string };
    token = t;

    const me = await app.request("/auth/me", {
      headers: { authorization: `Bearer ${token}` },
    });
    expect(me.status).toBe(200);
    expect(me.headers.get("cache-control")).toBe("no-store");
    const meJson = await me.json() as { email: string };
    expect(meJson.email).toBe(user.email);
  });

  it("rejects /auth/me without token", async () => {
    const me = await app.request("/auth/me");
    expect(me.status).toBe(401);
  });
});
