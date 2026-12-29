import { and, eq, gte, sql } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import {
  campaigns,
  createDb,
  instagramAccounts,
  linkClicks,
  messages,
  trackedLinks,
  webhookEvents,
} from "../../db";
import { isSafeExternalUrl } from "../../shared/validation";
import { writeAuditLog } from "../lib/audit";
import {
  randomId,
  sha256Hex,
  timingSafeEqualBytes,
  verifyWebhookHmac,
} from "../lib/crypto";
import { parseCommentEvents, parseMessagingEvents } from "../meta/webhook";
import { ingestCommentEvent, ingestMessagingEvent } from "../services/ingestion";
import type { AppVariables, WorkerEnv } from "../types";

const publicRoutes = new Hono<{ Bindings: WorkerEnv; Variables: AppVariables }>();

publicRoutes.get("/api/health", async (c) => {
  try {
    await c.env.DB.prepare("SELECT 1").first();
    return c.json({
      success: true,
      status: "ok",
      service: "crsie-autodm",
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    return c.json(
      {
        success: false,
        status: "degraded",
        error: err instanceof Error ? err.message : "Database unavailable",
      },
      503
    );
  }
});

// Meta Webhook Verification Challenge
publicRoutes.get("/api/webhook", (c) => {
  const mode = c.req.query("hub.mode");
  const token = c.req.query("hub.verify_token");
  const challenge = c.req.query("hub.challenge");

  if (
    mode === "subscribe" &&
    c.env.WEBHOOK_VERIFY_TOKEN &&
    token === c.env.WEBHOOK_VERIFY_TOKEN
  ) {
    return c.text(challenge ?? "", 200);
  }

  return c.json({ success: false, error: "Webhook verification failed" }, 403);
});

const webhookEnvelopeSchema = z.object({
  object: z.string().min(1).max(64),
  entry: z.array(z.record(z.string(), z.unknown())).max(100),
});

// Meta Webhook Event Ingestion
publicRoutes.post("/api/webhook", async (c) => {
  const rawBody = await c.req.text();
  if (rawBody.length > 256 * 1024) {
    return c.json({ success: false, error: "Payload too large" }, 413);
  }

  const signature = c.req.header("x-hub-signature-256") ?? null;
  const appSecret = (c.env.FACEBOOK_APP_SECRET || c.env.INSTAGRAM_APP_SECRET)?.trim();

  if (!appSecret) {
    return c.json(
      { success: false, error: "Webhook secret is not configured" },
      500
    );
  }

  const valid = await verifyWebhookHmac(rawBody, signature, appSecret);
  if (!valid) {
    await writeAuditLog(c.env.DB, {
      category: "SECURITY",
      level: "WARN",
      action: "WEBHOOK_INVALID_SIGNATURE",
      message: "Rejected incoming webhook with invalid X-Hub-Signature-256",
    });
    return c.json({ success: false, error: "Invalid signature" }, 401);
  }

  let payload: unknown;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return c.json({ success: false, error: "Invalid JSON payload" }, 400);
  }

  const envelope = webhookEnvelopeSchema.safeParse(payload);
  if (!envelope.success) {
    return c.json({ success: false, error: "Invalid webhook schema" }, 400);
  }

  const db = createDb(c.env.DB);
  const now = Date.now();
  const eventHash = await sha256Hex(rawBody);

  // Replay protection: ignore identical signed webhook payload already processed within 24h
  const recentDup = await db
    .select({ id: webhookEvents.id })
    .from(webhookEvents)
    .where(
      and(
        eq(webhookEvents.eventHash, eventHash),
        eq(webhookEvents.status, "PROCESSED"),
        gte(webhookEvents.createdAt, now - 24 * 60 * 60 * 1000)
      )
    )
    .limit(1);

  if (recentDup.length) {
    return c.json({
      success: true,
      deduplicated: true,
      commentsProcessed: 0,
      messagesProcessed: 0,
    });
  }

  const webhookId = randomId("whk");
  const objectType = envelope.data.object;

  await db.insert(webhookEvents).values({
    id: webhookId,
    objectType,
    eventHash,
    payloadJson: rawBody,
    status: "PENDING",
    createdAt: now,
  });

  try {
    const commentEvents = parseCommentEvents(payload);
    const messagingEvents = parseMessagingEvents(payload);
    let resolvedWorkspaceId: string | null = null;

    for (const evt of commentEvents) {
      if (!resolvedWorkspaceId) {
        const acc = await db
          .select({ workspaceId: instagramAccounts.workspaceId })
          .from(instagramAccounts)
          .where(eq(instagramAccounts.instagramId, evt.instagramAccountId))
          .limit(1);
        resolvedWorkspaceId = acc[0]?.workspaceId ?? null;
      }
      await ingestCommentEvent(c.env, evt, "WEBHOOK");
    }

    for (const evt of messagingEvents) {
      if (!resolvedWorkspaceId) {
        const acc = await db
          .select({ workspaceId: instagramAccounts.workspaceId })
          .from(instagramAccounts)
          .where(eq(instagramAccounts.instagramId, evt.instagramAccountId))
          .limit(1);
        resolvedWorkspaceId = acc[0]?.workspaceId ?? null;
      }
      await ingestMessagingEvent(c.env, evt);
    }

    await db
      .update(webhookEvents)
      .set({
        workspaceId: resolvedWorkspaceId,
        status: "PROCESSED",
        processedAt: Date.now(),
      })
      .where(eq(webhookEvents.id, webhookId));

    return c.json({
      success: true,
      commentsProcessed: commentEvents.length,
      messagesProcessed: messagingEvents.length,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Webhook processing error";
    await db
      .update(webhookEvents)
      .set({
        status: "FAILED",
        errorMessage: message,
        processedAt: Date.now(),
      })
      .where(eq(webhookEvents.id, webhookId));

    return c.json({ success: false, error: "Webhook processing failed" }, 500);
  }
});

// Tracked Link Redirect (/r/:slug)
publicRoutes.get("/r/:slug", async (c) => {
  const slug = c.req.param("slug")!;
  const db = createDb(c.env.DB);

  const rows = await db
    .select()
    .from(trackedLinks)
    .where(eq(trackedLinks.slug, slug))
    .limit(1);

  if (!rows.length) {
    return c.redirect("/", 302);
  }
  const link = rows[0];

  if (!isSafeExternalUrl(link.destinationUrl)) {
    return c.redirect("/", 302);
  }
  const parsedUrl = new URL(link.destinationUrl);

  const clientIp = c.req.header("cf-connecting-ip") ?? c.req.header("x-forwarded-for") ?? "";
  const ipHash = clientIp ? await sha256Hex(clientIp) : null;

  await Promise.all([
    db.insert(linkClicks).values({
      id: randomId("clk"),
      workspaceId: link.workspaceId,
      trackedLinkId: link.id,
      campaignId: link.campaignId,
      ipHash,
      userAgent: c.req.header("user-agent")?.slice(0, 250) ?? null,
      referrer: c.req.header("referer")?.slice(0, 250) ?? null,
      createdAt: Date.now(),
    }),
    db
      .update(trackedLinks)
      .set({
        clickCount: sql`${trackedLinks.clickCount} + 1`,
        updatedAt: Date.now(),
      })
      .where(eq(trackedLinks.id, link.id)),
  ]);

  return c.redirect(parsedUrl.toString(), 302);
});

// Public Shareable Client Report
publicRoutes.get("/api/public/reports/:shareSlug", async (c) => {
  const shareSlug = c.req.param("shareSlug")!;
  const db = createDb(c.env.DB);

  const rows = await db
    .select({
      campaign: campaigns,
      accountUsername: instagramAccounts.username,
    })
    .from(campaigns)
    .innerJoin(
      instagramAccounts,
      eq(campaigns.instagramAccountId, instagramAccounts.id)
    )
    .where(
      and(
        eq(campaigns.reportShareSlug, shareSlug),
        eq(campaigns.reportShareEnabled, true)
      )
    )
    .limit(1);

  if (!rows.length) {
    return c.json({ success: false, error: "Report not found" }, 404);
  }

  const { campaign, accountUsername } = rows[0];
  const [sentRows, clickRows] = await Promise.all([
    db
      .select({ count: sql<number>`count(*)` })
      .from(messages)
      .where(and(eq(messages.campaignId, campaign.id), eq(messages.status, "SENT"))),
    db
      .select({ count: sql<number>`count(*)` })
      .from(linkClicks)
      .where(eq(linkClicks.campaignId, campaign.id)),
  ]);

  const sent = Number(sentRows[0]?.count ?? 0);
  const clicks = Number(clickRows[0]?.count ?? 0);

  return c.json({
    success: true,
    data: {
      name: campaign.name,
      goal: campaign.goal,
      status: campaign.status,
      accountUsername,
      keywords: JSON.parse(campaign.keywordsJson) as string[],
      sent,
      clicks,
      ctr: sent > 0 ? Number(((clicks / sent) * 100).toFixed(1)) : 0,
      updatedAt: campaign.updatedAt,
    },
  });
});

// Meta Automated Data Deletion Callback (signed_request)
publicRoutes.post("/api/meta/data-deletion", async (c) => {
  const appSecret = c.env.FACEBOOK_APP_SECRET?.trim();
  if (!appSecret) {
    return c.json({ error: "App secret not configured" }, 500);
  }

  const form = await c.req.parseBody().catch(() => null);
  const signedRequest =
    form && typeof form.signed_request === "string" ? form.signed_request : null;
  if (!signedRequest || !signedRequest.includes(".")) {
    return c.json({ error: "Invalid signed_request" }, 400);
  }

  const [encodedSig, encodedPayload] = signedRequest.split(".", 2);
  const decodeBase64Url = (val: string) => {
    const padded = val.replace(/-/g, "+").replace(/_/g, "/");
    const pad = (4 - (padded.length % 4)) % 4;
    const bin = atob(padded + "=".repeat(pad));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  };

  const sigBytes = decodeBase64Url(encodedSig);
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(appSecret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const expectedSig = new Uint8Array(
    await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(encodedPayload))
  );

  if (!timingSafeEqualBytes(sigBytes, expectedSig)) {
    return c.json({ error: "Invalid signature" }, 403);
  }

  let igUserId: string | null;
  try {
    const parsed = JSON.parse(
      new TextDecoder().decode(decodeBase64Url(encodedPayload))
    ) as { user_id?: string | number };
    igUserId = parsed.user_id ? String(parsed.user_id) : null;
  } catch {
    return c.json({ error: "Malformed payload" }, 400);
  }

  const confirmationCode = randomId("del");
  if (igUserId) {
    const db = createDb(c.env.DB);
    await db
      .delete(instagramAccounts)
      .where(eq(instagramAccounts.instagramId, igUserId));
    await writeAuditLog(c.env.DB, {
      category: "SECURITY",
      action: "META_DATA_DELETION",
      message: `Processed Meta data deletion callback (${confirmationCode})`,
    });
  }

  const origin = (c.env.APP_URL?.trim() || new URL(c.req.url).origin).replace(/\/$/, "");
  return c.json({
    url: `${origin}/data-deletion?code=${confirmationCode}`,
    confirmation_code: confirmationCode,
  });
});

export default publicRoutes;
