# CRSIE AutoDM — Complete Step-by-Step Installation & Deployment Guide

This guide covers every step from a clean machine to a live, production-ready **CRSIE AutoDM** deployment running 100% on the **Cloudflare Free Tier**, connected to the official Meta / Instagram API.

> **Security Rule:** Never commit secrets to Git, never paste secret values into chat, and never store secrets as `plain_text` (Text) variables in the Cloudflare Dashboard. Always upload secrets via `npx wrangler secret put <NAME>` (encrypted at rest as `secret_text`).

---

## Table of Contents

1. [Prerequisites](#1-prerequisites)
2. [Clone & Install Dependencies](#2-clone--install-dependencies)
3. [Authenticate Wrangler with Cloudflare](#3-authenticate-wrangler-with-cloudflare)
4. [Provision Free-Tier Cloudflare Resources (D1, KV, Queue)](#4-provision-free-tier-cloudflare-resources-d1-kv-queue)
5. [Update `wrangler.toml` & Sync Types](#5-update-wranglertoml--sync-types)
6. [Apply D1 Database Migrations](#6-apply-d1-database-migrations)
7. [Deploy the Worker First (to Get Your Live HTTPS URL)](#7-deploy-the-worker-first-to-get-your-live-https-url)
8. [Create & Configure Your Meta / Instagram Developer App](#8-create--configure-your-meta--instagram-developer-app)
9. [Generate & Upload Cloudflare Worker Secrets (Windows & macOS/Linux)](#9-generate--upload-cloudflare-worker-secrets)
10. [First-Run Admin Setup & Verification](#10-first-run-admin-setup--verification)
11. [Connect Your Instagram Professional Account](#11-connect-your-instagram-professional-account)
12. [Configure Meta Webhooks](#12-configure-meta-webhooks)
13. [Create & Test Your First Comment-to-DM Campaign](#13-create--test-your-first-comment-to-dm-campaign)
14. [Local Development (`wrangler dev`)](#14-local-development-wrangler-dev)
15. [Cloudflare Free-Tier Quotas & Safety Limits](#15-cloudflare-free-tier-quotas--safety-limits)
16. [Troubleshooting Common Issues](#16-troubleshooting-common-issues)

---

## 1. Prerequisites

- **Node.js 22+** (includes built-in `node:sqlite` for integration tests) and **npm 10+**
- **Git**
- A free **Cloudflare** account (`https://dash.cloudflare.com`)
- A **Meta Developer** account (`https://developers.facebook.com`)
- At least one **Instagram Professional account** (**Business** or **Creator** — Personal accounts are not supported by Meta APIs)

---

## 2. Clone & Install Dependencies

```powershell
git clone <your-repo-url> crsie-autodm
cd crsie-autodm
npm install
```

Verify the project compiles and passes all tests locally:

```powershell
npm run typecheck
npm test
npm run build
```

---

## 3. Authenticate Wrangler with Cloudflare

```powershell
npx wrangler login
```

A browser window opens to authorize Wrangler with your Cloudflare account. Confirm authentication succeeded:

```powershell
npx wrangler whoami
```

---

## 4. Provision Free-Tier Cloudflare Resources (D1, KV, Queue)

All three resources fit inside the **Cloudflare Free Plan**:

1. **Create D1 Database:**
   ```powershell
   npx wrangler d1 create crsie-autodm-db
   ```
   Copy the printed `database_id` (UUID).

2. **Create KV Namespace:**
   ```powershell
   npx wrangler kv namespace create CACHE_KV
   ```
   Copy the printed `id` (32-char hex).

3. **Create Cloudflare Queue:**
   ```powershell
   npx wrangler queues create crsie-autodm-jobs
   ```

---

## 5. Update `wrangler.toml` & Sync Types

Open `wrangler.toml` and replace the placeholder IDs with the IDs from Step 4:

```toml
[[d1_databases]]
binding = "DB"
database_name = "crsie-autodm-db"
database_id = "<YOUR_D1_DATABASE_ID>"
migrations_dir = "drizzle/migrations"

[[kv_namespaces]]
binding = "CACHE_KV"
id = "<YOUR_KV_NAMESPACE_ID>"
```

Regenerate Cloudflare binding types:

```powershell
npx wrangler types
```

---

## 6. Apply D1 Database Migrations

Apply the schema (`drizzle/migrations/0001_initial.sql`) to both local Miniflare D1 and your remote production D1 database:

```powershell
npm run db:migrate:local
npm run db:migrate:remote
```

*(Confirm `66 commands executed successfully` with status `✅`.)*

---

## 7. Deploy the Worker First (to Get Your Live HTTPS URL)

Deploy once so Cloudflare assigns your live `workers.dev` URL (or bind a Custom Domain):

```powershell
npm run deploy
```

Note the deployed URL printed by Wrangler, for example:
```text
https://<worker-name>.<your-subdomain>.workers.dev
```

*(If this is your account's first Worker, wait 1–2 minutes for DNS/TLS edge propagation, then verify `https://<your-domain>/api/health` returns `{"success": true, "status": "ok"}`.)*

---

## 8. Create & Configure Your Meta / Instagram Developer App

1. Go to **Meta for Developers** (`https://developers.facebook.com/apps/`) → **Create App**.
2. Choose **Business** / **Manage messaging and content on Instagram**.
3. Open **App settings → Basic**:
   - Copy **App ID** (this is your `FACEBOOK_APP_ID`).
   - Click **Show** on **App secret** (this is your `FACEBOOK_APP_SECRET`).
   - Fill in the compliance URLs required for Live Mode / App Review:
     - **Privacy Policy URL:** `https://<your-domain>/privacy`
     - **Terms of Service URL:** `https://<your-domain>/terms`
     - **User Data Deletion:**
       - Instructions URL: `https://<your-domain>/data-deletion`
       - *(Optional automated callback)*: `https://<your-domain>/api/meta/data-deletion`

4. Choose **ONE** of Meta's two Instagram OAuth setups under **Use cases → Instagram → Customize**:

### Option A: Instagram API (Unified Login) *(Recommended if your Meta App shows a Configuration ID)*
- Under **Instagram API (unified login) / Facebook Login for Business**:
  - Copy your **Configuration ID** (this is `FACEBOOK_CONFIG_ID`).
  - Under **Valid OAuth Redirect URIs**, add and save:
    ```text
    https://<your-domain>/api/instagram/callback
    ```
  - Make sure your Business Portfolio owns/links your Instagram Professional account and grants permissions:
    - `instagram_basic`
    - `instagram_manage_comments`
    - `instagram_manage_messages`
    - `pages_show_list` (if Page-linked)

### Option B: Instagram API with Instagram Login (`graph.instagram.com`)
- Under **Instagram → API setup with Instagram login → 3. Set up Instagram business login**:
  - Copy the **Instagram App ID** shown inside *Business login settings* (this is `INSTAGRAM_APP_ID` — **not** the main Meta App ID on Basic Settings).
  - Click **Show** on **Instagram App Secret** (this is `INSTAGRAM_APP_SECRET`).
  - Under **OAuth redirect URLs**, add and save:
    ```text
    https://<your-domain>/api/instagram/callback
    ```
  - Add required permissions: `instagram_business_basic`, `instagram_business_manage_comments`, `instagram_business_manage_messages`.

5. **Development Mode Tester Setup (Required before Meta App Review):**
   - Go to **App Roles → Roles → Instagram Testers** (and **Testers** for Unified Login) and add your Instagram username / Facebook account.
   - On Instagram (mobile app or web), go to **Settings → Apps and Websites → Tester Invites** and click **Accept**.

---

## 9. Generate & Upload Cloudflare Worker Secrets

> **Windows PowerShell Warning:** Do **not** press `Ctrl+V` inside `npx wrangler secret put`'s masked prompt—Windows PowerShell can insert a literal `\x16` (`%16`) control character! Instead, either pipe from `Get-Clipboard` as shown below, or **Right-Click** to paste. Also never pass the secret value as a CLI argument on the same line.

### Step 9.1 — Generate `ENCRYPTION_KEY`, `SESSION_SECRET`, and `WEBHOOK_VERIFY_TOKEN`

**Windows PowerShell:**
```powershell
# Generate & upload 32-byte (64-hex) AES-256-GCM encryption key
node -e "process.stdout.write(require('crypto').randomBytes(32).toString('hex'))" | npx wrangler secret put ENCRYPTION_KEY

# Generate & upload session/OAuth HMAC signing secret
node -e "process.stdout.write(require('crypto').randomBytes(32).toString('hex'))" | npx wrangler secret put SESSION_SECRET

# Generate a Webhook Verify Token, print it so you can copy it to Meta Webhooks, then upload it
node -e "console.log(require('crypto').randomBytes(16).toString('hex'))"
# Copy the printed token (Ctrl+C), then run:
(Get-Clipboard).Trim() | npx wrangler secret put WEBHOOK_VERIFY_TOKEN
```

**macOS / Linux (bash/zsh):**
```bash
node -e "process.stdout.write(require('crypto').randomBytes(32).toString('hex'))" | npx wrangler secret put ENCRYPTION_KEY
node -e "process.stdout.write(require('crypto').randomBytes(32).toString('hex'))" | npx wrangler secret put SESSION_SECRET
node -e "console.log(require('crypto').randomBytes(16).toString('hex'))"
npx wrangler secret put WEBHOOK_VERIFY_TOKEN
```

### Step 9.2 — Upload `APP_URL` and Meta App Secrets

For each variable below in **Windows PowerShell**, copy the exact value with `Ctrl+C` first, then run **only** the command (do not append the value to the command):

```powershell
# 1. Copy your Worker URL (e.g. https://crsie-autodm.crsie-autodm.workers.dev, no trailing slash) -> then run:
(Get-Clipboard).Trim() | npx wrangler secret put APP_URL

# 2. Copy App Secret from Meta -> App settings -> Basic -> then run:
(Get-Clipboard).Trim() | npx wrangler secret put FACEBOOK_APP_SECRET
```

**If using Option A (Unified Login — `FACEBOOK_CONFIG_ID`):**
```powershell
# Copy Meta App ID from App settings -> Basic -> then run:
(Get-Clipboard).Trim() | npx wrangler secret put FACEBOOK_APP_ID

# Copy Configuration ID from Instagram API (unified login) -> then run:
(Get-Clipboard).Trim() | npx wrangler secret put FACEBOOK_CONFIG_ID
```

**If using Option B (Instagram Login — `graph.instagram.com`):**
```powershell
# Copy Instagram App ID from API setup with Instagram login -> then run:
(Get-Clipboard).Trim() | npx wrangler secret put INSTAGRAM_APP_ID

# Copy Instagram App Secret from API setup with Instagram login -> then run:
(Get-Clipboard).Trim() | npx wrangler secret put INSTAGRAM_APP_SECRET
```

### Step 9.3 — Verify Secrets Are Stored as `secret_text`

```powershell
npx wrangler secret list
```

Every item must show `"type": "secret_text"`. If you ever previously added secrets as `plain_text` in the Cloudflare Dashboard, delete them in the Dashboard or run `npm run deploy` once (which clears non-`wrangler.toml` `plain_text` variables while keeping all `secret_text` secrets intact).

---

## 10. First-Run Admin Setup & Verification

1. Open `https://<your-domain>` in your browser.
2. On the **Initialize CRSIE AutoDM** bootstrap screen, enter your **Name**, **Workspace Name**, **Email**, and **Password** (minimum 8 characters). This creates the `OWNER` account in Cloudflare D1 (locked after the first user is created).
3. In the left sidebar, open **Admin Panel**:
   - Confirm **Cloudflare D1 Database**, **Cloudflare KV Cache**, and **Cloudflare Queues Producer** are **Healthy / Bound**.
4. Open **Setup Wizard** and confirm your required secrets show green checkmarks (`✓`), and copy the **Webhook Callback URL** (`https://<your-domain>/api/webhook`).

---

## 11. Connect Your Instagram Professional Account

1. Go to **Instagram Accounts** in the sidebar.
2. Click **Connect Instagram Account**.
3. Sign in with your Instagram / Meta Business account, select the Instagram Professional account(s) and Page/Portfolio permissions, and approve.
4. You will return to `/accounts?instagram=connected` showing your `@username`, `VALID` token status, and `Subscribed` webhook status.
5. Open **Posts & Reels** to verify live media discovery from Meta Graph API.

---

## 12. Configure Meta Webhooks

1. In **Meta for Developers → Your App → Webhooks** (or **Instagram → API setup → Webhooks**):
   - Select **Instagram** object.
   - **Callback URL:** `https://<your-domain>/api/webhook`
   - **Verify Token:** the exact `WEBHOOK_VERIFY_TOKEN` you generated in Step 9.1.
   - Click **Verify and Save**.
2. Subscribe to these fields:
   - **`comments`** *(required for Comment-to-DM triggers)*
   - **`messages`** *(required for Inbox DMs, quick-reply taps, and opening the 24-hour messaging window)*

---

## 13. Create & Test Your First Comment-to-DM Campaign

1. Go to **Campaign Builder** (or choose a template in **Message Templates**).
2. Select your connected Instagram account and pick a Post/Reel ID (or choose **All Posts & Reels**).
3. Configure:
   - **Match Mode:** `EXACT` (whole word), `CONTAINS`, or `ANY`
   - **Keywords:** e.g. `LINK, GUIDE` (case-insensitive by default)
   - **Public Reply (optional):** e.g. `Sent you the link in your DMs, @{username}!`
   - **DM Message:** Keep **1 `MESSAGE` / `LINK_DELIVERY` node** for the Private Reply (supports `{username}` and `{link}` for tracked Website/PDF links)
4. Set status to **ACTIVE** and click **Save Flow**.
5. **Test safely:** From a **different** Instagram account (or an accepted tester account that does not have an unanswered DM request), leave a **new top-level comment** matching your keyword on that post.
6. Check **Activity Logs** and **Inbox** to see the webhook processed and `PRIVATE_REPLY` marked `SENT`.

---

## 14. Local Development (`wrangler dev`)

1. Copy `.dev.vars.example` to `.dev.vars` (never commit `.dev.vars`) and fill in local test values:
   ```powershell
   Copy-Item .dev.vars.example .dev.vars
   ```
2. Build assets and run the local Worker + D1 + KV + Queue simulator:
   ```powershell
   npm run preview
   ```
   Or run Vite HMR (`http://localhost:5173`, proxying `/api` and `/r` to `127.0.0.1:8787`) alongside Wrangler:
   ```powershell
   # Terminal 1
   npm run dev:worker
   # Terminal 2
   npm run dev
   ```

---

## 15. Cloudflare Free-Tier Quotas & Safety Limits

Configure workspace limits under **Settings**:
- **Daily DM Safety Limit** (`500` default) & **Hourly DM Safety Limit** (`150` default) — stops deliveries before hitting Meta spam thresholds or Cloudflare Queue/D1 free limits.
- **Daily Meta API Call Limit** (`2000` default).
- **Polling Fallback:** Disabled by default (`Webhooks Only`). Enable only if needed; minimum interval is `15` minutes (matching the single `*/15 * * * *` Cron trigger).

---

## 16. Troubleshooting Common Issues

| Symptom | Cause | Fix |
| :--- | :--- | :--- |
| `Invalid request: Request parameters are invalid: Invalid platform app` | `INSTAGRAM_APP_ID` holds a Facebook App ID or `config_id`, or app uses Unified Login instead of Instagram Login | For Unified Login, set `FACEBOOK_APP_ID` + `FACEBOOK_CONFIG_ID` + `FACEBOOK_APP_SECRET`. For Instagram Login, use the Instagram App ID from *API setup with Instagram login*. Also accept the **Instagram Tester** invite on a **Professional** IG account. |
| URL shows `client_id=%16` & *"Sorry, this page isn't available"* | Pressing `Ctrl+V` in PowerShell's masked `wrangler secret put` prompt inserted `\x16` | Re-upload secrets using `(Get-Clipboard).Trim() \| npx wrangler secret put <NAME>` or Right-Click paste. |
| `(#100) The comment is invalid for a private reply` | Commenter already has an unanswered DM request, comment is a nested reply/deleted, comment > 7 days old, or a Private Reply was already sent to that `comment_id` | Test with a fresh **top-level** comment from an account without a pending unanswered DM request; keep only **1** Private Reply `MESSAGE` node per comment flow. |
| `FOLLOW_VERIFICATION_AUTO_DISABLED` (`#230`) | Meta requires user consent / special permissions for `is_user_follow_business` | Handled automatically: CRSIE AutoDM disables follow gating for that account and continues delivering DMs. |
| Job marked `FAILED` with **Ambiguous Response** badge | Network timeout or opaque HTTP 5xx from Meta during send | Auto-retry is intentionally halted to prevent duplicate DMs. Verify in Instagram Inbox whether the message arrived before clicking **Retry** in **Failed Messages**. |
| Dashboard variables wiped on `npm run deploy` | Secrets were entered as `plain_text` in Cloudflare Dashboard instead of `Secret` | Always store sensitive values as `secret_text` (`npx wrangler secret put`), never `plain_text`. |

---

## Extending CRSIE AutoDM

- **Workflow Nodes:** Add new node types in `src/shared/types.ts`, execution logic in `src/worker/services/workflow-engine.ts`, and node palette/inspector UI in `src/client/pages/CampaignBuilderPage.tsx`.
- **API Endpoints:** Add Hono routes under `src/worker/routes/` and mount them in `src/worker/index.ts`.
- **Database Schema:** Edit `src/db/schema.ts`, add sequential SQL migrations under `drizzle/migrations/`, and apply with `npm run db:migrate:local` and `npm run db:migrate:remote`.
