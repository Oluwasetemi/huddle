import { requireAuth } from "@/lib/auth";
import { createRateLimiter, createRouter, getClientIp } from "@/lib/create-app";

import * as handlers from "./auth.handlers";
import * as routes from "./auth.routes";

const router = createRouter();

router.use(
  "/auth/register",
  createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 15,
    keyFn: c => `register:${getClientIp(c)}`,
    message: "Too many registration attempts, please try again later",
  }),
);

router.use(
  "/auth/login",
  createRateLimiter({
    windowMs: 60 * 1000,
    max: 20,
    keyFn: c => `login:${getClientIp(c)}`,
    message: "Too many login attempts, please try again later",
  }),
);

router.use("/auth/me", requireAuth);

router.openapi(routes.register, handlers.register);
router.openapi(routes.login, handlers.login);
router.openapi(routes.me, handlers.me);

export default router;
