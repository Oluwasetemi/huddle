import { beforeAll, describe, expect, it } from "vitest";

import app from "@/app";
import { initializeDatabase } from "@/db/bootstrap";
import { isOriginAllowed } from "@/lib/create-app";

describe("hosting readiness, CORS & realtime scaffolding", () => {
  beforeAll(async () => {
    await initializeDatabase();
  });

  it("serves Huddle API metadata on GET / and database health on GET /health", async () => {
    const rootRes = await app.request("/");
    expect(rootRes.status).toBe(200);
    await expect(rootRes.json()).resolves.toMatchObject({
      name: "Huddle API",
      status: "ok",
      docs: "/reference",
      health: "/health",
    });

    const healthRes = await app.request("/health");
    expect(healthRes.status).toBe(200);
    expect(healthRes.headers.get("cache-control")).toBe("no-store");
    await expect(healthRes.json()).resolves.toMatchObject({
      status: "ok",
      database: "ok",
    });
  });

  it("allows Vite localhost, Vercel, and Netlify origins via CORS and rejects unknown origins", async () => {
    const preflightLocal = await app.request("/channels", {
      method: "OPTIONS",
      headers: {
        "Origin": "http://localhost:5173",
        "Access-Control-Request-Method": "GET",
        "Access-Control-Request-Headers": "Authorization, Content-Type",
      },
    });
    expect(preflightLocal.status).toBe(204);
    expect(preflightLocal.headers.get("access-control-allow-origin")).toBe("http://localhost:5173");
    expect(preflightLocal.headers.get("access-control-allow-headers")).toContain("Authorization");

    const preflightVercel = await app.request("/auth/login", {
      method: "OPTIONS",
      headers: {
        "Origin": "https://huddle-sprint-preview.vercel.app",
        "Access-Control-Request-Method": "POST",
      },
    });
    expect(preflightVercel.headers.get("access-control-allow-origin")).toBe(
      "https://huddle-sprint-preview.vercel.app",
    );

    const preflightNetlify = await app.request("/auth/login", {
      method: "OPTIONS",
      headers: {
        "Origin": "https://huddle-demo.netlify.app",
        "Access-Control-Request-Method": "POST",
      },
    });
    expect(preflightNetlify.headers.get("access-control-allow-origin")).toBe(
      "https://huddle-demo.netlify.app",
    );

    const disallowed = await app.request("/health", {
      headers: { Origin: "https://evil.example.com" },
    });
    expect(disallowed.headers.get("access-control-allow-origin")).toBeNull();

    // Subdomain spoofing check
    expect(
      isOriginAllowed("https://vercel.app.attacker.com", ["https://*.vercel.app"]),
    ).toBe(false);
    expect(
      isOriginAllowed("https://huddle.vercel.app", ["https://*.vercel.app"]),
    ).toBe(true);
    expect(isOriginAllowed("https://any.example.com", ["*"])).toBe(true);
  });

  it("serves OpenAPI spec at /doc and Scalar docs at /reference", async () => {
    const docRes = await app.request("/doc");
    expect(docRes.status).toBe(200);
    const spec = await docRes.json() as { info: { title: string }; paths: Record<string, unknown> };
    expect(spec.info.title).toBe("Huddle API");
    expect(spec.paths["/channels/{id}/join"]).toBeDefined();
    expect(spec.paths["/health"]).toBeDefined();

    const refRes = await app.request("/reference");
    expect(refRes.status).toBe(200);
  });

  it("serves the GraphQL endpoint", async () => {
    const response = await app.request("/graphql", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ query: "{ hello }" }),
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      data: {
        hello: "Hello, world!",
      },
    });
  });

  it("serves the realtime test clients", async () => {
    const graphqlClient = await app.request("/graphql-client");
    const sseClient = await app.request("/sse-client");
    const wsClient = await app.request("/ws-client");

    expect(graphqlClient.status).toBe(200);
    expect(sseClient.status).toBe(200);
    expect(wsClient.status).toBe(200);
    await expect(wsClient.text()).resolves.toContain("/ws/channels/1");
  });

  it("serves WebSocket health metadata", async () => {
    const response = await app.request("/ws/health");

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      status: "ok",
      websocket: "ready",
    });
  });
});
