# @huddle/api

Hono + Zod OpenAPI backend for Huddle. SQLite / Turso (libSQL) + Drizzle.
Deep modules: each `src/routes/<name>/` exposes only `index.ts`.

For the frontend team's Day-1 contract and copy-pasteable TypeScript types, see [api-contract.md](./api-contract.md).

## Routes (seams)

- `GET /` — API metadata
- `GET /health` — health & database readiness check
- `GET /doc` — OpenAPI 3.0 spec
- `GET /reference` — Scalar interactive API docs
- `src/routes/auth/auth.index.ts` — `POST /auth/register`, `POST /auth/login`, `GET /auth/me`
- `src/routes/channels/channels.index.ts` — `GET /channels`, `GET /channels/{id}`, `POST /channels/{id}/join`, `GET /channels/{id}/messages`, `POST /channels/{id}/messages`
- `src/routes/websockets/websocket.index.ts` — `GET /ws/channels/{id}` (optional live broadcast)

## Environment Variables

```sh
cp .env.example .env
```

| var                   | default                                                                                                        | notes                                                                         |
| --------------------- | -------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `NODE_ENV`            | `development`                                                                                                  | Set to `production` when hosted                                               |
| `HOST`                | `0.0.0.0`                                                                                                      | Bind address                                                                  |
| `PORT`                | `4444`                                                                                                         | Automatically respects platform `PORT`                                        |
| `LOG_LEVEL`           | `info`                                                                                                         | `fatal \| error \| warn \| info \| debug \| trace \| silent`                  |
| `DATABASE_URL`        | `file:./local.db`                                                                                              | Local SQLite file (e.g. `file:/data/huddle.db`) or Turso (`libsql://...`)     |
| `DATABASE_AUTH_TOKEN` | _(unset)_                                                                                                      | Required in production when using remote Turso/libSQL                         |
| `JWT_SECRET`          | `dev-only-…`                                                                                                   | Min 16 chars; **must** be overridden in production                            |
| `JWT_EXPIRES_IN`      | `7d`                                                                                                           | Supports `s`, `m`, `h`, `d` suffixes (e.g. `7d`, `24h`)                       |
| `CORS_ORIGIN`         | `http://localhost:5173,http://127.0.0.1:5173,http://localhost:3000,https://*.vercel.app,https://*.netlify.app` | Comma-separated origins, wildcard subdomains (`https://*.vercel.app`), or `*` |

## Local Development

```sh
pnpm install
pnpm dev
pnpm typecheck
pnpm lint
pnpm test
```

On startup, `src/index.ts` automatically ensures the SQLite/libSQL tables exist and idempotently seeds default channels (`#general`, `#random`, `#announcements`). You can also run `pnpm db:seed` manually.

## Hosting the Backend

### Option A: Hetzner VPS + PM2 + Caddy (Live Production Setup)

Hosted at `https://huddle-api.oluwasetemi.dev` on `5.78.43.57` (`/home/setemiojo/hosts/huddle-api`, PM2 process `huddle-api` on `127.0.0.1:4455` behind Caddy).

A dedicated GitHub deploy key (`github.com-huddle-api`) is configured on the server. After pushing to `main`, update the live server with:

```sh
ssh 5.78.43.57 'cd /home/setemiojo/hosts/huddle-api && git fetch origin main && git reset --hard origin/main && pnpm install --filter @huddle/api... --frozen-lockfile && pnpm --filter @huddle/api build && cd apps/api && pm2 startOrReload ecosystem.config.cjs --update-env'
```

_(Note: `apps/api/.env` and `/home/setemiojo/hosts/huddle-api/data/huddle.db` are untracked/gitignored and preserved across updates.)_

### Option B: Docker (Render, Railway, Fly.io, Coolify, VPS)

Build from the **monorepo root** using `apps/api/Dockerfile`:

```sh
docker build -f apps/api/Dockerfile -t huddle-api .
docker run -p 4444:4444 \
  -e NODE_ENV=production \
  -e JWT_SECRET="$(openssl rand -hex 32)" \
  -e CORS_ORIGIN="http://localhost:5173,https://*.vercel.app,https://*.netlify.app" \
  -v huddle-data:/data \
  huddle-api
```

### Option C: Hosted Node + Turso (Zero-Disk / Ephemeral Hosts like Render Free Tier)

1. Create a Turso database (`libsql://...`) and auth token.
2. Deploy with:
   - **Dockerfile path**: `apps/api/Dockerfile` (from repo root) — or Build Command `pnpm install --frozen-lockfile && pnpm --filter @huddle/api build` and Start Command `pnpm --filter @huddle/api start`.
   - **Health Check Path**: `/health`
   - **Env vars**:
     - `NODE_ENV=production`
     - `JWT_SECRET=<at least 32 random chars>`
     - `DATABASE_URL=libsql://<your-db>.turso.io`
     - `DATABASE_AUTH_TOKEN=<your-turso-token>`
     - `CORS_ORIGIN=http://localhost:5173,https://*.vercel.app,https://*.netlify.app` (add custom domains as needed)
3. Verify the live deployment:
   - `GET https://<your-api>/health` returns `200` `{ "status": "ok", "database": "ok", ... }`
   - `GET https://<your-api>/reference` opens the interactive Scalar docs
   - Share `VITE_API_BASE_URL=https://<your-api>` and [api-contract.md](./api-contract.md) with the frontend team.

## Sprint Flow Test

`src/routes/channels/channels.test.ts` encodes the Sprint Definition of Success:
Register → Auto-join `#general` → List channels (`isMember`) → `403` unjoined gate → Idempotent `/join` → User A sends → User B reads & polls via `?after=` → Persists on re-fetch.
