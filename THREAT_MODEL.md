# Threat Model — CRSIE AutoDM

## 1. Architecture & Trust Boundaries

- **Untrusted Internet Clients:** Browser users, tracked link visitors (`/r/:slug`), and public report viewers (`/reports/:shareSlug`).
- **Untrusted External Webhooks:** Meta `POST /api/webhook` and `POST /api/meta/data-deletion` (authenticated via HMAC-SHA256 `X-Hub-Signature-256` / `signed_request`).
- **Trusted Compute Tier:** Cloudflare Worker (Hono HTTP handler, Queue consumer, Cron handler) holding Cloudflare Workers Secrets (`ENCRYPTION_KEY`, `SESSION_SECRET`, Meta App Secrets).
- **Protected Storage Tier:** Cloudflare D1 (`DB`), Cloudflare KV (`CACHE_KV`), Cloudflare Queue (`DM_QUEUE`).

## 2. STRIDE Threat Matrix & Mitigations

| Threat | Category | Mitigation |
| :--- | :--- | :--- |
| Brute-force / credential stuffing on `/api/auth/login` | Spoofing | PBKDF2-SHA256 (100k iterations), constant-time verification with dummy hash on unknown emails, KV rate limiting (10 failures / 15 min per IP & email). |
| Forged Meta webhook injection | Spoofing / Tampering | HMAC-SHA256 `X-Hub-Signature-256` constant-time verification before JSON parsing; 256 KB body limit; 24h `event_hash` replay protection. |
| Cross-tenant data access (IDOR / BOLA) | Elevation of Privilege | `requireWorkspace` resolves `workspaceId` from `workspace_members` server-side; all queries scope by `workspaceId` + RBAC (`OWNER`/`ADMIN`/`MEMBER`). |
| Encrypted token compromise in D1 | Information Disclosure | Instagram tokens encrypted with AES-256-GCM (`ENCRYPTION_KEY` in Worker Secrets only); tokens never returned in API responses and scrubbed from logs via `redactSecrets`. |
| Duplicate DM spam / queue race conditions | Tampering / DoS | Atomic D1 `UNIQUE` constraints (`comments_account_comment_unique`, `messages_campaign_comment_type_unique`, `delivery_jobs_idempotency_unique`), daily/hourly safety quotas, and ambiguous 5xx halt (`ambiguousResponse`). |
| Open redirect / SSRF via tracked links | Tampering | `safeHttpUrlSchema` blocks non-HTTP(S) schemes (`javascript:`, `data:`) and private/local/metadata IPs on creation and redirect. |
| Infinite workflow loop | Denial of Service | `visitedNodeKeys` cycle detection + max 25 node steps + max 30 nodes / 50 edges schema caps. |
| XSS from untrusted Instagram comments/DMs | Tampering / Spoofing | React JSX auto-escaping, zero `dangerouslySetInnerHTML`, and strict `Content-Security-Policy` (`script-src 'self'`, `object-src 'none'`). |
