import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";

import db from "@/db";
import { backfillDefaultChannelMemberships, initializeDatabase } from "@/db/bootstrap";
import { users } from "@/db/schema";
import env from "@/env";
import { hashPassword } from "@/lib/auth";
import { createTestApp } from "@/lib/create-app";
import { messagesChannelName } from "@/routes/websockets/messages.channel";
import { wsManager } from "@/routes/websockets/websocket.manager";

import authRouter from "../auth/auth.index";
import router from "./channels.index";

if (env.NODE_ENV !== "test") {
  throw new Error("NODE_ENV must be 'test'");
}

const authApp = createTestApp(authRouter);
const app = createTestApp(router);

type ChannelItem = {
  id: number;
  name: string;
  description: string | null;
  isMember: boolean;
  memberCount: number;
};

type MessageItem = {
  id: number;
  text: string;
  author: { id: number; name: string; email: string };
};

async function register(email: string, name: string): Promise<string> {
  const res = await authApp.request("/auth/register", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name, email, password: "password123" }),
  });
  if (res.status === 409) {
    const login = await authApp.request("/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password: "password123" }),
    });
    const j = await login.json() as { token: string };
    return j.token;
  }
  const j = await res.json() as { token: string };
  return j.token;
}

describe("channels + messaging (through entry point)", () => {
  let tokenA = "";
  let tokenB = "";
  let generalId = 1;
  let randomId = 2;

  beforeAll(async () => {
    await initializeDatabase();
    tokenA = await register("a@huddle.test", "User A");
    tokenB = await register("b@huddle.test", "User B");
  });

  it("requires auth for /channels", async () => {
    const res = await app.request("/channels");
    expect(res.status).toBe(401);
  });

  it("lists pre-seeded channels with isMember and memberCount", async () => {
    const res = await app.request("/channels", {
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(res.status).toBe(200);
    const json = await res.json() as ChannelItem[];
    expect(json.map(c => c.name)).toEqual(
      expect.arrayContaining(["general", "random", "announcements"]),
    );

    const general = json.find(c => c.name === "general")!;
    const random = json.find(c => c.name === "random")!;
    expect(general.isMember).toBe(true);
    expect(general.memberCount).toBeGreaterThanOrEqual(2);
    expect(random.isMember).toBe(false);

    generalId = general.id;
    randomId = random.id;
  });

  it("returns single channel metadata via GET /channels/:id", async () => {
    const res = await app.request(`/channels/${randomId}`, {
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(res.status).toBe(200);
    const channel = await res.json() as ChannelItem;
    expect(channel.name).toBe("random");
    expect(channel.isMember).toBe(false);

    const missing = await app.request("/channels/99999", {
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(missing.status).toBe(404);
  });

  it("returns 403 when reading or posting to an unjoined channel", async () => {
    const readRes = await app.request(`/channels/${randomId}/messages`, {
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(readRes.status).toBe(403);
    const readBody = await readRes.json() as { message: string };
    expect(readBody.message.toLowerCase()).toContain("join");

    const postRes = await app.request(`/channels/${randomId}/messages`, {
      method: "POST",
      headers: { "content-type": "application/json", "authorization": `Bearer ${tokenA}` },
      body: JSON.stringify({ text: "Should fail before joining" }),
    });
    expect(postRes.status).toBe(403);
  });

  it("joins a channel idempotently via POST /channels/:id/join", async () => {
    const firstJoin = await app.request(`/channels/${randomId}/join`, {
      method: "POST",
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(firstJoin.status).toBe(200);
    const firstBody = await firstJoin.json() as ChannelItem;
    expect(firstBody.isMember).toBe(true);
    expect(firstBody.memberCount).toBe(1);

    // Calling /join again must succeed idempotently without incrementing memberCount
    const secondJoin = await app.request(`/channels/${randomId}/join`, {
      method: "POST",
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(secondJoin.status).toBe(200);
    const secondBody = await secondJoin.json() as ChannelItem;
    expect(secondBody.isMember).toBe(true);
    expect(secondBody.memberCount).toBe(1);

    const missingJoin = await app.request("/channels/99999/join", {
      method: "POST",
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(missingJoin.status).toBe(404);
  });

  it("rejects empty messages with standardized message", async () => {
    const res = await app.request(`/channels/${generalId}/messages`, {
      method: "POST",
      headers: { "content-type": "application/json", "authorization": `Bearer ${tokenA}` },
      body: JSON.stringify({ text: "   " }),
    });
    expect(res.status).toBe(422);
    const json = await res.json() as { message: string };
    expect(typeof json.message).toBe("string");
    expect(json.message.length).toBeGreaterThan(0);
  });

  it("user A sends → User B reads & polls incrementally via ?after= (sprint success flow)", async () => {
    const post1 = await app.request(`/channels/${generalId}/messages`, {
      method: "POST",
      headers: { "content-type": "application/json", "authorization": `Bearer ${tokenA}` },
      body: JSON.stringify({ text: "Hello from A" }),
    });
    expect(post1.status).toBe(200);
    const created1 = await post1.json() as MessageItem;
    expect(created1.text).toBe("Hello from A");

    const list = await app.request(`/channels/${generalId}/messages?limit=50`, {
      headers: { authorization: `Bearer ${tokenB}` },
    });
    expect(list.status).toBe(200);
    expect(list.headers.get("cache-control")).toBe("no-store");
    const msgs = await list.json() as MessageItem[];
    expect(msgs.some(m => m.id === created1.id && m.text === "Hello from A")).toBe(true);

    // Send two more messages and verify ?after= returns only newer messages in chronological order
    const post2 = await app.request(`/channels/${generalId}/messages`, {
      method: "POST",
      headers: { "content-type": "application/json", "authorization": `Bearer ${tokenA}` },
      body: JSON.stringify({ text: "Second message" }),
    });
    const created2 = await post2.json() as MessageItem;

    const post3 = await app.request(`/channels/${generalId}/messages`, {
      method: "POST",
      headers: { "content-type": "application/json", "authorization": `Bearer ${tokenB}` },
      body: JSON.stringify({ text: "Third message from B" }),
    });
    const created3 = await post3.json() as MessageItem;

    const polled = await app.request(`/channels/${generalId}/messages?after=${created1.id}`, {
      headers: { authorization: `Bearer ${tokenB}` },
    });
    expect(polled.status).toBe(200);
    const polledMsgs = await polled.json() as MessageItem[];
    expect(polledMsgs.map(m => m.id)).toEqual([created2.id, created3.id]);
    expect(polledMsgs.map(m => m.text)).toEqual(["Second message", "Third message from B"]);

    // Caught-up poll returns empty array
    const caughtUp = await app.request(`/channels/${generalId}/messages?after=${created3.id}`, {
      headers: { authorization: `Bearer ${tokenB}` },
    });
    expect(caughtUp.status).toBe(200);
    await expect(caughtUp.json()).resolves.toEqual([]);

    // Pagination backwards via ?beforeId=
    const older = await app.request(`/channels/${generalId}/messages?beforeId=${created2.id}`, {
      headers: { authorization: `Bearer ${tokenB}` },
    });
    expect(older.status).toBe(200);
    const olderMsgs = await older.json() as MessageItem[];
    expect(olderMsgs.every(m => m.id < created2.id)).toBe(true);
    expect(olderMsgs.some(m => m.id === created1.id)).toBe(true);
  });

  it("broadcasts new messages to the channel websocket topic", async () => {
    const broadcast = vi.spyOn(wsManager, "broadcast");

    const post = await app.request(`/channels/${generalId}/messages`, {
      method: "POST",
      headers: { "content-type": "application/json", "authorization": `Bearer ${tokenA}` },
      body: JSON.stringify({ text: "Hello over websocket" }),
    });

    expect(post.status).toBe(200);
    const created = await post.json() as MessageItem;
    expect(broadcast).toHaveBeenCalledWith(messagesChannelName(generalId), {
      type: "message.created",
      channelId: generalId,
      message: expect.objectContaining({
        id: created.id,
        text: "Hello over websocket",
        author: expect.objectContaining({ name: "User A" }),
      }),
    });

    broadcast.mockRestore();
  });

  it("persists after re-fetch", async () => {
    const list = await app.request(`/channels/${generalId}/messages?limit=50`, {
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(list.status).toBe(200);
    const msgs = await list.json() as unknown[];
    expect(msgs.length).toBeGreaterThan(0);
  });

  it("supports ?after=0, empty ?after=, limit bounds, and cross-channel isolation", async () => {
    // ?after=0 and ?after= must succeed (not 422)
    const afterZero = await app.request(`/channels/${generalId}/messages?after=0`, {
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(afterZero.status).toBe(200);
    const zeroMsgs = await afterZero.json() as MessageItem[];
    expect(zeroMsgs.length).toBeGreaterThan(0);

    const afterEmpty = await app.request(`/channels/${generalId}/messages?after=`, {
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(afterEmpty.status).toBe(200);

    // limit=1 caps results; limit=0 and limit=101 fail with 422
    const limitOne = await app.request(`/channels/${generalId}/messages?after=0&limit=1`, {
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(limitOne.status).toBe(200);
    expect((await limitOne.json() as MessageItem[]).length).toBe(1);

    expect((await app.request(`/channels/${generalId}/messages?limit=0`, {
      headers: { authorization: `Bearer ${tokenA}` },
    })).status).toBe(422);
    expect((await app.request(`/channels/${generalId}/messages?limit=101`, {
      headers: { authorization: `Bearer ${tokenA}` },
    })).status).toBe(422);

    // Messages in #general never leak into #random
    const randomMsgs = await app.request(`/channels/${randomId}/messages`, {
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(randomMsgs.status).toBe(200);
    expect((await randomMsgs.json() as MessageItem[]).length).toBe(0);
  });

  it("backfills pre-existing users into #general and rejects deleted-user tokens with 401", async () => {
    const legacyEmail = "legacy-user@huddle.test";
    const [legacyUser] = await db
      .insert(users)
      .values({ name: "Legacy", email: legacyEmail, passwordHash: await hashPassword("password123") })
      .returning();

    await backfillDefaultChannelMemberships();

    const loginRes = await authApp.request("/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: legacyEmail, password: "password123" }),
    });
    const { token: legacyToken } = await loginRes.json() as { token: string };

    const channelsRes = await app.request("/channels", {
      headers: { authorization: `Bearer ${legacyToken}` },
    });
    expect(channelsRes.status).toBe(200);
    const list = await channelsRes.json() as ChannelItem[];
    expect(list.find(c => c.name === "general")?.isMember).toBe(true);

    // Delete the user and verify subsequent channel requests return 401 (never 500)
    await db.delete(users).where(eq(users.id, legacyUser.id));

    expect((await app.request("/channels", {
      headers: { authorization: `Bearer ${legacyToken}` },
    })).status).toBe(401);
    expect((await app.request(`/channels/${randomId}/join`, {
      method: "POST",
      headers: { authorization: `Bearer ${legacyToken}` },
    })).status).toBe(401);
  });
});
