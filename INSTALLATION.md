# Installation Guide — CRSIE AutoDM

Follow these steps to run an independent **CRSIE AutoDM** instance locally using placeholder credentials before deploying to your own Cloudflare account.

---

## 1. Prerequisites

- **Node.js 22+** (includes built-in `node:sqlite` required for unit/integration tests) and **npm 10+**
- **Git**
- **Cloudflare account** (Free Plan is sufficient — [dash.cloudflare.com](https://dash.cloudflare.com/))
- **Meta for Developers account** ([developers.facebook.com](https://developers.facebook.com/)) with an **Instagram Professional** account (Business or Creator)

---

## 2. Clone & Install

```bash
git clone https://github.com/crsietech/crsie-autodm.git
cd crsie-autodm
npm install
```

---

## 3. Configure Local Environment Variables

Copy the example files (never commit `.dev.vars` or `.env`):

```bash
cp .dev.vars.example .dev.vars
cp .env.example .env
```

Generate local cryptographic secrets:

```bash
# 32-byte (64-hex) AES-256-GCM key for encrypting OAuth tokens
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"

# 32+ character HMAC signing secret for sessions and OAuth state
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"

# Random webhook verify token
node -e "console.log(require('crypto').randomBytes(16).toString('hex'))"
```

Edit `.dev.vars` with your generated keys and your own Meta App credentials (or dummy placeholder values for offline dashboard UI exploration).

---

## 4. Initialize Local D1 Database

Apply the Drizzle SQLite migration to your local Miniflare D1 database:

```bash
npm run db:migrate:local
```

---

## 5. Run Verification Checks

```bash
npm run lint
npm run typecheck
npm test
npm run build
```

All 6 test suites (23 tests), ESLint, TypeScript (`tsc --noEmit`), and Vite production build should pass with zero errors.

---

## 6. Start Local Development Server

**Single-server local preview (Workers Static Assets + API + D1 + KV + Queues):**
```bash
npm run preview
```

**Or run Vite HMR alongside Wrangler Worker:**
```bash
# Terminal 1 (Worker API on http://127.0.0.1:8787)
npm run dev:worker

# Terminal 2 (Vite SPA on http://localhost:5173)
npm run dev
```

Open `http://127.0.0.1:8787` (or `http://localhost:5173`), create the initial `OWNER` workspace user, and explore the **Setup Wizard**.

For production setup on Cloudflare and Meta, continue with:
- [CLOUDFLARE_DEPLOYMENT.md](./CLOUDFLARE_DEPLOYMENT.md)
- [META_SETUP.md](./META_SETUP.md)
