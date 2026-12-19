import { and, asc, count, desc, eq, gt, lt } from "drizzle-orm";
import * as HttpStatusCodes from "stoker/http-status-codes";

import type { AppRouteHandler } from "@/lib/types";

import db from "@/db";
import { channelMembers, messages, users } from "@/db/schema";
import { messagesChannelName } from "@/routes/websockets/messages.channel";
import { wsManager } from "@/routes/websockets/websocket.manager";

import type {
  GetChannelRoute,
  JoinChannelRoute,
  ListChannelsRoute,
  ListMessagesRoute,
  PostMessageRoute,
} from "./channels.routes";

async function isChannelMember(channelId: number, userId: number): Promise<boolean> {
  const membership = await db.query.channelMembers.findFirst({
    where(fields, ops) {
      return ops.and(ops.eq(fields.channelId, channelId), ops.eq(fields.userId, userId));
    },
  });
  return Boolean(membership);
}

async function getChannelMemberCount(channelId: number): Promise<number> {
  const [row] = await db
    .select({ value: count() })
    .from(channelMembers)
    .where(eq(channelMembers.channelId, channelId));
  return row?.value ?? 0;
}

export const listChannels: AppRouteHandler<ListChannelsRoute> = async (c) => {
  const userId = c.get("userId");
  if (!userId) {
    return c.json({ message: "Unauthorized" }, HttpStatusCodes.UNAUTHORIZED);
  }

  const [channelRows, memberCounts, userMemberships] = await Promise.all([
    db.query.channels.findMany({ orderBy: (f, ops) => [ops.asc(f.id)] }),
    db
      .select({
        channelId: channelMembers.channelId,
        memberCount: count(),
      })
      .from(channelMembers)
      .groupBy(channelMembers.channelId),
    db
      .select({ channelId: channelMembers.channelId })
      .from(channelMembers)
      .where(eq(channelMembers.userId, userId)),
  ]);

  const countByChannel = new Map(memberCounts.map(row => [row.channelId, row.memberCount]));
  const joinedChannelIds = new Set(userMemberships.map(row => row.channelId));

  const enriched = channelRows.map(channel => ({
    ...channel,
    isMember: joinedChannelIds.has(channel.id),
    memberCount: countByChannel.get(channel.id) ?? 0,
  }));

  c.header("Cache-Control", "no-store");
  return c.json(enriched, HttpStatusCodes.OK);
};

export const getChannel: AppRouteHandler<GetChannelRoute> = async (c) => {
  const userId = c.get("userId");
  if (!userId) {
    return c.json({ message: "Unauthorized" }, HttpStatusCodes.UNAUTHORIZED);
  }
  const { id } = c.req.valid("param");

  const channel = await db.query.channels.findFirst({
    where(fields, ops) {
      return ops.eq(fields.id, id);
    },
  });
  if (!channel) {
    return c.json({ message: "Channel not found" }, HttpStatusCodes.NOT_FOUND);
  }

  const [isMember, memberCount] = await Promise.all([
    isChannelMember(id, userId),
    getChannelMemberCount(id),
  ]);

  c.header("Cache-Control", "no-store");
  return c.json({ ...channel, isMember, memberCount }, HttpStatusCodes.OK);
};

export const joinChannel: AppRouteHandler<JoinChannelRoute> = async (c) => {
  const userId = c.get("userId");
  if (!userId) {
    return c.json({ message: "Unauthorized" }, HttpStatusCodes.UNAUTHORIZED);
  }
  const { id } = c.req.valid("param");

  const channel = await db.query.channels.findFirst({
    where(fields, ops) {
      return ops.eq(fields.id, id);
    },
  });
  if (!channel) {
    return c.json({ message: "Channel not found" }, HttpStatusCodes.NOT_FOUND);
  }

  await db
    .insert(channelMembers)
    .values({ channelId: id, userId })
    .onConflictDoNothing();

  const memberCount = await getChannelMemberCount(id);

  return c.json(
    {
      ...channel,
      isMember: true,
      memberCount,
    },
    HttpStatusCodes.OK,
  );
};

export const listMessages: AppRouteHandler<ListMessagesRoute> = async (c) => {
  const userId = c.get("userId");
  if (!userId) {
    return c.json({ message: "Unauthorized" }, HttpStatusCodes.UNAUTHORIZED);
  }
  const { id } = c.req.valid("param");
  const { limit, after, afterId, before, beforeId } = c.req.valid("query");

  const channel = await db.query.channels.findFirst({
    where(fields, ops) {
      return ops.eq(fields.id, id);
    },
  });
  if (!channel) {
    return c.json({ message: "Channel not found" }, HttpStatusCodes.NOT_FOUND);
  }

  const member = await isChannelMember(id, userId);
  if (!member) {
    return c.json(
      { message: "You must join this channel before viewing messages" },
      HttpStatusCodes.FORBIDDEN,
    );
  }

  const afterCursor = after ?? afterId;
  const beforeCursor = beforeId ?? before;

  const conditions = [eq(messages.channelId, id)];
  if (afterCursor !== undefined) {
    conditions.push(gt(messages.id, afterCursor));
  }
  if (beforeCursor !== undefined) {
    conditions.push(lt(messages.id, beforeCursor));
  }

  const whereClause = conditions.length === 1 ? conditions[0] : and(...conditions);

  const selectFields = {
    id: messages.id,
    channelId: messages.channelId,
    userId: messages.userId,
    text: messages.text,
    createdAt: messages.createdAt,
    authorId: users.id,
    authorName: users.name,
    authorEmail: users.email,
  };

  // When polling with ?after=<id>, read forward in ascending order.
  // Otherwise read the latest `limit` messages and reverse to chronological (oldest-first).
  const rows = afterCursor !== undefined
    ? await db
        .select(selectFields)
        .from(messages)
        .innerJoin(users, eq(messages.userId, users.id))
        .where(whereClause)
        .orderBy(asc(messages.id))
        .limit(limit)
    : (await db
        .select(selectFields)
        .from(messages)
        .innerJoin(users, eq(messages.userId, users.id))
        .where(whereClause)
        .orderBy(desc(messages.id))
        .limit(limit)).reverse();

  const chronological = rows.map(r => ({
    id: r.id,
    channelId: r.channelId,
    userId: r.userId,
    text: r.text,
    createdAt: r.createdAt,
    author: { id: r.authorId, name: r.authorName, email: r.authorEmail },
  }));

  c.header("Cache-Control", "no-store");
  return c.json(chronological, HttpStatusCodes.OK);
};

export const postMessage: AppRouteHandler<PostMessageRoute> = async (c) => {
  const userId = c.get("userId");
  const user = c.get("user");
  if (!userId || !user) {
    return c.json({ message: "Unauthorized" }, HttpStatusCodes.UNAUTHORIZED);
  }
  const { id } = c.req.valid("param");
  const { text } = c.req.valid("json");

  const channel = await db.query.channels.findFirst({
    where(fields, ops) {
      return ops.eq(fields.id, id);
    },
  });
  if (!channel) {
    return c.json({ message: "Channel not found" }, HttpStatusCodes.NOT_FOUND);
  }

  const member = await isChannelMember(id, userId);
  if (!member) {
    return c.json(
      { message: "You must join this channel before sending messages" },
      HttpStatusCodes.FORBIDDEN,
    );
  }

  const [inserted] = await db.insert(messages).values({ channelId: id, userId, text }).returning();

  const message = {
    ...inserted,
    author: user,
  };

  wsManager.broadcast(messagesChannelName(id), {
    type: "message.created",
    channelId: id,
    message,
  });

  return c.json(message, HttpStatusCodes.OK);
};
