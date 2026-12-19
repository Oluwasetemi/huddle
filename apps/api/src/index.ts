import { serve } from "@hono/node-server";

import app from "@/app";
import { initializeDatabase } from "@/db/bootstrap";
import env from "@/env";
import { injectWebSocket } from "@/routes/websockets/websocket.index";

async function start() {
  await initializeDatabase();

  const server = serve(
    {
      fetch: app.fetch,
      hostname: env.HOST,
      port: env.PORT,
    },
    (info) => {
      const displayHost = info.address === "0.0.0.0" || info.address === "::" ? "localhost" : info.address;
      console.log(`Huddle API running on http://${displayHost}:${info.port} (bound to ${info.address})`);
      console.log(`Health check: http://${displayHost}:${info.port}/health`);
      console.log(`API docs:     http://${displayHost}:${info.port}/reference`);
      console.log(`WebSocket:    ws://${displayHost}:${info.port}/ws/channels/:id`);
    },
  );

  injectWebSocket(server);

  function shutdown(signal: NodeJS.Signals) {
    console.log(`Received ${signal}, shutting down Huddle API...`);
    server.close(() => {
      process.exit(0);
    });
  }

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

start().catch((err) => {
  console.error("Failed to start Huddle API:", err);
  process.exit(1);
});
