# Deployment Guide

## Backend (VPS — Node.js + PM2)

### Prerequisites
- Node.js 18+
- PM2 (`npm install -g pm2`)
- `cloudflared` for tunneling

### First deploy

```bash
# 1. Clone and install
git clone <repo> && cd whatsapp-bot
npm install

# 2. Configure environment
cp .env.example .env
# Edit .env — fill in JWT_SECRET, JWT_REFRESH_SECRET, CLOUDINARY_*, DB_PATH

# 3. Run database migration
npx drizzle-kit migrate

# 4. Seed the first client
SEED_EMAIL=you@example.com SEED_PASSWORD=yourpassword npx tsx src/seed.ts
# Remove SEED_EMAIL and SEED_PASSWORD from .env after this step

# 5. Build TypeScript
npm run build

# 6. Start with PM2
pm2 start ecosystem.config.js --env production
pm2 save
pm2 startup  # follow the output instructions
```

### Cloudflare Tunnel (expose API)

```bash
cloudflared tunnel create wa-bot
cloudflared tunnel route dns wa-bot api.yourdomain.com
cloudflared tunnel run wa-bot
```

Set `CORS_ORIGIN=https://your-frontend.pages.dev` in `.env` and restart PM2.

### Updates (rolling restart — no downtime)

```bash
git pull
npm install
npm run build
npx drizzle-kit migrate   # safe to run even with no new migrations
pm2 reload wa-bot
```

---

## Frontend (Cloudflare Pages)

The frontend uses `@astrojs/cloudflare` adapter (output: server) so that dynamic dashboard routes
(`/dashboard/auto-reply/[id]` etc.) work via Cloudflare Workers, while all marketing and login
pages are prerendered as static HTML for CDN delivery.

```bash
cd frontend
# Set PUBLIC_API_URL in Cloudflare Pages dashboard, or:
PUBLIC_API_URL=https://api.yourdomain.com npx astro build

# Deploy (Cloudflare adapter outputs to dist/client + dist/server)
npx wrangler pages deploy dist --project-name wa-bot-frontend
```

Or connect the `frontend/` directory in Cloudflare Pages:
- Build command: `npm run build`
- Output directory: `dist`
- Enable "Cloudflare Pages Functions" in project settings

---

## Smoke test

1. Open `https://your-frontend.pages.dev` → landing page appears (WaveFollow marketing site)
2. Click "Sign In" or "Get Started" → `/login` page appears
3. Login with seeded credentials → dashboard loads
3. Add account → scan QR → status changes to Connected
4. Send a WhatsApp message to the account → check message_log in DB

```bash
sqlite3 data/bot.db "SELECT * FROM message_log ORDER BY id DESC LIMIT 5;"
```

5. Verify bulk drip sends every 2 minutes when bulk_message is enabled
6. Follow-up scheduler runs every hour — check with:
```bash
pm2 logs wa-bot | grep "Follow-up"
```
