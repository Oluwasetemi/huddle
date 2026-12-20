# Huddle Backend — Frontend API Contract

> Locked Day-1 contract for the Huddle Frontend Sprint.
> Interactive OpenAPI docs are also served live at `GET /reference` (spec at `GET /doc`).

## 1. Locked Day-1 Decisions

| Area                    | Decision                                                                                                                                                                                                                                                                                                                   |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Base URL**            | Set `VITE_API_BASE_URL` to the hosted API origin (no trailing slash, e.g. `https://huddle-api.example.com` or `http://localhost:4444`).                                                                                                                                                                                    |
| **Auth Mechanism**      | **Bearer JWT** in `Authorization: Bearer <token>` header. Do **not** send cookies (`credentials` not needed). Tokens expire in `7d` by default.                                                                                                                                                                            |
| **Post-Register Flow**  | `POST /auth/register` returns `{ user, token }` (`200 OK`) — **auto-login supported immediately** (store token, hydrate user, navigate to `/channels`).                                                                                                                                                                    |
| **Logout**              | Stateless JWT: clear the stored token on the client and redirect to `/`.                                                                                                                                                                                                                                                   |
| **Error Shape**         | Every non-2xx JSON error (`400`, `401`, `403`, `404`, `409`, `413`, `422`, `429`, `500`) includes a top-level `{ "message": string }`. `422` validation errors also include `{ "success": false, "error": { "name": "ZodError", "issues": [...] } }`. `429` rate-limit responses include a `Retry-After` header (seconds). |
| **Pre-Seeded Channels** | Bootstraps automatically on startup: `#general`, `#random`, `#announcements`.                                                                                                                                                                                                                                              |
| **Channel Membership**  | Newly registered users are **auto-joined to `#general`**. `GET /channels` returns `isMember: boolean` and `memberCount: number`. `POST /channels/:id/join` is **idempotent** (`200 OK` whether newly joined or already a member). Reading/sending messages in an unjoined channel returns `403`.                           |
| **Real-Time Transport** | **Short-polling every 3–4s** via `GET /channels/:id/messages?after=<lastMessageId>` (use `0` or omit `after` when empty). If a poll returns `messages.length === limit`, re-poll immediately using the last message's `id`.                                                                                                |
| **Message Order**       | Always **chronological (oldest-first)**.                                                                                                                                                                                                                                                                                   |
| **CORS**                | Allows `http://localhost:5173`, `http://127.0.0.1:5173`, `http://localhost:3000`, `https://*.vercel.app`, `https://*.netlify.app` by default (configurable via `CORS_ORIGIN`).                                                                                                                                             |

---

## 2. Endpoints

### Health

#### `GET /health`

No auth required. Use to verify the backend is up.

```json
{
  "status": "ok",
  "database": "ok",
  "commit": "3140e7f",
  "timestamp": "2026-12-19T21:00:00.000Z"
}
```

---

### Auth

#### `POST /auth/register`

Creates a user, auto-joins `#general`, and returns `{ user, token }`.

**Request body:**

```json
{
  "name": "Ada Lovelace",
  "email": "ada@example.com",
  "password": "password123"
}
```

Validation rules: `name` 1–100 chars (trimmed), `email` valid email (trimmed & lowercased), `password` 8–128 chars.

**Responses:**

- `200 OK`: `{ "user": User, "token": string }`
- `409 Conflict`: `{ "message": "Email already in use" }`
- `422 Unprocessable Entity`: `{ "success": false, "message": "...", "error": { ... } }`

#### `POST /auth/login`

**Request body:**

```json
{
  "email": "ada@example.com",
  "password": "password123"
}
```

**Responses:**

- `200 OK`: `{ "user": User, "token": string }`
- `401 Unauthorized`: `{ "message": "Invalid email or password" }`
- `422 Unprocessable Entity`: `{ "success": false, "message": "...", "error": { ... } }`

#### `GET /auth/me`

Requires `Authorization: Bearer <token>`. Response has `Cache-Control: no-store`.

**Responses:**

- `200 OK`: `User`
- `401 Unauthorized`: `{ "message": "Unauthorized" }`

---

### Channels

All `/channels` endpoints require `Authorization: Bearer <token>`.

#### `GET /channels`

Returns all channels ordered by `id` ascending.

**Response (`200 OK`):**

```json
[
  {
    "id": 1,
    "name": "general",
    "description": "Team-wide announcements and everyday conversation",
    "isMember": true,
    "memberCount": 2,
    "createdAt": "2026-12-19T21:00:00.000Z",
    "updatedAt": "2026-12-19T21:00:00.000Z"
  }
]
```

#### `GET /channels/:id`

Returns a single channel with `isMember` and `memberCount`.

**Responses:**

- `200 OK`: `Channel`
- `404 Not Found`: `{ "message": "Channel not found" }`

#### `POST /channels/:id/join`

Idempotently joins the authenticated user to channel `:id`.

**Responses:**

- `200 OK`: `Channel` (with `"isMember": true` and updated `"memberCount"`)
- `404 Not Found`: `{ "message": "Channel not found" }`

---

### Messages

All message endpoints require `Authorization: Bearer <token>` and channel membership.

#### `GET /channels/:id/messages`

Returns messages in **chronological (oldest-first)** order. Response has `Cache-Control: no-store`.

**Query params (all optional):**

- `limit` — `1..100` (default `50`)
- `after` (alias `afterId`) — non-negative integer (`>= 0`; empty string is treated as omitted). Returns messages with `id > after` in oldest-first order (ideal for 3–4s live polling). If the response contains `limit` items, immediately poll again using the last item's `id`.
- `beforeId` (alias `before`) — positive integer (`>= 1`). Returns older messages with `id < beforeId` in oldest-first order. If both `after` and `beforeId` are supplied, returns messages with `after < id < beforeId` in oldest-first order.

**Response (`200 OK`):**

```json
[
  {
    "id": 10,
    "channelId": 1,
    "userId": 1,
    "text": "Hello team!",
    "createdAt": "2026-12-19T21:05:00.000Z",
    "author": {
      "id": 1,
      "name": "Ada Lovelace",
      "email": "ada@example.com"
    }
  }
]
```

**Error responses:**

- `401 Unauthorized`: `{ "message": "Unauthorized" }`
- `403 Forbidden`: `{ "message": "You must join this channel before viewing messages" }`
- `404 Not Found`: `{ "message": "Channel not found" }`

#### `POST /channels/:id/messages`

**Request body:**

```json
{
  "text": "Hello team!"
}
```

Validation rules: `text` is trimmed, 1–2000 characters. Whitespace-only strings return `422`.

**Responses:**

- `200 OK`: `Message` (with embedded `author`)
- `401 Unauthorized`: `{ "message": "Unauthorized" }`
- `403 Forbidden`: `{ "message": "You must join this channel before sending messages" }`
- `404 Not Found`: `{ "message": "Channel not found" }`
- `422 Unprocessable Entity`: `{ "success": false, "message": "...", "error": { ... } }`

---

## 3. Ready-to-Use `src/types/api.ts`

```ts
export type User = {
  id: number;
  name: string;
  email: string;
  createdAt: string;
  updatedAt: string;
};

export type AuthResponse = {
  user: User;
  token: string;
};

export type RegisterRequest = {
  name: string;
  email: string;
  password: string;
};

export type LoginRequest = {
  email: string;
  password: string;
};

export type Channel = {
  id: number;
  name: string;
  description: string | null;
  isMember: boolean;
  memberCount: number;
  createdAt: string;
  updatedAt: string;
};

export type MessageAuthor = {
  id: number;
  name: string;
  email: string;
};

export type Message = {
  id: number;
  channelId: number;
  userId: number;
  text: string;
  createdAt: string;
  author: MessageAuthor;
};

export type SendMessageRequest = {
  text: string;
};

export type ApiValidationIssue = {
  code: string;
  path: Array<string | number>;
  message: string;
};

export type ApiError = {
  message: string;
  success?: false;
  error?: {
    name: string;
    issues: ApiValidationIssue[];
  };
};
```

---

## 4. Quick Smoke Test (HTTPie)

```sh
API=http://localhost:4444

# 1. Health check
http GET $API/health

# 2. Register (returns token; auto-joins #general)
TOKEN=$(http --body POST $API/auth/register name="Ada" email="ada@example.com" password="password123" | jq -r .token)

# 3. Verify session hydration
http GET $API/auth/me "Authorization:Bearer $TOKEN"

# 4. List channels (general has isMember=true; random has isMember=false)
http GET $API/channels "Authorization:Bearer $TOKEN"

# 5. Join #random (channel 2) — idempotent
http POST $API/channels/2/join "Authorization:Bearer $TOKEN"

# 6. Send & poll messages
http POST $API/channels/1/messages "Authorization:Bearer $TOKEN" text="Hello Huddle!"
http GET "$API/channels/1/messages?limit=50" "Authorization:Bearer $TOKEN"
http GET "$API/channels/1/messages?after=1" "Authorization:Bearer $TOKEN"
```
