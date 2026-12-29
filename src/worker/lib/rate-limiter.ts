import { eq, sql } from "drizzle-orm";
import { createDb, workspaces } from "../../db";
import type { WorkerEnv } from "../types";

export function currentUtcDate(): string {
  return new Date().toISOString().slice(0, 10);
}

function currentUtcHourBucket(): string {
  return new Date().toISOString().slice(0, 13);
}

export interface QuotaCheckResult {
  allowed: boolean;
  reason?: "DAILY_DM_LIMIT" | "HOURLY_DM_LIMIT" | "DAILY_API_LIMIT" | "WORKSPACE_NOT_FOUND";
  remainingDailyDMs: number;
  remainingHourlyDMs: number;
  limitDaily: number;
  limitHourly: number;
}

/**
 * Reserves 1 DM slot atomically against D1 daily safety quota and KV hourly bucket.
 * Designed for Cloudflare Free Tier safety: stops processing cleanly before hitting
 * Cloudflare D1 / Queue / Workers Free daily limits or Meta hourly limits.
 */
export async function reserveDmQuota(
  env: WorkerEnv,
  workspaceId: string,
  instagramAccountId: string
): Promise<QuotaCheckResult> {
  const db = createDb(env.DB);
  const today = currentUtcDate();

  // Rollover daily counter if date changed
  await env.DB.prepare(
    `UPDATE workspaces
     SET usage_date = ?, dms_sent_today = 0, api_calls_today = 0, updated_at = ?
     WHERE id = ? AND usage_date != ?`
  )
    .bind(today, Date.now(), workspaceId, today)
    .run();

  const wsRows = await db
    .select({
      dailyDmLimit: workspaces.dailyDmLimit,
      hourlyDmLimit: workspaces.hourlyDmLimit,
      dmsSentToday: workspaces.dmsSentToday,
      dailyApiCallLimit: workspaces.dailyApiCallLimit,
      apiCallsToday: workspaces.apiCallsToday,
    })
    .from(workspaces)
    .where(eq(workspaces.id, workspaceId))
    .limit(1);

  if (!wsRows.length) {
    return {
      allowed: false,
      reason: "WORKSPACE_NOT_FOUND",
      remainingDailyDMs: 0,
      remainingHourlyDMs: 0,
      limitDaily: 0,
      limitHourly: 0,
    };
  }

  const ws = wsRows[0];
  const dailyLimit = ws.dailyDmLimit || Number.parseInt(env.DAILY_DM_SAFETY_LIMIT ?? "500", 10);
  const hourlyLimit = ws.hourlyDmLimit || Number.parseInt(env.HOURLY_DM_SAFETY_LIMIT ?? "150", 10);
  const apiLimit = ws.dailyApiCallLimit || Number.parseInt(env.DAILY_API_CALL_LIMIT ?? "2000", 10);

  if (ws.apiCallsToday >= apiLimit) {
    return {
      allowed: false,
      reason: "DAILY_API_LIMIT",
      remainingDailyDMs: Math.max(0, dailyLimit - ws.dmsSentToday),
      remainingHourlyDMs: hourlyLimit,
      limitDaily: dailyLimit,
      limitHourly: hourlyLimit,
    };
  }

  // Check KV hourly counter (best-effort non-critical cache for hourly rate cap)
  const hourKey = `rate:dm:${instagramAccountId}:${currentUtcHourBucket()}`;
  const currentHourRaw = await env.CACHE_KV.get(hourKey);
  const currentHourCount = currentHourRaw ? Number.parseInt(currentHourRaw, 10) : 0;

  if (currentHourCount >= hourlyLimit) {
    return {
      allowed: false,
      reason: "HOURLY_DM_LIMIT",
      remainingDailyDMs: Math.max(0, dailyLimit - ws.dmsSentToday),
      remainingHourlyDMs: 0,
      limitDaily: dailyLimit,
      limitHourly: hourlyLimit,
    };
  }

  // Atomic conditional increment in D1
  const updateRes = await env.DB.prepare(
    `UPDATE workspaces
     SET dms_sent_today = dms_sent_today + 1,
         api_calls_today = api_calls_today + 1,
         updated_at = ?
     WHERE id = ? AND usage_date = ? AND dms_sent_today < ?`
  )
    .bind(Date.now(), workspaceId, today, dailyLimit)
    .run();

  if (!updateRes.meta.changes || updateRes.meta.changes < 1) {
    return {
      allowed: false,
      reason: "DAILY_DM_LIMIT",
      remainingDailyDMs: 0,
      remainingHourlyDMs: Math.max(0, hourlyLimit - currentHourCount),
      limitDaily: dailyLimit,
      limitHourly: hourlyLimit,
    };
  }

  await env.CACHE_KV.put(hourKey, String(currentHourCount + 1), {
    expirationTtl: 3700,
  });

  return {
    allowed: true,
    remainingDailyDMs: Math.max(0, dailyLimit - (ws.dmsSentToday + 1)),
    remainingHourlyDMs: Math.max(0, hourlyLimit - (currentHourCount + 1)),
    limitDaily: dailyLimit,
    limitHourly: hourlyLimit,
  };
}

export async function releaseDmQuota(
  env: WorkerEnv,
  workspaceId: string
): Promise<void> {
  const today = currentUtcDate();
  await env.DB.prepare(
    `UPDATE workspaces
     SET dms_sent_today = MAX(0, dms_sent_today - 1), updated_at = ?
     WHERE id = ? AND usage_date = ?`
  )
    .bind(Date.now(), workspaceId, today)
    .run();
}

export async function trackApiCall(
  env: WorkerEnv,
  workspaceId: string
): Promise<{ allowed: boolean; apiCallsToday: number; dailyApiCallLimit: number }> {
  const today = currentUtcDate();
  const db = createDb(env.DB);

  await env.DB.prepare(
    `UPDATE workspaces
     SET usage_date = ?, dms_sent_today = 0, api_calls_today = 0, updated_at = ?
     WHERE id = ? AND usage_date != ?`
  )
    .bind(today, Date.now(), workspaceId, today)
    .run();

  const rows = await db
    .select({
      apiCallsToday: workspaces.apiCallsToday,
      dailyApiCallLimit: workspaces.dailyApiCallLimit,
    })
    .from(workspaces)
    .where(eq(workspaces.id, workspaceId))
    .limit(1);

  if (!rows.length) {
    return { allowed: false, apiCallsToday: 0, dailyApiCallLimit: 0 };
  }

  const ws = rows[0];
  if (ws.apiCallsToday >= ws.dailyApiCallLimit) {
    return {
      allowed: false,
      apiCallsToday: ws.apiCallsToday,
      dailyApiCallLimit: ws.dailyApiCallLimit,
    };
  }

  await db
    .update(workspaces)
    .set({
      apiCallsToday: sql`${workspaces.apiCallsToday} + 1`,
      updatedAt: Date.now(),
    })
    .where(eq(workspaces.id, workspaceId));

  return {
    allowed: true,
    apiCallsToday: ws.apiCallsToday + 1,
    dailyApiCallLimit: ws.dailyApiCallLimit,
  };
}
