# Contributing to CRSIE AutoDM

Thank you for contributing to **CRSIE AutoDM** (developed by **Ramesh** — [CRSIE Tech](https://crsie.com/), derived from [im-anishraj/instagram-comment-to-dm](https://github.com/im-anishraj/instagram-comment-to-dm)).

## Fork & Pull Request Workflow

1. Fork `https://github.com/crsietech/crsie-autodm` and create a feature branch from `main`.
2. Install dependencies (`npm install`) and copy `.dev.vars.example` to `.dev.vars` for local testing.
3. Run all verification checks locally before opening a PR:
   ```bash
   npm run lint
   npm run typecheck
   npm test
   npm run build
   npm audit --omit=dev --audit-level=high
   ```
4. Submit a pull request targeting `main` and fill out the PR checklist.

## Mandatory Guidelines

1. **Never commit secrets or private infrastructure files** (`.dev.vars`, `.env`, `wrangler.production.toml`, private `database_id`/KV IDs, Meta tokens, or D1 exports).
2. **Preserve MIT License & Copyright Notices** (`Anish Raj` and `CRSIE Tech — Ramesh`).
3. **Security Standards:**
   - Validate all new API inputs with Zod schemas (use `safeHttpUrlSchema` for external URLs).
   - Scope every workspace database query using server-resolved `workspaceId` from `requireWorkspace`.
   - Never log tokens, passwords, or secrets; redact error strings via `redactSecrets`.
   - Never bypass Meta's 7-day Private Reply, 24-hour DM window, or official Graph API rules.
