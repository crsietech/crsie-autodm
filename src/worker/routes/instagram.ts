import { and, desc, eq } from "drizzle-orm";
import { Hono } from "hono";
import { createDb, instagramAccounts } from "../../db";
import { writeAuditLog } from "../lib/audit";
import { requireRole, requireWorkspace } from "../lib/auth";
import {
  createSignedOAuthState,
  decryptSecret,
  encryptSecret,
  randomId,
  redactSecrets,
  verifySignedOAuthState,
} from "../lib/crypto";
import { trackApiCall } from "../lib/rate-limiter";
import {
  buildInstagramAuthUrl,
  buildUnifiedLoginAuthUrl,
  exchangeCodeForShortLivedToken,
  exchangeForLongLivedToken,
  exchangeUnifiedCodeForToken,
  getInstagramMedia,
  getInstagramUserInfo,
  getUnifiedAssignedInstagramAccounts,
  refreshLongLivedToken,
  subscribeAccountWebhooks,
  type InstagramUserInfo,
} from "../meta/client";
import type { AppVariables, WorkerEnv } from "../types";

const igRoutes = new Hono<{ Bindings: WorkerEnv; Variables: AppVariables }>();

function getPublicOrigin(reqUrl: string, appUrl?: string): string {
  if (appUrl && appUrl.startsWith("http")) {
    return appUrl.replace(/\/$/, "");
  }
  return new URL(reqUrl).origin;
}

igRoutes.get("/accounts", requireWorkspace, async (c) => {
  const ws = c.get("workspace")!;
  const db = createDb(c.env.DB);
  const now = Date.now();

  const rows = await db
    .select({
      id: instagramAccounts.id,
      workspaceId: instagramAccounts.workspaceId,
      instagramId: instagramAccounts.instagramId,
      username: instagramAccounts.username,
      name: instagramAccounts.name,
      profilePictureUrl: instagramAccounts.profilePictureUrl,
      accountType: instagramAccounts.accountType,
      tokenExpiresAt: instagramAccounts.tokenExpiresAt,
      tokenStatus: instagramAccounts.tokenStatus,
      webhookSubscribed: instagramAccounts.webhookSubscribed,
      followVerificationSupported: instagramAccounts.followVerificationSupported,
      lastPolledAt: instagramAccounts.lastPolledAt,
      lastError: instagramAccounts.lastError,
      connectedAt: instagramAccounts.connectedAt,
      updatedAt: instagramAccounts.updatedAt,
    })
    .from(instagramAccounts)
    .where(eq(instagramAccounts.workspaceId, ws.workspaceId))
    .orderBy(desc(instagramAccounts.connectedAt));

  const enriched = rows.map((acc) => {
    const msRemaining = acc.tokenExpiresAt ? acc.tokenExpiresAt - now : null;
    const daysRemaining =
      msRemaining != null ? Math.ceil(msRemaining / (24 * 60 * 60 * 1000)) : null;
    return {
      ...acc,
      daysRemaining,
      expiringSoon: daysRemaining != null && daysRemaining <= 10 && daysRemaining > 0,
      isExpired: daysRemaining != null && daysRemaining <= 0,
    };
  });

  return c.json({ success: true, data: enriched });
});

igRoutes.get("/connect", requireWorkspace, requireRole("ADMIN"), async (c) => {
  const ws = c.get("workspace")!;
  const user = c.get("user")!;

  if (!c.env.SESSION_SECRET) {
    return c.json(
      { success: false, error: "SESSION_SECRET must be configured before connecting Instagram." },
      400
    );
  }

  const hasUnified = Boolean(
    c.env.FACEBOOK_CONFIG_ID?.trim() &&
      c.env.FACEBOOK_APP_ID?.trim() &&
      c.env.FACEBOOK_APP_SECRET?.trim()
  );
  const requestedMode = c.req.query("mode");
  const useUnified = requestedMode === "unified" || (requestedMode !== "ig" && hasUnified);

  const origin = getPublicOrigin(c.req.url, c.env.APP_URL?.trim());
  const redirectUri = `${origin}/api/instagram/callback`;

  if (useUnified) {
    const fbAppId = c.env.FACEBOOK_APP_ID?.trim() || "";
    const fbConfigId = c.env.FACEBOOK_CONFIG_ID?.trim() || "";
    if (!/^\d+$/.test(fbAppId) || !/^\d+$/.test(fbConfigId)) {
      return c.json(
        {
          success: false,
          error:
            "FACEBOOK_APP_ID and FACEBOOK_CONFIG_ID must be numeric IDs for Unified Login.",
        },
        400
      );
    }

    const state = await createSignedOAuthState(
      { workspaceId: ws.workspaceId, userId: user.id, ts: Date.now(), mode: "unified" },
      c.env.SESSION_SECRET.trim()
    );
    const authUrl = buildUnifiedLoginAuthUrl({
      appId: fbAppId,
      configId: fbConfigId,
      redirectUri,
      state,
    });
    if (c.req.query("format") === "json") {
      return c.json({ success: true, data: { url: authUrl, redirectUri, mode: "unified" } });
    }
    return c.redirect(authUrl);
  }

  if (!c.env.INSTAGRAM_APP_ID) {
    return c.json(
      {
        success: false,
        error:
          "INSTAGRAM_APP_ID (for Instagram Login) or FACEBOOK_APP_ID + FACEBOOK_CONFIG_ID (for Unified Login) must be configured.",
      },
      400
    );
  }

  const cleanAppId = c.env.INSTAGRAM_APP_ID.trim();
  if (!/^\d+$/.test(cleanAppId)) {
    return c.json(
      {
        success: false,
        error:
          "INSTAGRAM_APP_ID contains invalid characters (such as a Ctrl+V control character). Re-upload it using (Get-Clipboard).Trim() | npx wrangler secret put INSTAGRAM_APP_ID.",
      },
      400
    );
  }

  const state = await createSignedOAuthState(
    { workspaceId: ws.workspaceId, userId: user.id, ts: Date.now(), mode: "ig" },
    c.env.SESSION_SECRET.trim()
  );

  const authUrl = buildInstagramAuthUrl({
    appId: cleanAppId,
    redirectUri,
    state,
  });

  if (c.req.query("format") === "json") {
    return c.json({ success: true, data: { url: authUrl, redirectUri, mode: "ig" } });
  }
  return c.redirect(authUrl);
});

igRoutes.get("/callback", requireWorkspace, requireRole("ADMIN"), async (c) => {
  const origin = getPublicOrigin(c.req.url, c.env.APP_URL?.trim());
  const ws = c.get("workspace")!;
  const user = c.get("user")!;

  const errorParam = c.req.query("error");
  if (errorParam) {
    const reason = c.req.query("error_description") || errorParam;
    await writeAuditLog(c.env.DB, {
      workspaceId: ws.workspaceId,
      userId: user.id,
      category: "OAUTH",
      level: "WARN",
      action: "INSTAGRAM_CALLBACK_DENIED",
      message: `Instagram authorization denied: ${reason}`,
    });
    return c.redirect(`${origin}/accounts?instagram=denied`);
  }

  const code = c.req.query("code");
  const rawState = c.req.query("state") ?? null;

  if (!c.env.SESSION_SECRET || !c.env.ENCRYPTION_KEY) {
    await writeAuditLog(c.env.DB, {
      workspaceId: ws.workspaceId,
      userId: user.id,
      category: "OAUTH",
      level: "ERROR",
      action: "INSTAGRAM_MISSING_SECRETS",
      message: "OAuth callback failed due to missing SESSION_SECRET or ENCRYPTION_KEY",
    });
    return c.redirect(`${origin}/accounts?instagram=missing_secrets`);
  }

  const verifiedState = await verifySignedOAuthState(
    rawState,
    c.env.SESSION_SECRET.trim()
  );
  if (
    !code ||
    !verifiedState ||
    verifiedState.workspaceId !== ws.workspaceId ||
    verifiedState.userId !== user.id
  ) {
    await writeAuditLog(c.env.DB, {
      workspaceId: ws.workspaceId,
      userId: user.id,
      category: "OAUTH",
      level: "WARN",
      action: "INSTAGRAM_INVALID_STATE",
      message: "OAuth callback rejected: missing code or invalid/expired state",
    });
    return c.redirect(`${origin}/accounts?instagram=invalid_state`);
  }

  try {
    const redirectUri = `${origin}/api/instagram/callback`;
    const isUnified = verifiedState.mode === "unified";

    let accessToken: string;
    let expiresAt: number | null;
    let profiles: InstagramUserInfo[];

    if (isUnified) {
      if (!c.env.FACEBOOK_APP_ID || !c.env.FACEBOOK_APP_SECRET) {
        return c.redirect(`${origin}/accounts?instagram=missing_secrets`);
      }
      const unifiedToken = await exchangeUnifiedCodeForToken(c.env, {
        appId: c.env.FACEBOOK_APP_ID.trim(),
        appSecret: c.env.FACEBOOK_APP_SECRET.trim(),
        redirectUri,
        code,
      });
      accessToken = unifiedToken.accessToken;
      expiresAt = unifiedToken.expiresIn
        ? Date.now() + unifiedToken.expiresIn * 1000
        : null;
      profiles = await getUnifiedAssignedInstagramAccounts(c.env, accessToken);
      if (profiles.length === 0) {
        await writeAuditLog(c.env.DB, {
          workspaceId: ws.workspaceId,
          userId: user.id,
          category: "OAUTH",
          level: "WARN",
          action: "UNIFIED_NO_IG_ACCOUNTS",
          message:
            "Unified login succeeded, but no Instagram Professional accounts were assigned/selected in Meta Business Portfolio.",
        });
        return c.redirect(`${origin}/accounts?instagram=no_accounts_assigned`);
      }
    } else {
      if (!c.env.INSTAGRAM_APP_ID || !c.env.INSTAGRAM_APP_SECRET) {
        return c.redirect(`${origin}/accounts?instagram=missing_secrets`);
      }
      const shortToken = await exchangeCodeForShortLivedToken({
        appId: c.env.INSTAGRAM_APP_ID.trim(),
        appSecret: c.env.INSTAGRAM_APP_SECRET.trim(),
        redirectUri,
        code,
      });
      const longToken = await exchangeForLongLivedToken(
        c.env,
        shortToken.accessToken,
        c.env.INSTAGRAM_APP_SECRET.trim()
      );
      accessToken = longToken.accessToken;
      expiresAt = Date.now() + longToken.expiresIn * 1000;
      profiles = [await getInstagramUserInfo(c.env, accessToken)];
    }

    const encrypted = await encryptSecret(
      accessToken,
      c.env.ENCRYPTION_KEY.trim()
    );
    const now = Date.now();
    const db = createDb(c.env.DB);
    let connectedCount = 0;

    for (const profile of profiles) {
      let webhookSubscribed = false;
      try {
        const subRes = await subscribeAccountWebhooks(
          c.env,
          profile.id,
          accessToken,
          isUnified ? "UNIFIED_LOGIN" : profile.account_type
        );
        webhookSubscribed = Boolean(subRes.success);
      } catch {
        webhookSubscribed = false;
      }

      const existing = await db
        .select({ id: instagramAccounts.id, workspaceId: instagramAccounts.workspaceId })
        .from(instagramAccounts)
        .where(eq(instagramAccounts.instagramId, profile.id))
        .limit(1);

      if (existing.length && existing[0].workspaceId !== ws.workspaceId) {
        continue;
      }

      const accountType = isUnified
        ? "UNIFIED_LOGIN"
        : profile.account_type ?? "IG_LOGIN";

      if (existing.length) {
        await db
          .update(instagramAccounts)
          .set({
            username: profile.username,
            name: profile.name ?? null,
            profilePictureUrl: profile.profile_picture_url ?? null,
            accountType,
            encryptedAccessToken: encrypted,
            tokenExpiresAt: expiresAt,
            tokenStatus: "VALID",
            webhookSubscribed,
            lastError: null,
            updatedAt: now,
          })
          .where(eq(instagramAccounts.id, existing[0].id));
      } else {
        await db.insert(instagramAccounts).values({
          id: randomId("ig"),
          workspaceId: ws.workspaceId,
          instagramId: profile.id,
          username: profile.username,
          name: profile.name ?? null,
          profilePictureUrl: profile.profile_picture_url ?? null,
          accountType,
          encryptedAccessToken: encrypted,
          tokenExpiresAt: expiresAt,
          tokenStatus: "VALID",
          webhookSubscribed,
          followVerificationSupported: true,
          connectedAt: now,
          updatedAt: now,
        });
      }

      connectedCount++;
      await writeAuditLog(c.env.DB, {
        workspaceId: ws.workspaceId,
        userId: user.id,
        category: "OAUTH",
        action: "INSTAGRAM_CONNECTED",
        message: `Connected Instagram account @${profile.username} (${accountType})`,
      });
    }

    if (connectedCount === 0) {
      return c.redirect(`${origin}/accounts?instagram=already_claimed`);
    }

    return c.redirect(`${origin}/accounts?instagram=connected`);
  } catch (err) {
    await writeAuditLog(c.env.DB, {
      workspaceId: ws.workspaceId,
      userId: user.id,
      category: "OAUTH",
      level: "ERROR",
      action: "INSTAGRAM_CONNECT_FAILED",
      message: err instanceof Error ? err.message : "OAuth callback failed",
    });
    return c.redirect(`${origin}/accounts?instagram=failed`);
  }
});

igRoutes.post("/accounts/:id/refresh", requireWorkspace, requireRole("ADMIN"), async (c) => {
  const ws = c.get("workspace")!;
  const accountId = c.req.param("id")!;
  const db = createDb(c.env.DB);

  if (!c.env.ENCRYPTION_KEY) {
    return c.json({ success: false, error: "ENCRYPTION_KEY secret missing" }, 500);
  }

  const rows = await db
    .select()
    .from(instagramAccounts)
    .where(
      and(
        eq(instagramAccounts.id, accountId),
        eq(instagramAccounts.workspaceId, ws.workspaceId)
      )
    )
    .limit(1);

  if (!rows.length) {
    return c.json({ success: false, error: "Account not found" }, 404);
  }
  const acc = rows[0];

  try {
    const plain = await decryptSecret(acc.encryptedAccessToken, c.env.ENCRYPTION_KEY);
    const refreshed = await refreshLongLivedToken(c.env, plain);
    const encrypted = await encryptSecret(refreshed.accessToken, c.env.ENCRYPTION_KEY);
    const now = Date.now();
    const expiresAt = now + refreshed.expiresIn * 1000;

    await db
      .update(instagramAccounts)
      .set({
        encryptedAccessToken: encrypted,
        tokenExpiresAt: expiresAt,
        tokenStatus: "VALID",
        lastError: null,
        updatedAt: now,
      })
      .where(eq(instagramAccounts.id, acc.id));

    await writeAuditLog(c.env.DB, {
      workspaceId: ws.workspaceId,
      category: "OAUTH",
      action: "TOKEN_REFRESHED_MANUAL",
      message: `Manually refreshed token for @${acc.username}`,
    });

    return c.json({ success: true, data: { tokenExpiresAt: expiresAt } });
  } catch (err) {
    return c.json(
      {
        success: false,
        error: redactSecrets(
          err instanceof Error ? err.message : "Failed to refresh token"
        ),
      },
      400
    );
  }
});

igRoutes.post("/accounts/:id/subscribe", requireWorkspace, requireRole("ADMIN"), async (c) => {
  const ws = c.get("workspace")!;
  const accountId = c.req.param("id")!;
  const db = createDb(c.env.DB);

  if (!c.env.ENCRYPTION_KEY) {
    return c.json({ success: false, error: "ENCRYPTION_KEY secret missing" }, 500);
  }

  const rows = await db
    .select()
    .from(instagramAccounts)
    .where(
      and(
        eq(instagramAccounts.id, accountId),
        eq(instagramAccounts.workspaceId, ws.workspaceId)
      )
    )
    .limit(1);

  if (!rows.length) {
    return c.json({ success: false, error: "Account not found" }, 404);
  }
  const acc = rows[0];

  try {
    const plain = await decryptSecret(acc.encryptedAccessToken, c.env.ENCRYPTION_KEY);
    const res = await subscribeAccountWebhooks(
      c.env,
      acc.instagramId,
      plain,
      acc.accountType
    );
    await db
      .update(instagramAccounts)
      .set({ webhookSubscribed: Boolean(res.success), updatedAt: Date.now() })
      .where(eq(instagramAccounts.id, acc.id));
    return c.json({ success: true, data: { webhookSubscribed: Boolean(res.success) } });
  } catch (err) {
    return c.json(
      {
        success: false,
        error: redactSecrets(
          err instanceof Error ? err.message : "Webhook subscription failed"
        ),
      },
      400
    );
  }
});

igRoutes.delete("/accounts/:id", requireWorkspace, requireRole("ADMIN"), async (c) => {
  const ws = c.get("workspace")!;
  const user = c.get("user")!;
  const accountId = c.req.param("id")!;
  const db = createDb(c.env.DB);

  const existing = await db
    .select({ id: instagramAccounts.id, username: instagramAccounts.username })
    .from(instagramAccounts)
    .where(
      and(
        eq(instagramAccounts.id, accountId),
        eq(instagramAccounts.workspaceId, ws.workspaceId)
      )
    )
    .limit(1);

  if (!existing.length) {
    return c.json({ success: false, error: "Account not found" }, 404);
  }

  await db.delete(instagramAccounts).where(eq(instagramAccounts.id, accountId));
  await writeAuditLog(c.env.DB, {
    workspaceId: ws.workspaceId,
    userId: user.id,
    category: "OAUTH",
    action: "INSTAGRAM_DISCONNECTED",
    message: `Disconnected Instagram account @${existing[0].username}`,
  });

  return c.json({ success: true });
});

igRoutes.get("/media", requireWorkspace, async (c) => {
  const ws = c.get("workspace")!;
  const db = createDb(c.env.DB);
  const accountId = c.req.query("accountId");
  const cursor = c.req.query("after");
  const forceRefresh = c.req.query("refresh") === "1";

  const accounts = await db
    .select()
    .from(instagramAccounts)
    .where(
      accountId
        ? and(
            eq(instagramAccounts.workspaceId, ws.workspaceId),
            eq(instagramAccounts.id, accountId)
          )
        : eq(instagramAccounts.workspaceId, ws.workspaceId)
    )
    .orderBy(desc(instagramAccounts.connectedAt))
    .limit(1);

  if (!accounts.length) {
    return c.json({
      success: true,
      data: { items: [], nextCursor: null, account: null },
    });
  }
  const acc = accounts[0];

  const cacheKey = `media:${acc.id}:${cursor ?? "first"}`;
  if (!forceRefresh) {
    const cached = await c.env.CACHE_KV.get(cacheKey, "json");
    if (cached) {
      return c.json({
        success: true,
        data: {
          ...(cached as { items: unknown[]; nextCursor?: string }),
          account: { id: acc.id, username: acc.username },
          cached: true,
        },
      });
    }
  }

  if (!c.env.ENCRYPTION_KEY) {
    return c.json({ success: false, error: "ENCRYPTION_KEY secret missing" }, 500);
  }

  const quota = await trackApiCall(c.env, ws.workspaceId);
  if (!quota.allowed) {
    return c.json(
      {
        success: false,
        error: "Daily API call safety limit reached; try again tomorrow or raise limit in Settings.",
      },
      429
    );
  }

  try {
    const plain = await decryptSecret(acc.encryptedAccessToken, c.env.ENCRYPTION_KEY);
    const media = await getInstagramMedia(
      c.env,
      plain,
      24,
      cursor ?? undefined,
      acc.instagramId,
      acc.accountType
    );

    await c.env.CACHE_KV.put(cacheKey, JSON.stringify(media), {
      expirationTtl: 300,
    });

    return c.json({
      success: true,
      data: {
        ...media,
        account: { id: acc.id, username: acc.username },
        cached: false,
      },
    });
  } catch (err) {
    return c.json(
      {
        success: false,
        error: redactSecrets(
          err instanceof Error ? err.message : "Failed to fetch Instagram media"
        ),
      },
      502
    );
  }
});

export default igRoutes;
