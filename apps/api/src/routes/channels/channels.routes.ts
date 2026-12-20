import { createRoute, z } from "@hono/zod-openapi";
import * as HttpStatusCodes from "stoker/http-status-codes";
import { jsonContent, jsonContentRequired } from "stoker/openapi/helpers";
import { createErrorSchema } from "stoker/openapi/schemas";

import {
  channelWithMembershipSchema,
  insertMessageInputSchema,
  messageWithAuthorSchema,
} from "@/db/schema";

const tags = ["Channels"];

const messageErrorSchema = z.object({
  message: z.string(),
});

const channelIdParams = z.object({
  id: z.coerce.number().int().positive(),
});

const optionalNonNegativeInt = z.preprocess(
  val => (val === "" ? undefined : val),
  z.coerce.number().int().nonnegative().optional(),
);

const optionalPositiveInt = z.preprocess(
  val => (val === "" ? undefined : val),
  z.coerce.number().int().positive().optional(),
);

const messageListQuery = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  after: optionalNonNegativeInt,
  afterId: optionalNonNegativeInt,
  before: optionalPositiveInt,
  beforeId: optionalPositiveInt,
});

export const listChannels = createRoute({
  path: "/channels",
  method: "get",
  tags,
  summary: "List all channels",
  description: "Returns all workspace channels ordered by ID, including whether the current user is a member.",
  security: [{ Bearer: [] }],
  responses: {
    [HttpStatusCodes.OK]: jsonContent(z.array(channelWithMembershipSchema), "Channels"),
    [HttpStatusCodes.UNAUTHORIZED]: jsonContent(messageErrorSchema, "Unauthorized"),
  },
});

export const getChannel = createRoute({
  path: "/channels/{id}",
  method: "get",
  tags,
  summary: "Get a single channel",
  description: "Returns channel metadata and the current user's membership status.",
  security: [{ Bearer: [] }],
  request: {
    params: channelIdParams,
  },
  responses: {
    [HttpStatusCodes.OK]: jsonContent(channelWithMembershipSchema, "Channel"),
    [HttpStatusCodes.NOT_FOUND]: jsonContent(messageErrorSchema, "Channel not found"),
    [HttpStatusCodes.UNAUTHORIZED]: jsonContent(messageErrorSchema, "Unauthorized"),
    [HttpStatusCodes.UNPROCESSABLE_ENTITY]: jsonContent(
      createErrorSchema(channelIdParams),
      "Invalid params",
    ),
  },
});

export const joinChannel = createRoute({
  path: "/channels/{id}/join",
  method: "post",
  tags,
  summary: "Join a channel (idempotent)",
  description: "Adds the authenticated user to the channel. Safe to call repeatedly if already a member.",
  security: [{ Bearer: [] }],
  request: {
    params: channelIdParams,
  },
  responses: {
    [HttpStatusCodes.OK]: jsonContent(channelWithMembershipSchema, "Joined channel"),
    [HttpStatusCodes.NOT_FOUND]: jsonContent(messageErrorSchema, "Channel not found"),
    [HttpStatusCodes.UNAUTHORIZED]: jsonContent(messageErrorSchema, "Unauthorized"),
    [HttpStatusCodes.UNPROCESSABLE_ENTITY]: jsonContent(
      createErrorSchema(channelIdParams),
      "Invalid params",
    ),
  },
});

export const listMessages = createRoute({
  path: "/channels/{id}/messages",
  method: "get",
  tags,
  summary: "List channel messages",
  description: "Returns messages in chronological (oldest-first) order. Supports ?after=<id> for incremental polling and ?beforeId=<id> for loading older history.",
  security: [{ Bearer: [] }],
  request: {
    params: channelIdParams,
    query: messageListQuery,
  },
  responses: {
    [HttpStatusCodes.OK]: jsonContent(z.array(messageWithAuthorSchema), "Channel messages"),
    [HttpStatusCodes.FORBIDDEN]: jsonContent(messageErrorSchema, "Must join channel first"),
    [HttpStatusCodes.NOT_FOUND]: jsonContent(messageErrorSchema, "Channel not found"),
    [HttpStatusCodes.UNAUTHORIZED]: jsonContent(messageErrorSchema, "Unauthorized"),
    [HttpStatusCodes.UNPROCESSABLE_ENTITY]: jsonContent(
      createErrorSchema(channelIdParams),
      "Invalid params",
    ),
  },
});

export const postMessage = createRoute({
  path: "/channels/{id}/messages",
  method: "post",
  tags,
  summary: "Send a message to a channel",
  description: "Persists a new message in the channel (user must be a member) and returns the created message with author details.",
  security: [{ Bearer: [] }],
  request: {
    params: channelIdParams,
    body: jsonContentRequired(insertMessageInputSchema, "Message to send"),
  },
  responses: {
    [HttpStatusCodes.OK]: jsonContent(messageWithAuthorSchema, "Created message"),
    [HttpStatusCodes.FORBIDDEN]: jsonContent(messageErrorSchema, "Must join channel first"),
    [HttpStatusCodes.NOT_FOUND]: jsonContent(messageErrorSchema, "Channel not found"),
    [HttpStatusCodes.UNAUTHORIZED]: jsonContent(messageErrorSchema, "Unauthorized"),
    [HttpStatusCodes.UNPROCESSABLE_ENTITY]: jsonContent(
      createErrorSchema(insertMessageInputSchema),
      "Validation error",
    ),
  },
});

export type ListChannelsRoute = typeof listChannels;
export type GetChannelRoute = typeof getChannel;
export type JoinChannelRoute = typeof joinChannel;
export type ListMessagesRoute = typeof listMessages;
export type PostMessageRoute = typeof postMessage;
