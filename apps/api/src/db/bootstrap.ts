import { sql } from "drizzle-orm";

import db from "@/db";
import { channelMembers, channels } from "@/db/schema";
import env from "@/env";

export const DEFAULT_CHANNEL_NAME = "general";

export const DEFAULT_CHANNELS = [
  {
    name: DEFAULT_CHANNEL_NAME,
    description: "Team-wide announcements and everyday conversation",
  },
  {
    name: "random",
    description: "Off-topic chat, links, and watercooler banter",
  },
  {
    name: "announcements",
    description: "Important team updates, launches, and milestones",
  },
] as const;

const SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS "tasks" (
    "id" integer PRIMARY KEY AUTOINCREMENT NOT NULL,
    "name" text NOT NULL,
    "done" integer DEFAULT false NOT NULL,
    "created_at" integer,
    "updated_at" integer
  )`,
  `CREATE TABLE IF NOT EXISTS "users" (
    "id" integer PRIMARY KEY AUTOINCREMENT NOT NULL,
    "name" text NOT NULL,
    "email" text NOT NULL UNIQUE,
    "password_hash" text NOT NULL,
    "created_at" integer NOT NULL,
    "updated_at" integer NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS "channels" (
    "id" integer PRIMARY KEY AUTOINCREMENT NOT NULL,
    "name" text NOT NULL UNIQUE,
    "description" text,
    "created_at" integer NOT NULL,
    "updated_at" integer NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS "channel_members" (
    "channel_id" integer NOT NULL REFERENCES "channels"("id") ON DELETE cascade,
    "user_id" integer NOT NULL REFERENCES "users"("id") ON DELETE cascade,
    "joined_at" integer NOT NULL,
    PRIMARY KEY("channel_id", "user_id")
  )`,
  `CREATE TABLE IF NOT EXISTS "messages" (
    "id" integer PRIMARY KEY AUTOINCREMENT NOT NULL,
    "channel_id" integer NOT NULL REFERENCES "channels"("id") ON DELETE cascade,
    "user_id" integer NOT NULL REFERENCES "users"("id") ON DELETE cascade,
    "text" text NOT NULL,
    "created_at" integer NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS "idx_messages_channel_id" ON "messages" ("channel_id", "id")`,
  `CREATE INDEX IF NOT EXISTS "idx_channel_members_user_id" ON "channel_members" ("user_id")`,
] as const;

export async function ensureDatabasePragmas(): Promise<void> {
  await db.run(sql.raw("PRAGMA foreign_keys = ON"));
  if (env.DATABASE_URL.startsWith("file:")) {
    await db.run(sql.raw("PRAGMA journal_mode = WAL"));
    await db.run(sql.raw("PRAGMA busy_timeout = 5000"));
  }
}

export async function ensureDatabaseSchema(): Promise<void> {
  await ensureDatabasePragmas();
  for (const statement of SCHEMA_STATEMENTS) {
    await db.run(sql.raw(statement));
  }
}

export async function seedDefaultChannels(): Promise<void> {
  await db
    .insert(channels)
    .values([...DEFAULT_CHANNELS])
    .onConflictDoNothing({ target: channels.name });
}

export async function backfillDefaultChannelMemberships(): Promise<void> {
  await db.run(
    sql`INSERT OR IGNORE INTO "channel_members" ("channel_id", "user_id", "joined_at")
        SELECT c."id", u."id", unixepoch()
        FROM "users" u
        INNER JOIN "channels" c ON c."name" = ${DEFAULT_CHANNEL_NAME}`,
  );
}

export async function ensureUserInDefaultChannel(userId: number): Promise<void> {
  const defaultChannel = await db.query.channels.findFirst({
    where(fields, ops) {
      return ops.eq(fields.name, DEFAULT_CHANNEL_NAME);
    },
  });

  if (!defaultChannel)
    return;

  await db
    .insert(channelMembers)
    .values({ channelId: defaultChannel.id, userId })
    .onConflictDoNothing();
}

export async function checkDatabaseHealth(): Promise<boolean> {
  try {
    await db.run(sql`SELECT 1`);
    return true;
  }
  catch {
    return false;
  }
}

export async function initializeDatabase(): Promise<void> {
  await ensureDatabaseSchema();
  await seedDefaultChannels();
  await backfillDefaultChannelMemberships();
}
