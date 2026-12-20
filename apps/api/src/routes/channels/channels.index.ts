import { requireAuth } from "@/lib/auth";
import { createRateLimiter, createRouter, getClientIp } from "@/lib/create-app";

import * as handlers from "./channels.handlers";
import * as routes from "./channels.routes";

const router = createRouter();

const messagePostLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 60,
  keyFn: c => `msg:${c.get("userId") ?? getClientIp(c)}`,
  message: "You are sending messages too quickly, please slow down",
});

router.use("/channels", requireAuth);
router.use("/channels/*", requireAuth);

router.use(
  "/channels/:id/messages",
  async (c, next) => {
    if (c.req.method !== "POST") {
      await next();
      return;
    }
    return messagePostLimiter(c, next);
  },
);

router.openapi(routes.listChannels, handlers.listChannels);
router.openapi(routes.getChannel, handlers.getChannel);
router.openapi(routes.joinChannel, handlers.joinChannel);
router.openapi(routes.listMessages, handlers.listMessages);
router.openapi(routes.postMessage, handlers.postMessage);

export default router;
