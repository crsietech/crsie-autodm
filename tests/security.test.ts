import { readFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { QueueJobPayload } from "../src/shared/types";
import worker from "../src/worker/index";
import { encryptSecret, hmacSha256Hex } from "../src/worker/lib/crypto";
import { executeDeliveryJob } from "../src/worker/services/workflow-engine";
import type { WorkerEnv } from "../src/worker/types";

function createD1FromSqlite(sqlite: DatabaseSync): D1Database {
  const wrapStmt = (sql: string, bound: unknown[] = []) => {
    const bind = (...values: unknown[]) => wrapStmt(sql, values);
    const run = async () => {
      const stmt = sqlite.prepare(sql);
      const info = stmt.run(...(bound as any[]));
      return {
        success: true,
        results: [],
        meta: {
          changes: Number(info.changes ?? 0),
          last_row_id: Number(info.lastInsertRowid ?? 0),
          duration: 0,
        },
      };
    };
    const all = async () => {
      const stmt = sqlite.prepare(sql);
      const rows = stmt.all(...(bound as any[]));
      return { success: true, results: rows, meta: { duration: 0 } };
    };
    const raw = async () => {
      const stmt = sqlite.prepare(sql);
      const rows = stmt.all(...(bound as any[]));
      return rows.map((r: any) => Object.values(r));
    };
    const first = async (colName?: string) => {
      const stmt = sqlite.prepare(sql);
      const row = stmt.get(...(bound as any[])) as Record<string, unknown> | undefined;
      if (!row) return null;
      return colName ? row[colName] : row;
    };
    return { bind, run, all, raw, first };
  };

  return {
    prepare: (sql: string) => wrapStmt(sql),
    exec: async (sql: string) => {
      sqlite.exec(sql);
      return { count: 1, duration: 0 };
    },
    batch: async (stmts: any[]) => Promise.all(stmts.map((s) => s.all())),
    dump: async () => new ArrayBuffer(0),
  } as unknown as D1Database;
}

function createIsolatedEnv() {
  const sqlite = new DatabaseSync(":memory:");
  const migrationSql = readFileSync(
    path.resolve(__dirname, "../drizzle/migrations/0001_initial.sql"),
    "utf8"
  );
  sqlite.exec(migrationSql);

  const kv = new Map<string, string>();
  const queuedJobs: QueueJobPayload[] = [];

  const env: WorkerEnv = {
    DB: createD1FromSqlite(sqlite),
    CACHE_KV: {
      get: async (k: string, type?: string) => {
        const v = kv.get(k) ?? null;
        return v && type === "json" ? JSON.parse(v) : v;
      },
      put: async (k: string, v: string) => {
        kv.set(k, v);
      },
      delete: async (k: string) => {
        kv.delete(k);
      },
    } as unknown as KVNamespace,
    DM_QUEUE: {
      send: async (msg: QueueJobPayload) => {
        queuedJobs.push(msg);
      },
    } as unknown as Queue<QueueJobPayload>,
    APP_URL: "https://crsie.example.workers.dev",
    META_GRAPH_API_VERSION: "v25.0",
    ENCRYPTION_KEY:
      "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
    SESSION_SECRET: "security-test-session-secret-32chars",
    INSTAGRAM_APP_ID: "1234567890",
    INSTAGRAM_APP_SECRET: "ig_app_secret_security_test",
    FACEBOOK_APP_SECRET: "fb_app_secret_security_test",
    WEBHOOK_VERIFY_TOKEN: "verify_token_security_test",
  };

  return { env, sqlite, queuedJobs };
}

async function bootstrapWorkspace(
  env: WorkerEnv,
  email = "owner@crsie.dev",
  password = "Password123!"
) {
  const res = await worker.fetch(
    new Request("https://crsie.example.workers.dev/api/auth/bootstrap", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email,
        name: "Owner",
        password,
        workspaceName: "Tenant A",
      }),
    }),
    env
  );
  const cookie = res.headers.get("set-cookie")!.split(";")[0];
  const json = (await res.json()) as any;
  return { cookie, workspaceId: json.data.workspaceId as string, userId: json.data.user.id as string };
}

describe("CRSIE AutoDM Security Regression Suite", () => {
  let ctx: ReturnType<typeof createIsolatedEnv>;

  beforeEach(() => {
    ctx = createIsolatedEnv();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    ctx.sqlite.close();
  });

  it("enforces HTTP security headers and blocks unauthenticated API access", async () => {
    const res = await worker.fetch(
      new Request("https://crsie.example.workers.dev/api/campaigns"),
      ctx.env
    );
    expect(res.status).toBe(401);
    expect(res.headers.get("Content-Security-Policy")).toContain("frame-ancestors 'none'");
    expect(res.headers.get("Strict-Transport-Security")).toContain("max-age=31536000");
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(res.headers.get("Cache-Control")).toContain("no-store");
  });

  it("enforces CSRF origin validation on cross-origin state-changing requests", async () => {
    const { cookie } = await bootstrapWorkspace(ctx.env);
    const csrfRes = await worker.fetch(
      new Request("https://crsie.example.workers.dev/api/links", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "https://evil-attacker.example",
          Cookie: cookie,
        },
        body: JSON.stringify({
          label: "Evil",
          destinationUrl: "https://example.com",
        }),
      }),
      ctx.env
    );
    expect(csrfRes.status).toBe(403);
  });

  it("enforces login brute-force rate limiting and session revocation on password change", async () => {
    const { cookie } = await bootstrapWorkspace(ctx.env, "owner@crsie.dev", "InitialPass1");

    // 10 failed login attempts trigger 429 on 11th attempt
    for (let i = 0; i < 10; i++) {
      const fail = await worker.fetch(
        new Request("https://crsie.example.workers.dev/api/auth/login", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "cf-connecting-ip": "203.0.113.5",
          },
          body: JSON.stringify({ email: "owner@crsie.dev", password: "WrongPassword1" }),
        }),
        ctx.env
      );
      expect(fail.status).toBe(401);
    }

    const blocked = await worker.fetch(
      new Request("https://crsie.example.workers.dev/api/auth/login", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "cf-connecting-ip": "203.0.113.5",
        },
        body: JSON.stringify({ email: "owner@crsie.dev", password: "InitialPass1" }),
      }),
      ctx.env
    );
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("Retry-After")).toBeTruthy();

    // Changing password invalidates the old session cookie
    const changeRes = await worker.fetch(
      new Request("https://crsie.example.workers.dev/api/auth/change-password", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: cookie,
        },
        body: JSON.stringify({
          currentPassword: "InitialPass1",
          newPassword: "RotatedPass2",
        }),
      }),
      ctx.env
    );
    expect(changeRes.status).toBe(200);
    const newCookie = changeRes.headers.get("set-cookie")!.split(";")[0];
    expect(newCookie).not.toBe(cookie);

    const staleAttempt = await worker.fetch(
      new Request("https://crsie.example.workers.dev/api/settings", {
        headers: { Cookie: cookie },
      }),
      ctx.env
    );
    expect(staleAttempt.status).toBe(401);
  });

  it("prevents cross-tenant IDOR/BOLA and RBAC privilege escalation", async () => {
    const { cookie: ownerCookie, workspaceId: wsA } = await bootstrapWorkspace(ctx.env);

    // Create a second isolated workspace & member user directly in D1
    const now = Date.now();
    await ctx.env.DB.prepare(
      `INSERT INTO users (id, email, password_hash, is_super_admin, created_at, updated_at)
       VALUES ('u_member', 'member@crsie.dev', 'hash', 0, ?, ?)`
    )
      .bind(now, now)
      .run();

    // Create Tenant B owned by another user
    await ctx.env.DB.prepare(
      `INSERT INTO workspaces (id, name, slug, owner_id, usage_date, created_at, updated_at)
       VALUES ('ws_b', 'Tenant B', 'ws-b', 'u_member', '2026-12-29', ?, ?)`
    )
      .bind(now, now)
      .run();
    await ctx.env.DB.prepare(
      `INSERT INTO workspace_members (id, workspace_id, user_id, role, created_at)
       VALUES ('wm_b', 'ws_b', 'u_member', 'OWNER', ?)`
    )
      .bind(now)
      .run();
    const enc = await encryptSecret("IGAA_SECRET_TOKEN_SHOULD_NEVER_LEAK", ctx.env.ENCRYPTION_KEY!);
    await ctx.env.DB.prepare(
      `INSERT INTO instagram_accounts (id, workspace_id, instagram_id, username, encrypted_access_token, token_status, connected_at, updated_at)
       VALUES ('ig_b', 'ws_b', '99999', 'tenant_b_ig', ?, 'VALID', ?, ?)`
    )
      .bind(enc, now, now)
      .run();
    await ctx.env.DB.prepare(
      `INSERT INTO campaigns (id, workspace_id, instagram_account_id, name, status, trigger_type, post_id, match_mode, keywords_json, dm_message, created_at, updated_at)
       VALUES ('cmp_b', 'ws_b', 'ig_b', 'Secret Campaign B', 'ACTIVE', 'ALL_POSTS', 'ALL_POSTS', 'ANY', '[]', 'Secret DM', ?, ?)`
    )
      .bind(now, now)
      .run();

    // Tenant A owner attempting to switch to ws_b via x-workspace-id header must get 403
    const crossTenant = await worker.fetch(
      new Request("https://crsie.example.workers.dev/api/campaigns", {
        headers: { Cookie: ownerCookie, "x-workspace-id": "ws_b" },
      }),
      ctx.env
    );
    expect(crossTenant.status).toBe(403);

    // Tenant A owner attempting direct IDOR on cmp_b must get 404
    const idor = await worker.fetch(
      new Request("https://crsie.example.workers.dev/api/campaigns/cmp_b", {
        headers: { Cookie: ownerCookie, "x-workspace-id": wsA },
      }),
      ctx.env
    );
    expect(idor.status).toBe(404);

    // Add a low-privilege MEMBER to Tenant A and verify they cannot create tracked links
    const addMember = await worker.fetch(
      new Request("https://crsie.example.workers.dev/api/settings/members", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: ownerCookie,
          "x-workspace-id": wsA,
        },
        body: JSON.stringify({
          email: "junior@crsie.dev",
          name: "Junior",
          password: "MemberPass1!",
          role: "MEMBER",
        }),
      }),
      ctx.env
    );
    expect(addMember.status).toBe(201);

    const loginMember = await worker.fetch(
      new Request("https://crsie.example.workers.dev/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: "junior@crsie.dev", password: "MemberPass1!" }),
      }),
      ctx.env
    );
    const memberCookie = loginMember.headers.get("set-cookie")!.split(";")[0];

    const privEsc = await worker.fetch(
      new Request("https://crsie.example.workers.dev/api/links", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: memberCookie },
        body: JSON.stringify({
          label: "Unauthorized",
          destinationUrl: "https://example.com",
        }),
      }),
      ctx.env
    );
    expect(privEsc.status).toBe(403);
  });

  it("blocks unsafe URL schemes (XSS/SSRF) and oversized webhook payloads", async () => {
    const { cookie } = await bootstrapWorkspace(ctx.env);

    for (const badUrl of [
      "javascript:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "http://127.0.0.1:8787/admin",
      "http://169.254.169.254/latest/meta-data",
    ]) {
      const res = await worker.fetch(
        new Request("https://crsie.example.workers.dev/api/links", {
          method: "POST",
          headers: { "Content-Type": "application/json", Cookie: cookie },
          body: JSON.stringify({ label: "Bad", destinationUrl: badUrl }),
        }),
        ctx.env
      );
      expect(res.status).toBe(400);
    }

    // Oversized webhook body (>256 KB) rejected with 413
    const hugeBody = "x".repeat(300 * 1024);
    const whHuge = await worker.fetch(
      new Request("https://crsie.example.workers.dev/api/webhook", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-hub-signature-256": "sha256=abc",
        },
        body: hugeBody,
      }),
      ctx.env
    );
    expect(whHuge.status).toBe(413);
  });

  it("rejects forged webhooks, deduplicates replays, and halts cyclic workflow graphs", async () => {
    const { workspaceId } = await bootstrapWorkspace(ctx.env);
    const now = Date.now();
    const encToken = await encryptSecret("IGAA_test", ctx.env.ENCRYPTION_KEY!);
    await ctx.env.DB.prepare(
      `INSERT INTO instagram_accounts (id, workspace_id, instagram_id, username, encrypted_access_token, token_status, connected_at, updated_at)
       VALUES ('ig_1', ?, 'ig_biz_1', 'biz', ?, 'VALID', ?, ?)`
    )
      .bind(workspaceId, encToken, now, now)
      .run();

    const payload = JSON.stringify({
      object: "instagram",
      entry: [
        {
          id: "ig_biz_1",
          time: Math.floor(now / 1000),
          changes: [
            {
              field: "comments",
              value: {
                id: "cmt_sqli",
                text: "<script>alert(1)</script> ' OR 1=1 --",
                from: { id: "u_9", username: "tester" },
                media: { id: "m_1" },
              },
            },
          ],
        },
      ],
    });

    // Forged signature rejected
    const badSig = await worker.fetch(
      new Request("https://crsie.example.workers.dev/api/webhook", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-hub-signature-256": "sha256=0000",
        },
        body: payload,
      }),
      ctx.env
    );
    expect(badSig.status).toBe(401);

    // Valid signature accepted once, replay deduplicated second time
    const sig = `sha256=${await hmacSha256Hex(ctx.env.FACEBOOK_APP_SECRET!, payload)}`;
    const ok1 = await worker.fetch(
      new Request("https://crsie.example.workers.dev/api/webhook", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-hub-signature-256": sig },
        body: payload,
      }),
      ctx.env
    );
    expect(ok1.status).toBe(200);

    const ok2 = await worker.fetch(
      new Request("https://crsie.example.workers.dev/api/webhook", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-hub-signature-256": sig },
        body: payload,
      }),
      ctx.env
    );
    const ok2Json = (await ok2.json()) as any;
    expect(ok2Json.deduplicated).toBe(true);

    // Cyclic workflow graph halts cleanly after 1 pass without looping
    await ctx.env.DB.prepare(
      `INSERT INTO campaigns (id, workspace_id, instagram_account_id, name, status, trigger_type, post_id, match_mode, keywords_json, dm_message, created_at, updated_at)
       VALUES ('cmp_cycle', ?, 'ig_1', 'Cycle', 'ACTIVE', 'ALL_POSTS', 'ALL_POSTS', 'ANY', '[]', 'Hi', ?, ?)`
    )
      .bind(workspaceId, now, now)
      .run();
    await ctx.env.DB.prepare(
      `INSERT INTO workflow_nodes (id, workspace_id, campaign_id, node_key, node_type, label, position_x, position_y, config_json, created_at)
       VALUES ('wn1', ?, 'cmp_cycle', 'trigger_1', 'TRIGGER', 'Start', 0, 0, '{}', ?),
              ('wn2', ?, 'cmp_cycle', 'cond_1', 'CONDITION', 'Loop', 100, 0, '{}', ?)`
    )
      .bind(workspaceId, now, workspaceId, now)
      .run();
    await ctx.env.DB.prepare(
      `INSERT INTO workflow_edges (id, workspace_id, campaign_id, source_node_key, target_node_key, source_handle, created_at)
       VALUES ('we1', ?, 'cmp_cycle', 'trigger_1', 'cond_1', 'default', ?),
              ('we2', ?, 'cmp_cycle', 'cond_1', 'trigger_1', 'false', ?)`
    )
      .bind(workspaceId, now, workspaceId, now)
      .run();

    const cycleJob: QueueJobPayload = {
      jobId: "job_cycle",
      workspaceId,
      instagramAccountId: "ig_1",
      campaignId: "cmp_cycle",
      commentId: "cmt_sqli",
      jobType: "COMMENT_WORKFLOW",
      commenterIgsid: "u_9",
    };
    await ctx.env.DB.prepare(
      `INSERT INTO delivery_jobs (id, workspace_id, instagram_account_id, campaign_id, comment_id, idempotency_key, job_type, payload_json, status, created_at, updated_at)
       VALUES ('job_cycle', ?, 'ig_1', 'cmp_cycle', 'cmt_sqli', 'cycle_key', 'COMMENT_WORKFLOW', ?, 'PENDING', ?, ?)`
    )
      .bind(workspaceId, JSON.stringify(cycleJob), now, now)
      .run();

    await executeDeliveryJob(ctx.env, cycleJob);

    const cycleAudit = (await ctx.env.DB.prepare(
      `SELECT action FROM audit_logs WHERE action = 'WORKFLOW_CYCLE_DETECTED'`
    ).first()) as { action: string } | null;
    expect(cycleAudit?.action).toBe("WORKFLOW_CYCLE_DETECTED");
  });

  it("validates Meta data-deletion signed_request and deletes matching account", async () => {
    const { workspaceId } = await bootstrapWorkspace(ctx.env);
    const now = Date.now();
    const enc = await encryptSecret("IGAA_test", ctx.env.ENCRYPTION_KEY!);
    await ctx.env.DB.prepare(
      `INSERT INTO instagram_accounts (id, workspace_id, instagram_id, username, encrypted_access_token, token_status, connected_at, updated_at)
       VALUES ('ig_del', ?, '777777', 'delete_me', ?, 'VALID', ?, ?)`
    )
      .bind(workspaceId, enc, now, now)
      .run();

    const toB64Url = (bytes: Uint8Array) =>
      btoa(String.fromCharCode(...bytes))
        .replace(/\+/g, "-")
        .replace(/\//g, "_")
        .replace(/=+$/g, "");

    const payloadBytes = new TextEncoder().encode(JSON.stringify({ user_id: "777777" }));
    const encodedPayload = toB64Url(payloadBytes);
    const key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(ctx.env.FACEBOOK_APP_SECRET!),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"]
    );
    const sigBytes = new Uint8Array(
      await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(encodedPayload))
    );
    const signedRequest = `${toB64Url(sigBytes)}.${encodedPayload}`;

    const badForm = new URLSearchParams({ signed_request: `AAAA.${encodedPayload}` });
    const badRes = await worker.fetch(
      new Request("https://crsie.example.workers.dev/api/meta/data-deletion", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: badForm.toString(),
      }),
      ctx.env
    );
    expect(badRes.status).toBe(403);

    const goodForm = new URLSearchParams({ signed_request: signedRequest });
    const goodRes = await worker.fetch(
      new Request("https://crsie.example.workers.dev/api/meta/data-deletion", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: goodForm.toString(),
      }),
      ctx.env
    );
    expect(goodRes.status).toBe(200);
    const goodJson = (await goodRes.json()) as any;
    expect(goodJson.confirmation_code).toMatch(/^del_/);

    const remaining = await ctx.env.DB.prepare(
      `SELECT count(*) as c FROM instagram_accounts WHERE instagram_id = '777777'`
    ).first("c");
    expect(Number(remaining)).toBe(0);
  });
});
