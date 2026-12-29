import { and, eq, isNotNull, lt, lte } from "drizzle-orm";
import {
  auditLogs,
  campaigns,
  createDb,
  deliveryJobs,
  instagramAccounts,
  sessions,
  webhookEvents,
  workspaces,
} from "../db";
import type { QueueJobPayload } from "../shared/types";
import { writeAuditLog } from "./lib/audit";
import { decryptSecret, encryptSecret } from "./lib/crypto";
import { currentUtcDate, trackApiCall } from "./lib/rate-limiter";
import { getMediaComments, refreshLongLivedToken } from "./meta/client";
import { ingestCommentEvent } from "./services/ingestion";
import type { WorkerEnv } from "./types";

const TOKEN_REFRESH_WINDOW_MS = 10 * 24 * 60 * 60 * 1000;

export async function handleCronSchedule(env: WorkerEnv): Promise<void> {
  const db = createDb(env.DB);
  const now = Date.now();
  const today = currentUtcDate();

  // 1. Rollover daily free-tier usage counters when UTC date changes
  await env.DB.prepare(
    `UPDATE workspaces
     SET usage_date = ?, dms_sent_today = 0, api_calls_today = 0, updated_at = ?
     WHERE usage_date != ?`
  )
    .bind(today, now, today)
    .run();

  // 2. Refresh Instagram long-lived tokens expiring within 10 days
  if (env.ENCRYPTION_KEY) {
    const expiringCutoff = now + TOKEN_REFRESH_WINDOW_MS;
    const expiringAccounts = await db
      .select()
      .from(instagramAccounts)
      .where(
        and(
          isNotNull(instagramAccounts.tokenExpiresAt),
          lte(instagramAccounts.tokenExpiresAt, expiringCutoff)
        )
      );

    for (const acc of expiringAccounts) {
      if (
        acc.accountType === "UNIFIED_LOGIN" ||
        acc.tokenStatus === "EXPIRED" ||
        acc.tokenStatus === "REVOKED"
      ) {
        continue;
      }
      try {
        const plainToken = await decryptSecret(
          acc.encryptedAccessToken,
          env.ENCRYPTION_KEY
        );
        const refreshed = await refreshLongLivedToken(env, plainToken);
        const reEncrypted = await encryptSecret(
          refreshed.accessToken,
          env.ENCRYPTION_KEY
        );
        const newExpiry = now + refreshed.expiresIn * 1000;

        await db
          .update(instagramAccounts)
          .set({
            encryptedAccessToken: reEncrypted,
            tokenExpiresAt: newExpiry,
            tokenStatus: "VALID",
            lastError: null,
            updatedAt: now,
          })
          .where(eq(instagramAccounts.id, acc.id));

        await writeAuditLog(env.DB, {
          workspaceId: acc.workspaceId,
          category: "CRON",
          action: "TOKEN_REFRESHED",
          message: `Refreshed long-lived token for @${acc.username}`,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Unknown refresh error";
        const isExpired = acc.tokenExpiresAt != null && acc.tokenExpiresAt <= now;
        await db
          .update(instagramAccounts)
          .set({
            tokenStatus: isExpired ? "EXPIRED" : "EXPIRING_SOON",
            lastError: msg,
            updatedAt: now,
          })
          .where(eq(instagramAccounts.id, acc.id));

        await writeAuditLog(env.DB, {
          workspaceId: acc.workspaceId,
          category: "CRON",
          level: "ERROR",
          action: "TOKEN_REFRESH_FAILED",
          message: `Token refresh failed for @${acc.username}: ${msg}`,
        });
      }
    }
  }

  // 3. Dispatch long-delayed delivery jobs whose next_run_at has arrived
  const dueJobs = await db
    .select()
    .from(deliveryJobs)
    .where(
      and(
        eq(deliveryJobs.status, "PENDING"),
        isNotNull(deliveryJobs.nextRunAt),
        lte(deliveryJobs.nextRunAt, now)
      )
    )
    .limit(20);

  for (const job of dueJobs) {
    try {
      const payload = JSON.parse(job.payloadJson) as QueueJobPayload;
      await env.DM_QUEUE.send(payload);
      await db
        .update(deliveryJobs)
        .set({ nextRunAt: null, updatedAt: now })
        .where(eq(deliveryJobs.id, job.id));
    } catch {
      // Ignore malformed payload
    }
  }

  // 4. Configurable polling fallback for workspaces with pollingEnabled = true
  if (env.ENCRYPTION_KEY) {
    const pollingWorkspaces = await db
      .select()
      .from(workspaces)
      .where(eq(workspaces.pollingEnabled, true));

    for (const ws of pollingWorkspaces) {
      const intervalMs = Math.max(ws.pollIntervalMinutes, 15) * 60 * 1000;
      const accounts = await db
        .select()
        .from(instagramAccounts)
        .where(
          and(
            eq(instagramAccounts.workspaceId, ws.id),
            eq(instagramAccounts.tokenStatus, "VALID")
          )
        );

      for (const acc of accounts) {
        if (acc.lastPolledAt && now - acc.lastPolledAt < intervalMs) {
          continue;
        }

        const activeCampaigns = await db
          .select({ postId: campaigns.postId })
          .from(campaigns)
          .where(
            and(
              eq(campaigns.instagramAccountId, acc.id),
              eq(campaigns.status, "ACTIVE")
            )
          );

        const uniquePostIds = Array.from(
          new Set(
            activeCampaigns
              .map((c) => c.postId)
              .filter((pid) => pid && pid !== "ALL_POSTS")
          )
        ).slice(0, 5);

        if (uniquePostIds.length === 0) continue;

        let accessToken: string;
        try {
          accessToken = await decryptSecret(
            acc.encryptedAccessToken,
            env.ENCRYPTION_KEY
          );
        } catch {
          continue;
        }

        for (const postId of uniquePostIds) {
          const apiQuota = await trackApiCall(env, ws.id);
          if (!apiQuota.allowed) {
            await writeAuditLog(env.DB, {
              workspaceId: ws.id,
              category: "CRON",
              level: "WARN",
              action: "POLL_QUOTA_STOP",
              message: "Polling stopped early to preserve daily API call safety limit",
            });
            break;
          }

          try {
            const postComments = await getMediaComments(
              env,
              accessToken,
              postId,
              20,
              acc.accountType
            );
            for (const cmt of postComments) {
              if (!cmt.from?.id || cmt.from.id === acc.instagramId) continue;
              await ingestCommentEvent(
                env,
                {
                  instagramAccountId: acc.instagramId,
                  commentId: cmt.id,
                  commentText: cmt.text ?? "",
                  commenterIgsid: cmt.from.id,
                  commenterUsername: cmt.from.username,
                  mediaId: postId,
                  timestampMs: Date.parse(cmt.timestamp) || now,
                },
                "POLL"
              );
            }
          } catch (err) {
            await writeAuditLog(env.DB, {
              workspaceId: ws.id,
              category: "CRON",
              level: "WARN",
              action: "POLL_POST_FAILED",
              message: `Polling comments failed for post ${postId}: ${
                err instanceof Error ? err.message : "unknown"
              }`,
            });
          }
        }

        await db
          .update(instagramAccounts)
          .set({ lastPolledAt: now, updatedAt: now })
          .where(eq(instagramAccounts.id, acc.id));
      }
    }
  }

  // 5. Data retention & expired session cleanup
  const thirtyDaysAgo = now - 30 * 24 * 60 * 60 * 1000;
  const ninetyDaysAgo = now - 90 * 24 * 60 * 60 * 1000;
  await Promise.all([
    db.delete(sessions).where(lt(sessions.expiresAt, now)),
    db.delete(webhookEvents).where(lt(webhookEvents.createdAt, thirtyDaysAgo)),
    db.delete(auditLogs).where(lt(auditLogs.createdAt, ninetyDaysAgo)),
  ]);
}
