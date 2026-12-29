import { and, eq, or } from "drizzle-orm";
import {
  campaigns,
  comments,
  contacts,
  conversations,
  createDb,
  instagramAccounts,
  messages,
} from "../../db";
import { matchKeywords } from "../../shared/keyword-matcher";
import type { MatchMode, QueueJobPayload } from "../../shared/types";
import { writeAuditLog } from "../lib/audit";
import { randomId } from "../lib/crypto";
import type { WebhookCommentEvent, WebhookMessagingEvent } from "../meta/webhook";
import type { WorkerEnv } from "../types";

export async function upsertContactAndConversation(
  d1: D1Database,
  params: {
    workspaceId: string;
    instagramAccountDbId: string;
    igsid: string;
    username?: string;
    isInboundDm?: boolean;
    messagePreview?: string;
    timestampMs: number;
  }
): Promise<{ contactId: string; conversationId: string }> {
  const db = createDb(d1);
  const now = Date.now();
  const windowExpiresAt = params.isInboundDm
    ? params.timestampMs + 24 * 60 * 60 * 1000
    : null;

  const existingContact = await db
    .select({ id: contacts.id, lastInboundDmAt: contacts.lastInboundDmAt })
    .from(contacts)
    .where(
      and(
        eq(contacts.instagramAccountId, params.instagramAccountDbId),
        eq(contacts.igsid, params.igsid)
      )
    )
    .limit(1);

  let contactId: string;
  if (existingContact.length) {
    contactId = existingContact[0].id;
    await db
      .update(contacts)
      .set({
        ...(params.username ? { username: params.username } : {}),
        lastInteractionAt: params.timestampMs,
        ...(params.isInboundDm ? { lastInboundDmAt: params.timestampMs } : {}),
        updatedAt: now,
      })
      .where(eq(contacts.id, contactId));
  } else {
    contactId = randomId("cnt");
    await d1
      .prepare(
        `INSERT INTO contacts (id, workspace_id, instagram_account_id, igsid, username, last_interaction_at, last_inbound_dm_at, tags_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, '[]', ?, ?)
         ON CONFLICT(instagram_account_id, igsid) DO UPDATE SET
           username = COALESCE(excluded.username, contacts.username),
           last_interaction_at = excluded.last_interaction_at,
           last_inbound_dm_at = COALESCE(excluded.last_inbound_dm_at, contacts.last_inbound_dm_at),
           updated_at = excluded.updated_at`
      )
      .bind(
        contactId,
        params.workspaceId,
        params.instagramAccountDbId,
        params.igsid,
        params.username ?? null,
        params.timestampMs,
        params.isInboundDm ? params.timestampMs : null,
        now,
        now
      )
      .run();

    const fetched = await db
      .select({ id: contacts.id })
      .from(contacts)
      .where(
        and(
          eq(contacts.instagramAccountId, params.instagramAccountDbId),
          eq(contacts.igsid, params.igsid)
        )
      )
      .limit(1);
    contactId = fetched[0]?.id ?? contactId;
  }

  const existingConv = await db
    .select({ id: conversations.id, windowExpiresAt: conversations.windowExpiresAt })
    .from(conversations)
    .where(
      and(
        eq(conversations.instagramAccountId, params.instagramAccountDbId),
        eq(conversations.contactId, contactId)
      )
    )
    .limit(1);

  let conversationId: string;
  if (existingConv.length) {
    conversationId = existingConv[0].id;
    await db
      .update(conversations)
      .set({
        ...(params.messagePreview
          ? { lastMessagePreview: params.messagePreview.slice(0, 160) }
          : {}),
        lastMessageAt: params.timestampMs,
        ...(windowExpiresAt ? { windowExpiresAt } : {}),
        ...(params.isInboundDm ? { unreadCount: 1 } : {}),
        updatedAt: now,
      })
      .where(eq(conversations.id, conversationId));
  } else {
    conversationId = randomId("cnv");
    await d1
      .prepare(
        `INSERT INTO conversations (id, workspace_id, instagram_account_id, contact_id, last_message_preview, last_message_at, window_expires_at, unread_count, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'OPEN', ?, ?)
         ON CONFLICT(instagram_account_id, contact_id) DO UPDATE SET
           last_message_preview = COALESCE(excluded.last_message_preview, conversations.last_message_preview),
           last_message_at = excluded.last_message_at,
           window_expires_at = COALESCE(excluded.window_expires_at, conversations.window_expires_at),
           updated_at = excluded.updated_at`
      )
      .bind(
        conversationId,
        params.workspaceId,
        params.instagramAccountDbId,
        contactId,
        params.messagePreview ? params.messagePreview.slice(0, 160) : null,
        params.timestampMs,
        windowExpiresAt,
        params.isInboundDm ? 1 : 0,
        now,
        now
      )
      .run();

    const fetched = await db
      .select({ id: conversations.id })
      .from(conversations)
      .where(
        and(
          eq(conversations.instagramAccountId, params.instagramAccountDbId),
          eq(conversations.contactId, contactId)
        )
      )
      .limit(1);
    conversationId = fetched[0]?.id ?? conversationId;
  }

  return { contactId, conversationId };
}

/**
 * Atomically deduplicates a comment and enqueues matching campaign workflows.
 * Safe against duplicate webhooks and cron polling overlaps.
 */
export async function ingestCommentEvent(
  env: WorkerEnv,
  event: WebhookCommentEvent,
  source: "WEBHOOK" | "POLL" = "WEBHOOK"
): Promise<{ accepted: boolean; enqueuedCount: number }> {
  const db = createDb(env.DB);
  const now = Date.now();

  const accountRows = await db
    .select({
      id: instagramAccounts.id,
      workspaceId: instagramAccounts.workspaceId,
      instagramId: instagramAccounts.instagramId,
    })
    .from(instagramAccounts)
    .where(eq(instagramAccounts.instagramId, event.instagramAccountId))
    .limit(1);

  if (!accountRows.length) {
    return { accepted: false, enqueuedCount: 0 };
  }
  const account = accountRows[0];

  // Upsert contact & conversation first so we have contactId
  const { contactId, conversationId } = await upsertContactAndConversation(env.DB, {
    workspaceId: account.workspaceId,
    instagramAccountDbId: account.id,
    igsid: event.commenterIgsid,
    username: event.commenterUsername,
    isInboundDm: false,
    messagePreview: `Comment: ${event.commentText}`,
    timestampMs: event.timestampMs,
  });

  // Atomic comment insert — rejects duplicates immediately at DB constraint level
  const commentRowId = randomId("cmt");
  const insertCommentRes = await env.DB.prepare(
    `INSERT INTO comments (
       id, workspace_id, instagram_account_id, contact_id, comment_id,
       media_id, commenter_igsid, commenter_username, comment_text,
       source, commented_at, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(instagram_account_id, comment_id) DO NOTHING`
  )
    .bind(
      commentRowId,
      account.workspaceId,
      account.id,
      contactId,
      event.commentId,
      event.mediaId,
      event.commenterIgsid,
      event.commenterUsername ?? null,
      event.commentText,
      source,
      event.timestampMs,
      now
    )
    .run();

  if (!insertCommentRes.meta.changes || insertCommentRes.meta.changes < 1) {
    return { accepted: false, enqueuedCount: 0 };
  }

  // Find active campaigns on this account for this post or ALL_POSTS
  const candidateCampaigns = await db
    .select()
    .from(campaigns)
    .where(
      and(
        eq(campaigns.workspaceId, account.workspaceId),
        eq(campaigns.instagramAccountId, account.id),
        eq(campaigns.status, "ACTIVE"),
        or(eq(campaigns.postId, event.mediaId), eq(campaigns.triggerType, "ALL_POSTS"))
      )
    );

  let enqueuedCount = 0;

  for (const campaign of candidateCampaigns) {
    let keywords: string[];
    try {
      keywords = JSON.parse(campaign.keywordsJson) as string[];
    } catch {
      keywords = [];
    }

    const match = matchKeywords(event.commentText, keywords, {
      matchMode: (campaign.matchMode as MatchMode) ?? "EXACT",
      caseSensitive: campaign.caseSensitive,
    });

    if (!match.matched) continue;

    // Update comment with first matched campaign/keyword
    if (enqueuedCount === 0) {
      await db
        .update(comments)
        .set({
          campaignId: campaign.id,
          matchedKeyword: match.matchedKeyword,
        })
        .where(eq(comments.id, commentRowId));
    }

    const jobId = randomId("job");
    const idempotencyKey = `comment:${account.id}:${event.commentId}:campaign:${campaign.id}`;

    const jobPayload: QueueJobPayload = {
      jobId,
      workspaceId: account.workspaceId,
      instagramAccountId: account.id,
      campaignId: campaign.id,
      commentId: event.commentId,
      jobType: "COMMENT_WORKFLOW",
      contactId,
      commenterIgsid: event.commenterIgsid,
      commenterUsername: event.commenterUsername,
      commentText: event.commentText,
      matchedKeyword: match.matchedKeyword ?? undefined,
      conversationId,
    };

    const insertJobRes = await env.DB.prepare(
      `INSERT INTO delivery_jobs (
         id, workspace_id, instagram_account_id, campaign_id, contact_id,
         comment_id, idempotency_key, job_type, payload_json, status,
         attempts, max_attempts, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, 'COMMENT_WORKFLOW', ?, 'PENDING', 0, 3, ?, ?)
       ON CONFLICT(idempotency_key) DO NOTHING`
    )
      .bind(
        jobId,
        account.workspaceId,
        account.id,
        campaign.id,
        contactId,
        event.commentId,
        idempotencyKey,
        JSON.stringify(jobPayload),
        now,
        now
      )
      .run();

    if (insertJobRes.meta.changes && insertJobRes.meta.changes > 0) {
      await env.DM_QUEUE.send(jobPayload);
      enqueuedCount++;
      // Meta allows only 1 private reply per comment; trigger the first matching campaign
      break;
    }
  }

  return { accepted: true, enqueuedCount };
}

/**
 * Records an inbound Instagram DM / quick-reply / postback and opens the 24-hour window.
 */
export async function ingestMessagingEvent(
  env: WorkerEnv,
  event: WebhookMessagingEvent
): Promise<void> {
  const db = createDb(env.DB);
  const now = Date.now();

  const accountRows = await db
    .select({
      id: instagramAccounts.id,
      workspaceId: instagramAccounts.workspaceId,
    })
    .from(instagramAccounts)
    .where(eq(instagramAccounts.instagramId, event.instagramAccountId))
    .limit(1);

  if (!accountRows.length) return;
  const account = accountRows[0];

  const previewText =
    event.text || event.quickReplyPayload || event.postbackPayload || "(attachment)";

  const { conversationId } = await upsertContactAndConversation(env.DB, {
    workspaceId: account.workspaceId,
    instagramAccountDbId: account.id,
    igsid: event.senderIgsid,
    isInboundDm: true,
    messagePreview: previewText,
    timestampMs: event.timestampMs,
  });

  await env.DB.prepare(
    `INSERT INTO messages (
       id, workspace_id, instagram_account_id, conversation_id,
       ig_message_id, direction, message_type, body, payload_json,
       status, sent_at, created_at
     ) VALUES (?, ?, ?, ?, ?, 'INBOUND', ?, ?, ?, 'DELIVERED', ?, ?)
     ON CONFLICT(instagram_account_id, ig_message_id) WHERE ig_message_id IS NOT NULL DO NOTHING`
  )
    .bind(
      randomId("msg"),
      account.workspaceId,
      account.id,
      conversationId,
      event.messageId ?? null,
      event.quickReplyPayload ? "QUICK_REPLY" : "DM",
      previewText,
      JSON.stringify({
        quickReplyPayload: event.quickReplyPayload ?? null,
        postbackPayload: event.postbackPayload ?? null,
      }),
      event.timestampMs,
      now
    )
    .run();

  await writeAuditLog(env.DB, {
    workspaceId: account.workspaceId,
    category: "WEBHOOK",
    action: "INBOUND_DM_RECEIVED",
    message: `Inbound DM received in conversation ${conversationId}`,
  });

  // Reference messages table import so TypeScript keeps schema aligned
  void messages;
}
