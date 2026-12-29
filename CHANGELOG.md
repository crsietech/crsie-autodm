# Changelog — CRSIE AutoDM

All notable changes to **CRSIE AutoDM** are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and [Semantic Versioning](https://semver.org/).

## [1.0.0] — 2026-12-29

### Added
- **Full Cloudflare Free-Tier Serverless Migration** (derived from [CampaignCue](https://github.com/im-anishraj/instagram-comment-to-dm) by Anish Raj):
  - Cloudflare Workers + Hono edge API, Queue consumer, and Cron Trigger (`*/15 * * * *`)
  - Cloudflare Workers Static Assets hosting React 19 + Vite + Tailwind CSS SPA
  - Cloudflare D1 + Drizzle ORM schema and migrations (`drizzle/migrations/0001_initial.sql`)
  - Cloudflare KV caching for media lists and login rate-limit counters
  - Cloudflare Queues for asynchronous, idempotent automation execution with exponential backoff
- **Official Meta / Instagram API Integration:**
  - Instagram API with Instagram Login (`graph.instagram.com`) and Unified Login (`graph.facebook.com`)
  - Multi-account connection, automatic Posts/Reels discovery, and long-lived token refresh
  - Comment-to-DM workflows with exact, contains, any, case-sensitive/insensitive, and exclude-keyword matching
  - 7-day Private Reply and 24-hour DM window enforcement, public comment replies, buttons, quick replies, and tracked website/PDF link delivery
  - Automatic capability detection disabling unsupported follow-verification gating safely
- **Dashboard & Visual Automation Builder:**
  - Pages for Overview, Instagram Accounts, Automations, Visual Campaign Builder, Posts & Reels, Inbox, Contacts, Message Templates, Link Tracking, Analytics, Activity Logs, Failed Messages, Settings, Admin Panel, Setup Wizard, and About
- **Security & Privacy Hardening:**
  - AES-256-GCM encryption for OAuth tokens using Worker Secrets (`ENCRYPTION_KEY`)
  - PBKDF2-SHA256 authentication, timing-normalized login, KV brute-force rate limiting, HttpOnly/SameSite/Secure cookies, and password-change session rotation
  - Strict same-origin CSRF/CORS guard, CSP/HSTS/X-Frame-Options security headers, request body size caps, and XSS/SSRF URL filtering (`safeHttpUrlSchema`)
  - HMAC-SHA256 webhook verification (`X-Hub-Signature-256`), 24-hour replay deduplication, workflow cycle detection, and ambiguous Meta 5xx auto-retry halt
  - Meta `signed_request` data deletion endpoint (`/api/meta/data-deletion`), `/privacy`, `/terms`, `/data-deletion`, and Cron-scheduled retention pruning
- **Public GitHub Release Readiness:**
  - One-click Deploy to Cloudflare configuration with auto-provisionable resource placeholders
  - GitHub Actions CI, CodeQL static analysis, Gitleaks secret scanning, Dependabot, and governance documentation (`SECURITY.md`, `THREAT_MODEL.md`, `SECURITY_AUDIT_REPORT.md`)
