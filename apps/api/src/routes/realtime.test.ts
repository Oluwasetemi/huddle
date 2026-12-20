import { HTTPException } from "hono/http-exception";
import http from "node:http";
import net from "node:net";
import { beforeAll, describe, expect, it } from "vitest";

import app, { createFullApp } from "@/app";
import { initializeDatabase } from "@/db/bootstrap";
import createApp, { createRateLimiter, isOriginAllowed } from "@/lib/create-app";
import { injectWebSocket, isValidUpgradeUrl } from "@/routes/websockets/websocket.index";

describe("hosting readiness, security, CORS & realtime scaffolding", () => {
  beforeAll(async () => {
    await initializeDatabase();
  });

  it("serves Huddle API metadata on GET / and versioned database health on GET /health", async () => {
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
      commit: expect.any(String),
    });
  });

  it("hides starter, GraphQL, SSE, and WebSocket routes in production mode", async () => {
    const prodApp = createFullApp({ isProduction: true });

    for (const path of ["/tasks", "/graphql", "/sse/tasks", "/ws/channels/1", "/ws/stats", "/ws-client", "/graphql-client", "/sse-client"]) {
      const res = await prodApp.request(path);
      expect(res.status, `Expected 404 in production for ${path}`).toBe(404);
    }

    const postTask = await prodApp.request("/tasks", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "unauth write", done: false }),
    });
    expect(postTask.status).toBe(404);

    // Core Sprint 1 routes remain mounted
    expect((await prodApp.request("/health")).status).toBe(200);
    expect((await prodApp.request("/channels")).status).toBe(401);
    expect((await prodApp.request("/auth/me")).status).toBe(401);
  });

  it("masks 500 error details while preserving 4xx HTTPException messages", async () => {
    const testApp = createApp();
    testApp.get("/boom", () => {
      throw new Error("SQLITE_BUSY: INSERT INTO users VALUES ('a@b.com', 'scrypt$secret')");
    });
    testApp.get("/bad", () => {
      throw new HTTPException(400, { message: "Malformed JSON" });
    });

    const errRes = await testApp.request("/boom");
    expect(errRes.status).toBe(500);
    const errJson = await errRes.json() as Record<string, unknown>;
    expect(errJson).toEqual({ message: "Internal Server Error" });
    expect(JSON.stringify(errJson)).not.toContain("scrypt");
    expect(JSON.stringify(errJson)).not.toContain("SQLITE");

    const badRes = await testApp.request("/bad");
    expect(badRes.status).toBe(400);
    await expect(badRes.json()).resolves.toEqual({ message: "Malformed JSON" });
  });

  it("enforces rate limits with 429 and Retry-After header", async () => {
    const limitedApp = createApp();
    limitedApp.use(
      "/limited",
      createRateLimiter({
        windowMs: 60_000,
        max: 2,
        keyFn: () => "client-1",
        skipInTest: false,
      }),
    );
    limitedApp.get("/limited", c => c.json({ ok: true }));

    expect((await limitedApp.request("/limited")).status).toBe(200);
    expect((await limitedApp.request("/limited")).status).toBe(200);
    const blocked = await limitedApp.request("/limited");
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get("retry-after"))).toBeGreaterThanOrEqual(1);
    await expect(blocked.json()).resolves.toMatchObject({
      message: expect.any(String),
    });
  });

  it("rejects malformed WebSocket upgrade paths (//) with 400 without crashing", async () => {
    expect(isValidUpgradeUrl("//")).toBe(false);
    expect(isValidUpgradeUrl("//evil.example/ws")).toBe(false);
    expect(isValidUpgradeUrl("")).toBe(false);
    expect(isValidUpgradeUrl("/ws/channels/1")).toBe(true);

    const server = http.createServer((_req, res) => {
      res.writeHead(200);
      res.end("ok");
    });
    injectWebSocket(server);

    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address();
    if (!addr || typeof addr === "string") {
      server.close();
      throw new Error("Expected TCP address");
    }

    try {
      const response = await new Promise<string>((resolve, reject) => {
        const socket = net.connect(addr.port, "127.0.0.1", () => {
          socket.write(
            "GET // HTTP/1.1\r\nHost: 127.0.0.1\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n",
          );
        });
        let data = "";
        socket.on("data", (chunk) => {
          data += chunk.toString();
        });
        socket.on("end", () => resolve(data));
        socket.on("close", () => resolve(data));
        socket.on("error", reject);
      });

      expect(response).toContain("400 Bad Request");
    }
    finally {
      await new Promise<void>(resolve => server.close(() => resolve()));
    }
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
