module.exports = {
  apps: [
    {
      name: "huddle-api",
      cwd: "/home/setemiojo/hosts/huddle-api/apps/api",
      script: "dist/src/index.js",
      interpreter: "node",
      instances: 1,
      exec_mode: "fork",
      autorestart: true,
      max_memory_restart: "512M",
      env: {
        NODE_ENV: "production",
        HOST: "127.0.0.1",
        PORT: 4455,
      },
    },
  ],
};
