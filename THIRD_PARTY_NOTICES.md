# Third-Party & Upstream Notices — CRSIE AutoDM

**CRSIE AutoDM** is developed by **Ramesh** ([CRSIE Tech](https://crsie.com/)) and distributed under the **MIT License** ([LICENSE](./LICENSE)).

---

## 1. Original Upstream Project Attribution

CRSIE AutoDM was migrated and extended from the open-source **CampaignCue** project:

- **Repository:** https://github.com/im-anishraj/instagram-comment-to-dm
- **Original Author:** Anish Raj
- **Original Copyright Notice:** `Copyright (c) 2026 Anish Raj`
- **License:** MIT License

All original MIT license obligations and copyright notices are preserved in [LICENSE](./LICENSE), `README.md`, and the application's `/about` page.

---

## 2. Open-Source Runtime Dependencies

| Package | License | Role |
| :--- | :--- | :--- |
| `react`, `react-dom` | MIT | Frontend UI library |
| `hono` | MIT | Lightweight edge HTTP router for Cloudflare Workers |
| `drizzle-orm` | Apache-2.0 | Type-safe SQL query builder for Cloudflare D1 |
| `zod` | MIT | Request & webhook runtime schema validation |
| `lucide-react` | ISC | Dashboard UI icon library |

## 3. Open-Source Development & Build Tooling

| Package | License | Role |
| :--- | :--- | :--- |
| `vite`, `@vitejs/plugin-react` | MIT | Frontend build bundler and dev server |
| `tailwindcss`, `@tailwindcss/vite` | MIT | Utility-first CSS framework |
| `typescript` | Apache-2.0 | Static type checking |
| `wrangler`, `@cloudflare/workers-types` | MIT / Apache-2.0 | Cloudflare Workers CLI & type definitions |
| `drizzle-kit` | MIT | SQL migration tooling |
| `vitest` | MIT | Unit, integration, and security regression testing |
| `eslint`, `@eslint/js`, `typescript-eslint`, `eslint-plugin-react-hooks` | MIT | Static linting and React hooks checks |
