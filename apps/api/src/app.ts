import env from "@/env";
import configureOpenAPI from "@/lib/configure-open-api";
import createApp from "@/lib/create-app";
import auth from "@/routes/auth/auth.index";
import channels from "@/routes/channels/channels.index";
import graphql from "@/routes/graphql/graphql.index";
import index from "@/routes/index.route";
import sse from "@/routes/sse/sse.index";
import tasks from "@/routes/tasks/tasks.index";
import websockets from "@/routes/websockets/websocket.index";

const coreRoutes = [index, auth, channels] as const;
const devRoutes = [tasks, graphql, websockets, sse] as const;

export function createFullApp(options: { isProduction?: boolean } = {}) {
  const isProduction = options.isProduction ?? env.NODE_ENV === "production";
  const app = createApp();

  configureOpenAPI(app);

  for (const route of coreRoutes) {
    app.route("/", route);
  }

  // Starter/demo routes (unauthenticated tasks, GraphQL, SSE, WebSockets) are only
  // mounted outside production so hosted Sprint 1 deployments expose only Auth + Channels + Health.
  if (!isProduction) {
    for (const route of devRoutes) {
      app.route("/", route);
    }
  }

  return app;
}

const app = createFullApp();

export type AppType = (typeof coreRoutes)[number] | (typeof devRoutes)[number];

export default app;
