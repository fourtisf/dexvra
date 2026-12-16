// pm2 start ecosystem.config.js   — ONE instance: the bot uses long polling,
// and two pollers on the same token fight over updates (409 Conflict).
module.exports = {
  apps: [
    {
      name: "dexvote",
      cwd: __dirname + "/server",
      script: "src/index.js",
      instances: 1,
      exec_mode: "fork",
      max_memory_restart: "400M",
      env: { NODE_ENV: "production" },
    },
  ],
};
