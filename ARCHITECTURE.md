# System Architecture — CRSIE AutoDM

CRSIE AutoDM runs entirely inside **Cloudflare's Free Tier** without external databases, Redis, Docker containers, or persistent servers.

## High-Level Architecture

```mermaid
flowchart LR
    IG[Instagram Users & Comments] -->|HTTPS Webhook POST /api/webhook| CFW[Cloudflare Worker + Hono]
    CFW -->|X-Hub-Signature-256 + Zod + eventHash| D1[(Cloudflare D1 SQLite)]
    CFW -->|Async Job Dispatch| Q[Cloudflare Queues DM_QUEUE]
    Q -->|Consumer Batch| ENG[Workflow Engine]
    ENG -->|AES-256-GCM Decrypt Token| D1
    ENG -->|Official Graph API v25.0| META[graph.instagram.com / graph.facebook.com]
    CRON[Cron Trigger every 15m] -->|Reset Quotas, Refresh Tokens, Poll Fallback, Prune Logs| CFW
    ADMIN[Dashboard SPA React 19] -->|HTTPS Same-Origin + HttpOnly Cookie| CFW
    CFW -->|Cache & Rate Limits| KV[(Cloudflare KV)]
    CFW -->|Static SPA| ASSETS[Workers Static Assets]
```

## Core Components

### 1. Frontend SPA (`src/client/`)
- **Stack:** React 19, Vite, TypeScript, Tailwind CSS.
- **Serving:** Built into `dist/client/` and served from `env.ASSETS` (`not_found_handling = "single-page-application"`, `run_worker_first = ["/api/*", "/r/*"]`).
- **Pages:** Overview, Instagram Accounts, Automations, Visual Campaign Builder, Posts & Reels, Inbox, Contacts, Message Templates, Link Tracking, Analytics, Activity Logs, Failed Messages, Settings, Admin Panel, Setup Wizard, About, plus public `/privacy`, `/terms`, `/data-deletion`, and `/reports/:slug`.

### 2. Edge API & Security Layer (`src/worker/`)
- **Router:** Hono (`src/worker/index.ts`) mounts `/api/auth`, `/api/instagram`, `/api/campaigns`, `/api` (dashboard/admin/inbox/links), and public endpoints (`/api/health`, `/api/webhook`, `/api/meta/data-deletion`, `/r/:slug`, `/api/public/reports/:slug`).
- **Middleware (`src/worker/lib/security.ts`):**
  - `applySecurityHeaders`: Sets `Content-Security-Policy`, `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, and `Cache-Control: no-store` on `/api/*`.
  - `bodySizeGuard`: Rejects payloads > 256 KB on `/api/webhook` and > 512 KB on `/api/*`.
  - `csrfAndCorsGuard`: Enforces same-origin `Origin`/`Referer` validation on browser state changes (exempting HMAC-signed Meta callbacks).

### 3. Database & Atomic Idempotency (`src/db/`, `drizzle/migrations/`)
- **Cloudflare D1 (SQLite via Drizzle ORM):** Indexed workspace-scoped tables for `users`, `sessions`, `workspaces`, `workspace_members`, `instagram_accounts`, `campaigns`, `triggers`, `workflow_nodes`, `workflow_edges`, `contacts`, `comments`, `conversations`, `messages`, `delivery_jobs`, `tracked_links`, `link_clicks`, `message_templates`, `webhook_events`, and `audit_logs`.
- **Duplicate Prevention:** Atomic SQLite `UNIQUE` constraints on `(instagram_account_id, comment_id)`, `(campaign_id, comment_id, message_type)`, `(instagram_account_id, ig_message_id)`, and `delivery_jobs.idempotency_key` prevent double replies and race-condition duplicates.

### 4. Asynchronous Workflow Engine & Queue (`src/worker/services/workflow-engine.ts`)
- Processes comment-triggered flows (`TRIGGER`, `PUBLIC_REPLY`, `CONDITION`, `FOLLOW_CHECK`, `DELAY`, `MESSAGE`, `BUTTONS`, `LINK_DELIVERY`, `END`).
- Enforces workflow graph cycle detection (`visitedNodeKeys`) and max node step limits.
- Enforces Meta's 7-day Private Reply and 24-hour DM window constraints, plus workspace hourly/daily safety caps.
- Halts automatic retries if Meta returns an ambiguous timeout or opaque `5xx` error (`ambiguous_response = 1`), surfacing the item in **Failed Messages** for human review.

### 5. Scheduled Maintenance (`src/worker/cron.ts`)
- Runs once every 15 minutes (`*/15 * * * *`) to reset daily UTC counters, refresh expiring long-lived tokens, enqueue due delayed jobs, run optional polling fallback for accounts whose workspace enables it, and prune expired `sessions`, >30-day `webhook_events`, and >90-day `audit_logs`.
