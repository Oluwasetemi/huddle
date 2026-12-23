// The app's flows, with the steps a user takes, against a fake of the Huddle API that keeps to its contract
// (apps/api/api-contract.md). Names here are made up.
import { type App, expect, open, test } from "nsh/test";

const SERVER = "http://127.0.0.1:4444";
const ADA = { id: 1, name: "Ada Lovelace", email: "ada@example.com", createdAt: "", updatedAt: "" };
const GRACE = { id: 2, name: "Grace Hopper", email: "grace@example.com", createdAt: "", updatedAt: "" };

interface Fake {
  /** Channel ids the signed-in user is in. */
  joined: Set<number>;
  messages: { id: number; channelId: number; userId: number; text: string; createdAt: string }[];
  /** The bodies of the messages posted, in order. */
  posted: string[];
  /** Make the next posts fail. */
  failPosts: boolean;
  /** Every request, as "METHOD path". */
  seen: string[];
}

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

/** A server with three channels; Ada is in #general, which has two messages from Grace. */
function fakeApi(over: Partial<Fake> = {}) {
  const fake: Fake = {
    joined: new Set([1]),
    messages: [
      { id: 1, channelId: 1, userId: 2, text: "Morning, team", createdAt: minutesAgo(30) },
      { id: 2, channelId: 1, userId: 2, text: "Standup in ten", createdAt: minutesAgo(29) },
    ],
    posted: [],
    failPosts: false,
    seen: [],
    ...over,
  };
  const CHANNELS = [
    { id: 1, name: "general", description: "Team-wide announcements and everyday conversation" },
    { id: 2, name: "random", description: "Off-topic chatter" },
    { id: 3, name: "announcements", description: null },
  ];
  const channel = (id: number) => {
    const found = CHANNELS.find((c) => c.id === id)!;
    return { ...found, isMember: fake.joined.has(id), memberCount: fake.joined.has(id) ? 2 : 1, createdAt: "", updatedAt: "" };
  };
  const withAuthor = (m: Fake["messages"][number]) => ({ ...m, author: m.userId === 1 ? ADA : GRACE });
  const authorized = (headers: Record<string, string>) =>
    (headers.authorization ?? headers.Authorization) === "Bearer token-ada";
  const unauthorized = { status: 401, body: { message: "Unauthorized" } };
  const record = (method: string, url: string) => fake.seen.push(`${method} ${url.slice(SERVER.length)}`);

  const network = {
    [`POST ${SERVER}/auth/login`]: (req: { url: string; body?: string | null }) => {
      record("POST", req.url);
      const { email, password } = JSON.parse(req.body ?? "{}");
      return email === ADA.email && password === "password123"
        ? { body: { user: ADA, token: "token-ada" } }
        : { status: 401, body: { message: "Invalid email or password" } };
    },
    [`POST ${SERVER}/auth/register`]: (req: { url: string; body?: string | null }) => {
      record("POST", req.url);
      const { name, email } = JSON.parse(req.body ?? "{}");
      if (email === ADA.email) return { status: 409, body: { message: "Email already in use" } };
      return { body: { user: { ...ADA, name, email }, token: "token-ada" } };
    },
    [`GET ${SERVER}/auth/me`]: (req: { url: string; headers: Record<string, string> }) => {
      record("GET", req.url);
      return authorized(req.headers) ? { body: ADA } : unauthorized;
    },
    [`GET ${SERVER}/channels`]: (req: { url: string; headers: Record<string, string> }) => {
      record("GET", req.url);
      return authorized(req.headers) ? { body: CHANNELS.map((c) => channel(c.id)) } : unauthorized;
    },
    [`POST ${SERVER}/channels/*/join`]: (req: { url: string; headers: Record<string, string> }) => {
      record("POST", req.url);
      const id = Number(/channels\/(\d+)/.exec(req.url)![1]);
      fake.joined.add(id);
      return { body: channel(id) };
    },
    [`GET ${SERVER}/channels/*/messages*`]: (req: { url: string; headers: Record<string, string> }) => {
      record("GET", req.url);
      if (!authorized(req.headers)) return unauthorized;
      const url = new URL(req.url);
      const id = Number(/channels\/(\d+)/.exec(url.pathname)![1]);
      if (!fake.joined.has(id)) return { status: 403, body: { message: "You must join this channel before viewing messages" } };
      const limit = Number(url.searchParams.get("limit") ?? 50);
      const after = url.searchParams.get("after");
      const before = url.searchParams.get("beforeId");
      let found = fake.messages.filter((m) => m.channelId === id);
      if (after !== null) return { body: found.filter((m) => m.id > Number(after)).slice(0, limit).map(withAuthor) };
      if (before !== null) found = found.filter((m) => m.id < Number(before));
      return { body: found.slice(-limit).map(withAuthor) };
    },
    [`POST ${SERVER}/channels/*/messages`]: (req: { url: string; body?: string | null }) => {
      record("POST", req.url);
      if (fake.failPosts) return { error: "connection reset" };
      const id = Number(/channels\/(\d+)/.exec(req.url)![1]);
      const { text } = JSON.parse(req.body ?? "{}");
      fake.posted.push(text);
      const message = { id: fake.messages.length + 1, channelId: id, userId: 1, text, createdAt: new Date().toISOString() };
      fake.messages.push(message);
      return { body: withAuthor(message) };
    },
  };
  return { fake, network };
}

const SIGNED_IN = { session: JSON.stringify({ user: ADA, token: "token-ada" }) };

async function start(options: { storage?: Record<string, string>; fake?: Partial<Fake> } = {}) {
  const { fake, network } = fakeApi(options.fake);
  const app = await open("./app.tsx", { platform: "android", storage: options.storage ?? {}, network, clock: {} });
  return { app, fake };
}

async function signInAsAda(app: App) {
  await app.type("label:Email", "ada@example.com");
  await app.type("label:Password", "password123");
  await app.press("role:button[Sign in]");
  await app.waitFor("#general");
}

test("signs in, and says so when the password is wrong", async () => {
  const { app } = await start();
  await app.waitFor("Huddle");
  await app.type("label:Email", "Ada@Example.com ");
  await app.type("label:Password", "wrong-password");
  await app.press("role:button[Sign in]");
  await app.waitFor("Invalid email or password");

  await app.clear("label:Password");
  await app.type("label:Password", "password123");
  await app.press("role:button[Sign in]");
  await app.waitFor("#general");
  expect(app.shows("#random")).toBe(true);
  expect(app.shows("Joined")).toBe(true);
  expect(JSON.parse(app.storage().session!).token).toBe("token-ada");
});

test("checks the form before asking the server", async () => {
  const { app, fake } = await start();
  await app.press("role:tab[Create account]");
  await app.type("label:Email", "not-an-email");
  await app.type("label:Password", "short");
  await app.press("role:button[Create account]");
  expect(app.shows("Add your name.")).toBe(true);
  expect(app.shows("Enter an email, like ada@example.com.")).toBe(true);
  expect(app.shows("Use at least 8 characters.")).toBe(true);
  expect(fake.seen).toEqual([]);
});

test("creates an account and lands on the channels", async () => {
  const { app, fake } = await start();
  await app.press("role:tab[Create account]");
  await app.type("label:Name", "Katherine Johnson");
  await app.type("label:Email", "kj@example.com");
  await app.type("label:Password", "password123");
  await app.press("role:button[Create account]");
  await app.waitFor("#general");
  expect(fake.seen).toContain("POST /auth/register");
  await app.press("label:Account");
  await app.waitFor("Katherine Johnson");
});

test("an email already in use is said plainly", async () => {
  const { app } = await start();
  await app.press("role:tab[Create account]");
  await app.type("label:Name", "Ada");
  await app.type("label:Email", "ada@example.com");
  await app.type("label:Password", "password123");
  await app.press("role:button[Create account]");
  await app.waitFor("Email already in use");
});

test("a server that cannot be reached is named", async () => {
  const { app } = await start();
  await app.press("label:Change server");
  await app.clear("label:Server address");
  await app.type("label:Server address", "192.168.1.50:4444/");
  await app.type("label:Email", "ada@example.com");
  await app.type("label:Password", "password123");
  await app.press("role:button[Sign in]");
  await app.waitFor("Can't reach http://192.168.1.50:4444. Check the server address and your connection.");
});

test("opens signed in, and an expired session goes back to sign-in", async () => {
  const { app } = await start({ storage: SIGNED_IN });
  await app.waitFor("#general");

  const expired = await start({ storage: { session: JSON.stringify({ user: ADA, token: "old" }) } });
  await expired.app.waitFor("Your session ended. Sign in again.");
  expect(expired.app.storage().session).toBeUndefined();
});

test("reads a channel, sends a message, and sees replies as they come", async () => {
  const { app, fake } = await start({ storage: SIGNED_IN });
  await app.press("label:#general");
  await app.waitFor("Standup in ten");
  expect(app.shows("Grace Hopper")).toBe(true);
  expect(app.shows("Today")).toBe(true);
  expect(app.shows("This is the start of #general.")).toBe(true);

  await app.type("label:Message #general", "  On my way  ");
  await app.press("label:Send");
  await app.waitFor("On my way");
  expect(fake.posted).toEqual(["On my way"]);
  expect(app.value("label:Message #general")).toBe("");

  // Grace writes from her phone; the next poll brings it.
  fake.messages.push({ id: 99, channelId: 1, userId: 2, text: "See you there", createdAt: new Date().toISOString() });
  await app.waitFor("See you there");
  expect(fake.seen.some((request) => request.includes("after=3"))).toBe(true);
});

test("a message that could not be sent can be sent again", async () => {
  const { app, fake } = await start({ storage: SIGNED_IN, fake: { failPosts: true } });
  await app.press("label:#general");
  await app.waitFor("Standup in ten");
  await app.type("label:Message #general", "Hello?");
  await app.press("label:Send");
  await app.waitFor("Not sent.");
  fake.failPosts = false;
  await app.press("role:button[Retry]");
  await app.waitFor("Not sent.", { state: "gone" });
  expect(fake.posted).toEqual(["Hello?"]);
});

test("a channel is joined before it is read", async () => {
  const { app, fake } = await start({ storage: SIGNED_IN });
  await app.press("label:#random");
  await app.waitFor("Join to read the conversation and write in it.");
  expect(fake.seen.some((request) => request.startsWith("GET /channels/2/messages"))).toBe(false);
  await app.press("role:button[Join #random]");
  await app.waitFor("No messages in #random yet. Say hello.");
  expect(fake.joined.has(2)).toBe(true);
});

test("signing out forgets the session", async () => {
  const { app } = await start({ storage: SIGNED_IN });
  await app.press("label:Account");
  await app.waitFor("ada@example.com");
  await app.press("role:button[Sign out]");
  await app.waitFor("role:button[Sign in]");
  expect(app.storage().session).toBeUndefined();
  await signInAsAda(app);
});
