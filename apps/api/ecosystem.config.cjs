/* eslint-disable node/no-process-env */
module.exports = {
  apps: [
    {
      name: "huddle-api",
      cwd: __dirname,
      script: "dist/src/index.js",
      interpreter: "node",
      instances: 1,
      exec_mode: "fork",
      autorestart: true,
      max_memory_restart: "512M",
      kill_timeout: 6000,
      env: {
        NODE_ENV: "production",
        HOST: "127.0.0.1",
        PORT: 4455,
        // PM2 drops shell variables on reload unless they are declared here.
        APP_COMMIT_SHA: process.env.APP_COMMIT_SHA,
      },
    },
  ],
};
