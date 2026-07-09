/**
 * PM2 ecosystem config
 * Usage: pm2 start ecosystem.config.js --env production
 */
module.exports = {
  apps: [
    {
      name: 'wa-bot',
      script: 'dist/index.js',
      cwd: __dirname,
      instances: 1, // Single instance required — Baileys sockets are in-process
      exec_mode: 'fork',
      node_args: ['--max-old-space-size=700'],
      max_memory_restart: '700M',
      env: {
        NODE_ENV: 'development',
      },
      env_production: {
        NODE_ENV: 'production',
      },
      error_file: './logs/pm2-err.log',
      out_file: './logs/pm2-out.log',
      log_file: './logs/pm2-combined.log',
      time: true,
      watch: false,
      autorestart: true,
      restart_delay: 3000,
    },
  ],
};
