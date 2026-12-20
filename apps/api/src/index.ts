import { serve } from "@hono/node-server";

import app from "@/app";
import { closeDatabase } from "@/db";
import { initializeDatabase } from "@/db/bootstrap";
import env from "@/env";
import { closeAllWebSockets, injectWebSocket } from "@/routes/websockets/websocket.index";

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
      if (env.NODE_ENV !== "production") {
        console.log(`WebSocket:    ws://${displayHost}:${info.port}/ws/channels/:id (dev only)`);
      }
    },
  );

  if (env.NODE_ENV !== "production") {
    injectWebSocket(server);
  }

  let shuttingDown = false;
  function shutdown(signal: NodeJS.Signals) {
    if (shuttingDown)
      return;
    shuttingDown = true;
    console.log(`Received ${signal}, shutting down Huddle API...`);

    const forceTimer = setTimeout(() => {
      console.error("Forced shutdown after timeout");
      closeDatabase();
      process.exit(1);
    }, 5000);
    forceTimer.unref();

    closeAllWebSockets();
    if ("closeAllConnections" in server && typeof server.closeAllConnections === "function") {
      server.closeAllConnections();
    }

    server.close(() => {
      clearTimeout(forceTimer);
      closeDatabase();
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
