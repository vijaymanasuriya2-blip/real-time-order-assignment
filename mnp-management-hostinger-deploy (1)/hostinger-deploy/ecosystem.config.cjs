// PM2 process manager config for Hostinger VPS deployments
// Usage: pm2 start ecosystem.config.cjs

module.exports = {
  apps: [
    {
      name: "mnp-management",
      script: "start.mjs",
      interpreter: "node",
      instances: 1,
      autorestart: true,
      watch: false,
      max_memory_restart: "512M",
      env: {
        NODE_ENV: "production",
        PORT: 3000,
      },
    },
  ],
};
