# Security Policy — CRSIE AutoDM

## Supported Versions

| Version | Supported |
| :--- | :--- |
| `v1.0.x` | Yes |
| `< 1.0.0` | No |

## Reporting a Vulnerability

If you discover a security vulnerability in **CRSIE AutoDM**, please do **not** open a public GitHub issue with exploit details or sensitive tokens.

- **Private Advisory:** Open a GitHub Security Advisory at `https://github.com/crsietech/crsie-autodm/security/advisories/new`
- **Email Contact:** `privacy@crsie.com` (Ramesh — CRSIE Tech, https://crsie.com/)
- **Response Target:** Acknowledgement within 48 hours and remediation assessment within 7 days.

## Security Architecture Summary

- **Token Encryption:** Instagram & Meta access tokens are encrypted at rest in Cloudflare D1 using **AES-256-GCM** (Web Crypto API) with a 32-byte `ENCRYPTION_KEY` stored exclusively in Cloudflare Workers Secrets.
- **Passwords & Sessions:** Passwords use **PBKDF2-SHA256** (100,000 iterations, 16-byte random salt, constant-time comparison). Sessions use `HttpOnly`, `SameSite=Lax`, `Secure` (on HTTPS) cookies storing only SHA-256 token hashes in D1.
- **Brute-Force & CSRF Protection:** Login endpoints enforce KV-backed rate limiting (10 failures / 15 min per IP & email). State-changing API routes enforce same-origin CSRF checks and payload size limits.
- **Webhook Integrity:** All `POST /api/webhook` payloads are verified using HMAC-SHA256 (`X-Hub-Signature-256`) with constant-time comparison before JSON parsing, bounded to 256 KB, and deduplicated against replays.
- **Multi-Tenant Isolation:** Every workspace-scoped database query filters by the server-resolved `workspaceId` from `workspace_members` and enforces least-privilege RBAC (`OWNER`, `ADMIN`, `MEMBER`).
- **Safe Secret Handling:** Never commit `.dev.vars`, `.env`, `wrangler.production.toml`, or plaintext credentials. Always deploy secrets via `npx wrangler secret put`.
