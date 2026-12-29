<div align="center">
  <img src="./docs/assets/logo.svg" alt="CRSIE AutoDM Logo" width="84" height="84" />
  <h1>CRSIE AutoDM</h1>
  <p><strong>Free, Open-Source, Self-Hosted Instagram Comment-to-DM Automation Platform</strong></p>
  <p>Built by <strong>Ramesh</strong> • Powered by <a href="https://crsie.com/"><strong>CRSIE Tech</strong></a> • Runs 100% on the <strong>Cloudflare Free Tier</strong></p>

  <p>
    <a href="https://deploy.workers.cloudflare.com/?url=https://github.com/crsietech/crsie-autodm">
      <img src="https://deploy.workers.cloudflare.com/button" alt="Deploy to Cloudflare" />
    </a>
  </p>

  <p>
    <a href="./LICENSE"><img src="https://img.shields.io/badge/License-MIT-4f46e5.svg" alt="MIT License" /></a>
    <img src="https://img.shields.io/badge/Version-v1.0.0-0ea5e9.svg" alt="Version v1.0.0" />
    <img src="https://img.shields.io/badge/Cloudflare-Workers%20%7C%20D1%20%7C%20KV%20%7C%20Queues-f38020.svg" alt="Cloudflare Free Tier" />
    <img src="https://img.shields.io/badge/Meta%20Graph%20API-v25.0-e1306c.svg" alt="Meta Graph API v25.0" />
  </p>
</div>

---

## Overview

**CRSIE AutoDM** is a production-hardened, self-hosted ManyChat alternative for **Instagram Comment-to-DM automation**, link tracking, and inbox management. Migrated cleanly from [CampaignCue (`im-anishraj/instagram-comment-to-dm`)](https://github.com/im-anishraj/instagram-comment-to-dm), all legacy dependencies on PostgreSQL, Redis, BullMQ, Docker, persistent Node.js servers, and Vercel have been replaced with **Cloudflare Workers, D1, KV, Queues, Cron Triggers, and Workers Static Assets**.

- **Developer:** Ramesh
- **Organization:** [CRSIE Tech](https://crsie.com/)
- **Repository:** https://github.com/crsietech/crsie-autodm
- **License:** MIT ([LICENSE](./LICENSE))
- **Upstream Credit:** [im-anishraj/instagram-comment-to-dm](https://github.com/im-anishraj/instagram-comment-to-dm) (CampaignCue by Anish Raj)

---

## Dashboard Screenshots

> *Captured locally against an isolated Miniflare D1 instance using synthetic demo data (`@crsie.demo`, `demo@crsie.com`).*

### Overview & Free-Tier Quotas
![CRSIE AutoDM Overview Dashboard](./docs/screenshots/overview.png)

### Visual Drag-and-Drop Campaign Builder
![CRSIE AutoDM Visual Campaign Builder](./docs/screenshots/campaign-builder.png)

### Instagram Inbox (24h Window Guard)
![CRSIE AutoDM Instagram Inbox](./docs/screenshots/inbox.png)

### Analytics & Link Performance
![CRSIE AutoDM Analytics Dashboard](./docs/screenshots/analytics.png)

<details>
<summary>View Sign-In Screen</summary>

![CRSIE AutoDM Login Page](./docs/screenshots/login.png)

</details>

---

## Verified Features

### Instagram & Meta Integration (Official APIs Only)
- Official **Instagram API with Instagram Login** (`graph.instagram.com`) and **Instagram API Unified Login** (`graph.facebook.com`, Graph API `v25.0`)
- Multi-account Professional (Business/Creator) connections per workspace
- Live **Posts & Reels** discovery (KV cached) and one-click campaign binding
- Case-insensitive or case-sensitive **keyword matching**: `EXACT` whole-word, `CONTAINS`, `ANY`, multiple keywords, and `excludeKeywords`
- Automated **Private Reply DM** + optional **Public Comment Reply**
- Supported buttons, quick replies, tracked Website & PDF redirect links (`/r/:slug`)
- **24-hour DM window** conversation Inbox with reply composition
- **7-day Private Reply** window guard and automatic capability-based disablement of unsupported follow verification (`is_user_follow_business`)
- HMAC-SHA256 webhook signature verification (`X-Hub-Signature-256`) + optional Cron polling fallback + automated long-lived token refresh + `/api/meta/data-deletion` callback

### Visual Automation Builder & Dashboard
- Drag-and-drop canvas supporting `TRIGGER`, `PUBLIC_REPLY`, `CONDITION`, `FOLLOW_CHECK`, `DELAY`, `MESSAGE`, `BUTTONS`, `LINK_DELIVERY`, and `END` nodes
- Campaign enable, pause, duplicate, edit, and delete controls
- Complete SaaS dashboard in light & dark mode: Overview, Instagram Accounts, Automations, Campaign Builder, Posts & Reels, Inbox, Contacts, Message Templates, Link Tracking, Analytics, Activity Logs, Failed Messages, Settings, Admin Panel, Setup Wizard, and About
- Ambiguous `5xx`/timeout detection halts blind retries and surfaces affected jobs in **Failed Messages**

---

## Technology Stack

| Layer | Technology |
| :--- | :--- |
| **Frontend** | React 19, Vite 6, TypeScript 5.8, Tailwind CSS v4, Lucide Icons |
| **Edge Runtime & API** | Cloudflare Workers, Hono, Workers Static Assets |
| **Database & ORM** | Cloudflare D1 (SQLite), Drizzle ORM + Drizzle Kit |
| **Caching & Rate Limits** | Cloudflare KV (`CACHE_KV`) |
| **Async Execution & Cron** | Cloudflare Queues (`DM_QUEUE`), Cloudflare Cron Triggers (`*/15 * * * *`) |
| **Security & Validation** | Web Crypto AES-256-GCM, PBKDF2-SHA256, HMAC-SHA256, Zod v4 |
| **Testing & QA** | Vitest 5 (`node:sqlite` + local mocks), ESLint, TypeScript, CodeQL, Gitleaks |

For component details, schema tables, and trust boundaries, read [ARCHITECTURE.md](./ARCHITECTURE.md).

---

## Quick Start & Documentation

| Guide | Purpose |
| :--- | :--- |
| [INSTALLATION.md](./INSTALLATION.md) | Local installation, `.dev.vars`, local D1 migrations, tests, and dev server |
| [CLOUDFLARE_DEPLOYMENT.md](./CLOUDFLARE_DEPLOYMENT.md) | Deploy to Cloudflare button, Wrangler CLI provisioning, Worker Secrets, and production separation |
| [META_SETUP.md](./META_SETUP.md) | Meta Developer App setup, Unified Login vs Instagram Login, Webhooks, and Testers |
| [ARCHITECTURE.md](./ARCHITECTURE.md) | System diagram, D1 unique constraints, queue execution, and Cron tasks |
| [SECURITY.md](./SECURITY.md) & [THREAT_MODEL.md](./THREAT_MODEL.md) | Cryptographic controls, vulnerability reporting, and STRIDE threat matrix |
| [SECURITY_AUDIT_REPORT.md](./SECURITY_AUDIT_REPORT.md) | Pre-release source, dependency, secret, and regression audit results |
| [PRIVACY.md](./PRIVACY.md), [TERMS.md](./TERMS.md), [DATA_DELETION.md](./DATA_DELETION.md) | Built-in legal & Meta App Review compliance documentation |
| [CHANGELOG.md](./CHANGELOG.md) & [CONTRIBUTING.md](./CONTRIBUTING.md) | Release history and contributor guidelines |

### Local Installation Preview
```bash
git clone https://github.com/crsietech/crsie-autodm.git
cd crsie-autodm
npm install
cp .dev.vars.example .dev.vars
npm run db:migrate:local
npm run lint && npm run typecheck && npm test && npm run build
npm run preview
```

---

## Security Highlights

- **Encrypted Tokens at Rest:** Instagram/Meta OAuth tokens are encrypted with **AES-256-GCM** using a Worker Secret (`ENCRYPTION_KEY`) and never exposed to client bundles or logs.
- **Auth & Tenant Isolation:** PBKDF2-SHA256 password hashing (100k iterations), KV brute-force rate limiting, HttpOnly `SameSite=Lax` cookies, password-change session invalidation, server-enforced `workspaceId` scoping, and RBAC (`OWNER`, `ADMIN`, `MEMBER`).
- **Edge & Input Defense:** Strict CSP/HSTS/X-Frame-Options headers, same-origin CSRF origin checks, Zod v4 payload validation, 256 KB webhook body cap, XSS/SSRF URL filtering (`safeHttpUrlSchema`), 24h webhook replay deduplication, and cyclic workflow loop detection.
- **Independent Instance Isolation:** The public `wrangler.toml` omits all private database/KV IDs so contributors never touch or target another operator's infrastructure.

---

## Troubleshooting & FAQ

<details>
<summary><strong>Q: Why does OAuth show "Invalid request: Invalid platform app" or `client_id=%16`?</strong></summary>

1. Match credentials to your Meta login flow: Unified Login uses `FACEBOOK_APP_ID` + `FACEBOOK_CONFIG_ID` + `FACEBOOK_APP_SECRET`, whereas Instagram Login uses the Instagram App ID shown inside *API setup with Instagram login* (`INSTAGRAM_APP_ID` + `INSTAGRAM_APP_SECRET`).
2. On Windows PowerShell, pressing `Ctrl+V` inside `npx wrangler secret put` can inject a literal `%16` byte. Pipe from clipboard instead: `(Get-Clipboard).Trim() | npx wrangler secret put SECRET_NAME`.
3. In Meta Development Mode, ensure the Instagram account is a **Professional** (Business/Creator) account and has accepted its **Instagram Tester** invite.

</details>

<details>
<summary><strong>Q: Why does Meta return `(#100) The comment is invalid for a private reply`?</strong></summary>

Meta permits one Private Reply DM per top-level comment within 7 days, and rejects replies if the commenter already has an unanswered DM request or the comment is a nested reply/deleted. Keep only one `MESSAGE` Private Reply node in comment-triggered flows.

</details>

<details>
<summary><strong>Q: Does this work on the Cloudflare Free Plan?</strong></summary>

Yes. All primitives used—Workers, Workers Static Assets, D1, KV, Queues, and a single `*/15 * * * *` Cron Trigger—are compatible with the Cloudflare Workers Free plan, guarded by configurable `DAILY_DM_SAFETY_LIMIT`, `HOURLY_DM_SAFETY_LIMIT`, and `DAILY_API_CALL_LIMIT` safety caps.

</details>

<details>
<summary><strong>Q: Why is Follow Verification auto-disabled on my account?</strong></summary>

Meta restricts `is_user_follow_business` eligibility by app permissions and account status. When Meta rejects follow-status lookup (`#230`), CRSIE AutoDM automatically disables follow-gating for that account so DM delivery continues uninterrupted.

</details>

---

## License & Credits

Distributed under the **MIT License**. See [LICENSE](./LICENSE) and [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md).

- **CRSIE AutoDM:** Copyright (c) 2026 **CRSIE Tech** — Developed by **Ramesh** ([https://crsie.com/](https://crsie.com/))
- **Original Upstream Project:** Derived from [im-anishraj/instagram-comment-to-dm](https://github.com/im-anishraj/instagram-comment-to-dm) (**CampaignCue**) — Copyright (c) 2026 **Anish Raj**
