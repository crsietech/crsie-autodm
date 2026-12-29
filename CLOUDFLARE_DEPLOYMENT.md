# Cloudflare Deployment Guide — CRSIE AutoDM

CRSIE AutoDM is engineered specifically to stay within **Cloudflare's Free Tier** across Workers, Workers Static Assets, D1, KV, Queues, and Cron Triggers.

> **Important Security Notice:** The public repository intentionally omits private `database_id` and KV `id` values from `wrangler.toml` so every contributor deploys to their own isolated Cloudflare account rather than shared infrastructure. Keep private production configs out of Git (e.g., `wrangler.production.toml` is listed in `.gitignore`).

---

## Option 1: One-Click "Deploy to Cloudflare" Button

Click the button below to clone this repository into your own GitHub/GitLab account, automatically provision D1 (`DB`), KV (`CACHE_KV`), and Queue (`DM_QUEUE`) resources on your Cloudflare account, configure required secrets, run D1 migrations, and deploy:

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/crsietech/crsie-autodm)

When prompted during setup, supply values based on [`.dev.vars.example`](./.dev.vars.example):
- `ENCRYPTION_KEY`: 64-character hex key (`node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`)
- `SESSION_SECRET`: 32+ character random string
- `WEBHOOK_VERIFY_TOKEN`: random token matching your Meta Webhooks configuration
- `APP_URL`: your deployed `https://<worker>.<subdomain>.workers.dev` URL (no trailing slash)
- Meta credentials (`INSTAGRAM_APP_ID` + `INSTAGRAM_APP_SECRET`, or `FACEBOOK_APP_ID` + `FACEBOOK_CONFIG_ID` + `FACEBOOK_APP_SECRET`)

---

## Option 2: Manual Wrangler CLI Deployment (Recommended for Full Control)

### 1. Authenticate Wrangler
```bash
npx wrangler login
npx wrangler whoami
```

### 2. Provision Free-Tier Cloudflare Resources
```bash
npx wrangler d1 create crsie-autodm-db
npx wrangler kv namespace create CACHE_KV
npx wrangler queues create crsie-autodm-jobs
```

Copy `wrangler.example.toml` (or edit `wrangler.toml` locally without committing personal resource IDs) and fill in the printed `database_id` for `[[d1_databases]]` and `id` for `[[kv_namespaces]]`.

Regenerate binding types:
```bash
npx wrangler types
```

### 3. Apply D1 Migrations & Build
```bash
npm run build
npm run db:migrate:remote
```

### 4. Deploy Worker
```bash
npx wrangler deploy
```

Note the printed URL (e.g. `https://<worker>.<your-subdomain>.workers.dev`) and confirm `https://<your-domain>/api/health` returns `{"success":true,"status":"ok"}`.

### 5. Upload Worker Secrets Securely
Never store secrets as `plain_text` variables in the Cloudflare Dashboard or inside `wrangler.toml`. Always use `npx wrangler secret put`:

**Windows PowerShell** (copy to clipboard first so `Ctrl+V` doesn't inject `\x16`):
```powershell
node -e "process.stdout.write(require('crypto').randomBytes(32).toString('hex'))" | npx wrangler secret put ENCRYPTION_KEY
node -e "process.stdout.write(require('crypto').randomBytes(32).toString('hex'))" | npx wrangler secret put SESSION_SECRET
node -e "console.log(require('crypto').randomBytes(16).toString('hex'))"
# Copy printed token -> then:
(Get-Clipboard).Trim() | npx wrangler secret put WEBHOOK_VERIFY_TOKEN

# Copy https://<your-domain> -> then:
(Get-Clipboard).Trim() | npx wrangler secret put APP_URL

# Upload Meta App Secret & App IDs via clipboard:
(Get-Clipboard).Trim() | npx wrangler secret put FACEBOOK_APP_SECRET
(Get-Clipboard).Trim() | npx wrangler secret put FACEBOOK_APP_ID
(Get-Clipboard).Trim() | npx wrangler secret put FACEBOOK_CONFIG_ID
# Or for Instagram Login:
# (Get-Clipboard).Trim() | npx wrangler secret put INSTAGRAM_APP_ID
# (Get-Clipboard).Trim() | npx wrangler secret put INSTAGRAM_APP_SECRET
```

Verify every secret shows `"type": "secret_text"`:
```bash
npx wrangler secret list
```

---

## Separating Public Repo & Private Production Deployments

Maintainers who fork or customize this repository should keep personal D1/KV resource UUIDs in an untracked `wrangler.production.toml` (already ignored by `.gitignore`) and deploy manually with:

```bash
npm run deploy:prod
```

Never enable auto-deploy on untrusted pull requests or commit `wrangler.production.toml` to a public branch.

---

## Free-Tier Quota Guardrails

`wrangler.toml` sets safe default environment variables:
- `DEFAULT_POLL_INTERVAL_MINUTES = "30"` (polling disabled by default; Cron runs `*/15 * * * *`)
- `DAILY_DM_SAFETY_LIMIT = "500"`
- `HOURLY_DM_SAFETY_LIMIT = "150"`
- `DAILY_API_CALL_LIMIT = "2000"`

Adjust workspace limits at any time in **Dashboard → Settings**.
