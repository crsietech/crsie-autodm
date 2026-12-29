import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import worker from "../src/worker/index";
import { encryptSecret, hmacSha256Hex } from "../src/worker/lib/crypto";
import { executeDeliveryJob } from "../src/worker/services/workflow-engine";
import type { QueueJobPayload } from "../src/shared/types";
import type { WorkerEnv } from "../src/worker/types";

/**
 * Lightweight in-memory SQLite D1 + KV + Queue test adapter using Node 22 `node:sqlite`.
 * Runs the real `drizzle/migrations/0001_initial.sql` DDL so atomic unique constraints
 * and foreign keys behave identically to Cloudflare D1.
 */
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

function createTestEnv(): {
  env: WorkerEnv;
  sqlite: DatabaseSync;
  queuedJobs: QueueJobPayload[];
} {
  const sqlite = new DatabaseSync(":memory:");
  const migrationSql = readFileSync(
    path.resolve(__dirname, "../drizzle/migrations/0001_initial.sql"),
    "utf8"
  );
  sqlite.exec(migrationSql);

  const kvStore = new Map<string, string>();
  const queuedJobs: QueueJobPayload[] = [];

  const CACHE_KV = {
    get: async (key: string, type?: string) => {
      const val = kvStore.get(key) ?? null;
      if (val && type === "json") return JSON.parse(val);
      return val;
    },
    put: async (key: string, val: string) => {
      kvStore.set(key, val);
    },
    delete: async (key: string) => {
      kvStore.delete(key);
    },
  } as unknown as KVNamespace;

  const DM_QUEUE = {
    send: async (msg: QueueJobPayload) => {
      queuedJobs.push(msg);
    },
  } as unknown as Queue<QueueJobPayload>;

  const env: WorkerEnv = {
    DB: createD1FromSqlite(sqlite),
    CACHE_KV,
    DM_QUEUE,
    APP_URL: "https://crsie.example.workers.dev",
    META_GRAPH_API_VERSION: "v25.0",
    ENCRYPTION_KEY:
      "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
    SESSION_SECRET: "integration-test-session-secret-32chars",
    INSTAGRAM_APP_ID: "123456789",
    INSTAGRAM_APP_SECRET: "ig_secret_test",
    FACEBOOK_APP_SECRET: "fb_secret_test",
    WEBHOOK_VERIFY_TOKEN: "verify_token_test",
  };

  return { env, sqlite, queuedJobs };
}

describe("Worker API & Queue Integration Tests", () => {
  let ctx: ReturnType<typeof createTestEnv>;

  beforeEach(() => {
    ctx = createTestEnv();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    ctx.sqlite.close();
  });

  it("bootstraps admin user, logs in, creates campaign, deduplicates webhooks, and prevents duplicate DMs", async () => {
    // 1. Check bootstrap status
    const statusRes1 = await worker.fetch(
      new Request("https://crsie.example.workers.dev/api/auth/status"),
      ctx.env
    );
    const statusJson1 = (await statusRes1.json()) as any;
    expect(statusJson1.data.needsBootstrap).toBe(true);

    // 2. Bootstrap owner account
    const bootRes = await worker.fetch(
      new Request("https://crsie.example.workers.dev/api/auth/bootstrap", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: "owner@crsie.dev",
          name: "Owner",
          password: "StrongPassword123",
          workspaceName: "Main Studio",
        }),
      }),
      ctx.env
    );
    expect(bootRes.status).toBe(201);
    const cookie = bootRes.headers.get("set-cookie")!.split(";")[0];
    const bootJson = (await bootRes.json()) as any;
    const workspaceId = bootJson.data.workspaceId as string;

    // 3. Insert an encrypted Instagram account directly for testing
    const encToken = await encryptSecret("IGAA_test_token", ctx.env.ENCRYPTION_KEY!);
    const now = Date.now();
    await ctx.env.DB.prepare(
      `INSERT INTO instagram_accounts (id, workspace_id, instagram_id, username, encrypted_access_token, token_status, follow_verification_supported, connected_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'VALID', 1, ?, ?)`
    )
      .bind("ig_acc_1", workspaceId, "17841400000001", "crsie_studio", encToken, now, now)
      .run();

    // 4. Create campaign via authenticated API
    const cmpRes = await worker.fetch(
      new Request("https://crsie.example.workers.dev/api/campaigns", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: cookie,
          "x-workspace-id": workspaceId,
        },
        body: JSON.stringify({
          instagramAccountId: "ig_acc_1",
          name: "Guide Drop",
          status: "ACTIVE",
          triggerType: "SPECIFIC_POST",
          postId: "media_999",
          matchMode: "EXACT",
          keywords: ["GUIDE"],
          publicReplyEnabled: false,
          dmMessage: "Hey {username}, here is your PDF: {link}",
          trackedDestinationUrl: "https://example.com/guide.pdf",
          trackedLinkType: "PDF",
        }),
      }),
      ctx.env
    );
    expect(cmpRes.status).toBe(201);

    // 5. Verify Meta GET webhook challenge
    const challengeRes = await worker.fetch(
      new Request(
        "https://crsie.example.workers.dev/api/webhook?hub.mode=subscribe&hub.verify_token=verify_token_test&hub.challenge=987654"
      ),
      ctx.env
    );
    expect(challengeRes.status).toBe(200);
    expect(await challengeRes.text()).toBe("987654");

    // 6. Send signed POST webhook twice (duplicate delivery test)
    const webhookBody = JSON.stringify({
      object: "instagram",
      entry: [
        {
          id: "17841400000001",
          time: Math.floor(now / 1000),
          changes: [
            {
              field: "comments",
              value: {
                id: "cmt_unique_1",
                text: "Send me the GUIDE!",
                from: { id: "igsid_99", username: "maya" },
                media: { id: "media_999" },
              },
            },
          ],
        },
      ],
    });
    const sig = `sha256=${await hmacSha256Hex(ctx.env.FACEBOOK_APP_SECRET!, webhookBody)}`;

    const wh1 = await worker.fetch(
      new Request("https://crsie.example.workers.dev/api/webhook", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-hub-signature-256": sig,
        },
        body: webhookBody,
      }),
      ctx.env
    );
    expect(wh1.status).toBe(200);
    expect(ctx.queuedJobs).toHaveLength(1);

    // Duplicate webhook must NOT enqueue another job
    const wh2 = await worker.fetch(
      new Request("https://crsie.example.workers.dev/api/webhook", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-hub-signature-256": sig,
        },
        body: webhookBody,
      }),
      ctx.env
    );
    expect(wh2.status).toBe(200);
    expect(ctx.queuedJobs).toHaveLength(1);

    // 7. Execute queued job with mocked Meta Graph API response
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ recipient_id: "igsid_99", message_id: "mid_sent_1" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    );

    await executeDeliveryJob(ctx.env, ctx.queuedJobs[0]);
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    // Re-running same job must be completely idempotent (0 extra Meta API calls)
    await executeDeliveryJob(ctx.env, ctx.queuedJobs[0]);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("halts auto-retry on ambiguous Meta API 5xx/timeout response", async () => {
    const now = Date.now();
    await ctx.env.DB.prepare(
      `INSERT INTO users (id, email, password_hash, is_super_admin, created_at, updated_at)
       VALUES ('u1', 'a@b.com', 'hash', 1, ?, ?)`
    )
      .bind(now, now)
      .run();
    await ctx.env.DB.prepare(
      `INSERT INTO workspaces (id, name, slug, owner_id, usage_date, created_at, updated_at)
       VALUES ('ws1', 'WS', 'ws', 'u1', ?, ?, ?)`
    )
      .bind(new Date().toISOString().slice(0, 10), now, now)
      .run();
    const encToken = await encryptSecret("IGAA_test", ctx.env.ENCRYPTION_KEY!);
    await ctx.env.DB.prepare(
      `INSERT INTO instagram_accounts (id, workspace_id, instagram_id, username, encrypted_access_token, token_status, connected_at, updated_at)
       VALUES ('ig1', 'ws1', '100', 'acct', ?, 'VALID', ?, ?)`
    )
      .bind(encToken, now, now)
      .run();
    await ctx.env.DB.prepare(
      `INSERT INTO campaigns (id, workspace_id, instagram_account_id, name, status, trigger_type, post_id, match_mode, keywords_json, dm_message, created_at, updated_at)
       VALUES ('c1', 'ws1', 'ig1', 'Test', 'ACTIVE', 'ALL_POSTS', 'ALL_POSTS', 'ANY', '[]', 'Hello', ?, ?)`
    )
      .bind(now, now)
      .run();
    await ctx.env.DB.prepare(
      `INSERT INTO contacts (id, workspace_id, instagram_account_id, igsid, last_interaction_at, created_at, updated_at)
       VALUES ('cnt1', 'ws1', 'ig1', 'igsid_1', ?, ?, ?)`
    )
      .bind(now, now, now)
      .run();
    await ctx.env.DB.prepare(
      `INSERT INTO conversations (id, workspace_id, instagram_account_id, contact_id, last_message_at, created_at, updated_at)
       VALUES ('cnv1', 'ws1', 'ig1', 'cnt1', ?, ?, ?)`
    )
      .bind(now, now, now)
      .run();

    const payload: QueueJobPayload = {
      jobId: "job_ambig",
      workspaceId: "ws1",
      instagramAccountId: "ig1",
      campaignId: "c1",
      commentId: "cmt_ambig",
      jobType: "COMMENT_WORKFLOW",
      contactId: "cnt1",
      commenterIgsid: "igsid_1",
      conversationId: "cnv1",
    };

    await ctx.env.DB.prepare(
      `INSERT INTO delivery_jobs (id, workspace_id, instagram_account_id, campaign_id, comment_id, idempotency_key, job_type, payload_json, status, created_at, updated_at)
       VALUES ('job_ambig', 'ws1', 'ig1', 'c1', 'cmt_ambig', 'k_ambig', 'COMMENT_WORKFLOW', ?, 'PENDING', ?, ?)`
    )
      .bind(JSON.stringify(payload), now, now)
      .run();

    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response("Bad Gateway", { status: 502 })
    );

    await executeDeliveryJob(ctx.env, payload);

    const row = (await ctx.env.DB.prepare(
      `SELECT status, ambiguous_response FROM delivery_jobs WHERE id = 'job_ambig'`
    ).first()) as { status: string; ambiguous_response: number };

    expect(row.status).toBe("FAILED");
    expect(row.ambiguous_response).toBe(1);
  });
});
