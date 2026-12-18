// pm2 start ecosystem.config.js && pm2 save   — ONE instance.
// In relay mode (the default) DexVote does not poll: the main Dexvra bot
// (bot/, same @dexvrabot token) forwards its updates. npm run deploy restarts
// this process when dexvote/ changes.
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
