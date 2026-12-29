import { and, eq } from "drizzle-orm";
import {
  campaigns,
  comments,
  contacts,
  conversations,
  createDb,
  deliveryJobs,
  instagramAccounts,
  messages,
  trackedLinks,
  workflowEdges,
  workflowNodes,
} from "../../db";
import { renderMessageWithTracking } from "../../shared/message-renderer";
import type {
  ButtonItem,
  QueueJobPayload,
  QuickReplyItem,
  WorkflowNodeConfig,
  WorkflowNodeType,
} from "../../shared/types";
import { writeAuditLog } from "../lib/audit";
import { decryptSecret, randomId, redactSecrets } from "../lib/crypto";
import { releaseDmQuota, reserveDmQuota } from "../lib/rate-limiter";
import {
  AmbiguousMetaResponseError,
  checkUserFollowsBusiness,
  RateLimitError,
  sendDirectMessage,
  sendPrivateReply,
  sendPublicCommentReply,
  TokenExpiredError,
} from "../meta/client";
import type { WorkerEnv } from "../types";

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_QUEUE_DELAY_SECONDS = 12 * 60 * 60; // 12h safe under 24h queue retention

export class RetryableJobError extends Error {
  constructor(message: string, public readonly delaySeconds: number) {
    super(message);
    this.name = "RetryableJobError";
  }
}

export async function executeDeliveryJob(
  env: WorkerEnv,
  payload: QueueJobPayload
): Promise<void> {
  const db = createDb(env.DB);
  const now = Date.now();

  const jobRows = await db
    .select()
    .from(deliveryJobs)
    .where(eq(deliveryJobs.id, payload.jobId))
    .limit(1);

  if (!jobRows.length) return;
  const job = jobRows[0];

  // Idempotency guard: never re-run completed, skipped, or ambiguous-response jobs automatically
  if (
    job.status === "COMPLETED" ||
    job.status === "SKIPPED_QUOTA" ||
    job.status === "SKIPPED_WINDOW" ||
    job.ambiguousResponse
  ) {
    return;
  }

  await db
    .update(deliveryJobs)
    .set({
      status: "PROCESSING",
      attempts: job.attempts + 1,
      updatedAt: now,
    })
    .where(eq(deliveryJobs.id, job.id));

  const accountRows = await db
    .select()
    .from(instagramAccounts)
    .where(eq(instagramAccounts.id, payload.instagramAccountId))
    .limit(1);

  if (!accountRows.length) {
    await markJobFailed(env, job.id, "Instagram account no longer connected", false);
    return;
  }
  const account = accountRows[0];

  if (!env.ENCRYPTION_KEY) {
    await markJobFailed(env, job.id, "ENCRYPTION_KEY secret is not configured", false);
    return;
  }

  let accessToken: string;
  try {
    accessToken = await decryptSecret(account.encryptedAccessToken, env.ENCRYPTION_KEY);
  } catch {
    await markJobFailed(env, job.id, "Failed to decrypt Instagram access token", false);
    return;
  }

  // Handle direct outbound DM from Inbox
  if (payload.jobType === "OUTBOUND_DM") {
    await executeOutboundInboxDm(env, payload, account, accessToken);
    return;
  }

  if (!payload.campaignId || !payload.commentId) {
    await markJobFailed(env, job.id, "Missing campaignId or commentId", false);
    return;
  }

  // Enforce Meta 7-day private reply window on comment workflows
  const commentRows = await db
    .select()
    .from(comments)
    .where(
      and(
        eq(comments.instagramAccountId, account.id),
        eq(comments.commentId, payload.commentId)
      )
    )
    .limit(1);

  const commentRow = commentRows[0];
  if (commentRow && now - commentRow.commentedAt > SEVEN_DAYS_MS) {
    await db
      .update(deliveryJobs)
      .set({
        status: "SKIPPED_WINDOW",
        lastError: "Comment is older than Meta's 7-day private reply window",
        updatedAt: now,
      })
      .where(eq(deliveryJobs.id, job.id));
    return;
  }

  const campaignRows = await db
    .select()
    .from(campaigns)
    .where(eq(campaigns.id, payload.campaignId))
    .limit(1);

  if (!campaignRows.length || campaignRows[0].status !== "ACTIVE") {
    await db
      .update(deliveryJobs)
      .set({
        status: "COMPLETED",
        lastError: "Campaign paused or deleted before execution",
        updatedAt: now,
      })
      .where(eq(deliveryJobs.id, job.id));
    return;
  }
  const campaign = campaignRows[0];

  // Load graph nodes & edges
  const [nodes, edges, links] = await Promise.all([
    db
      .select()
      .from(workflowNodes)
      .where(eq(workflowNodes.campaignId, campaign.id)),
    db
      .select()
      .from(workflowEdges)
      .where(eq(workflowEdges.campaignId, campaign.id)),
    db
      .select()
      .from(trackedLinks)
      .where(eq(trackedLinks.campaignId, campaign.id)),
  ]);

  // If no custom graph nodes exist, synthesize linear steps from campaign fields
  if (nodes.length === 0) {
    await executeSimpleCampaignFallback(env, {
      jobId: job.id,
      campaign,
      account,
      accessToken,
      payload,
      links,
    });
    return;
  }

  const nodeMap = new Map(nodes.map((n) => [n.nodeKey, n]));
  const startNode =
    (payload.nextNodeKey ? nodeMap.get(payload.nextNodeKey) : undefined) ??
    nodes.find((n) => n.nodeType === "TRIGGER") ??
    nodes[0];

  let current: typeof startNode | undefined = startNode;
  let stepsExecuted = 0;
  const visitedNodeKeys = new Set<string>();
  let privateReplyUsed = payload.jobType === "WORKFLOW_STEP";

  while (current && stepsExecuted < 25) {
    if (visitedNodeKeys.has(current.nodeKey)) {
      await writeAuditLog(env.DB, {
        workspaceId: campaign.workspaceId,
        category: "DELIVERY",
        level: "WARN",
        action: "WORKFLOW_CYCLE_DETECTED",
        message: `Halted cyclic workflow loop at node "${current.nodeKey}" in campaign "${campaign.name}"`,
      });
      break;
    }
    visitedNodeKeys.add(current.nodeKey);
    stepsExecuted++;
    const config = safeParseConfig(current.configJson);
    const nodeType = current.nodeType as WorkflowNodeType;
    let chosenHandle = "default";

    if (nodeType === "TRIGGER") {
      // Already matched at ingestion
    } else if (nodeType === "PUBLIC_REPLY") {
      let templates = config.replyTemplates?.filter((t) => t.trim()) ?? [];
      if (templates.length === 0 && campaign.publicReplyEnabled) {
        try {
          const fallbackTemplates = JSON.parse(
            campaign.publicReplyTemplatesJson
          ) as string[];
          templates = fallbackTemplates.filter((t) => t.trim());
        } catch {
          templates = [];
        }
      }
      if (templates.length > 0 && commentRow?.publicReplyStatus !== "SENT") {
        const picked = templates[Math.floor(Math.random() * templates.length)];
        const replyText = renderMessageWithTracking({
          message: picked,
          commenterUsername: payload.commenterUsername,
          trackedLinks: links,
          baseUrl: env.APP_URL || "http://127.0.0.1:8787",
        });
        try {
          const replyRes = await sendPublicCommentReply(env, {
            accessToken,
            accountType: account.accountType,
            commentId: payload.commentId,
            message: replyText,
          });
          await db
            .update(comments)
            .set({ publicReplyStatus: "SENT", publicReplyId: replyRes.id })
            .where(
              and(
                eq(comments.instagramAccountId, account.id),
                eq(comments.commentId, payload.commentId)
              )
            );
        } catch (err) {
          await db
            .update(comments)
            .set({ publicReplyStatus: "FAILED" })
            .where(
              and(
                eq(comments.instagramAccountId, account.id),
                eq(comments.commentId, payload.commentId)
              )
            );
          await writeAuditLog(env.DB, {
            workspaceId: campaign.workspaceId,
            category: "DELIVERY",
            level: "WARN",
            action: "PUBLIC_REPLY_FAILED",
            message: `Public comment reply failed: ${err instanceof Error ? err.message : "unknown"}`,
          });
        }
      }
    } else if (nodeType === "FOLLOW_CHECK") {
      if (!account.followVerificationSupported || !payload.commenterIgsid) {
        // Auto-disabled or unavailable -> continue gracefully
        chosenHandle = "following";
      } else {
        const followCheck = await checkUserFollowsBusiness(env, {
          accessToken,
          accountType: account.accountType,
          igsid: payload.commenterIgsid,
        });

        if (!followCheck.supported) {
          // Automatically disable unsupported follow verification on this account
          await db
            .update(instagramAccounts)
            .set({ followVerificationSupported: false, updatedAt: Date.now() })
            .where(eq(instagramAccounts.id, account.id));
          await writeAuditLog(env.DB, {
            workspaceId: campaign.workspaceId,
            category: "SECURITY",
            level: "WARN",
            action: "FOLLOW_VERIFICATION_AUTO_DISABLED",
            message: `Disabled follow verification for @${account.username}: ${followCheck.reason}`,
          });
          chosenHandle = "following";
        } else {
          if (payload.contactId) {
            await db
              .update(contacts)
              .set({
                isFollower: followCheck.isFollower,
                followCheckedAt: Date.now(),
                updatedAt: Date.now(),
              })
              .where(eq(contacts.id, payload.contactId));
          }
          chosenHandle = followCheck.isFollower ? "following" : "not_following";

          if (!followCheck.isFollower && config.followPromptText) {
            const outcome = await sendWorkflowDm(env, {
              jobId: job.id,
              campaign,
              account,
              accessToken,
              payload,
              text: config.followPromptText,
              links,
              usePrivateReply: !privateReplyUsed,
            });
            if (outcome === "HALTED") return;
            privateReplyUsed = true;
          }
        }
      }
    } else if (nodeType === "CONDITION") {
      if (config.conditionField === "IS_FOLLOWER" && payload.contactId) {
        const cRows = await db
          .select({ isFollower: contacts.isFollower })
          .from(contacts)
          .where(eq(contacts.id, payload.contactId))
          .limit(1);
        chosenHandle = cRows[0]?.isFollower ? "true" : "false";
      } else if (config.conditionField === "HAS_24H_WINDOW" && payload.contactId) {
        const cRows = await db
          .select({ lastInboundDmAt: contacts.lastInboundDmAt })
          .from(contacts)
          .where(eq(contacts.id, payload.contactId))
          .limit(1);
        const within24h =
          cRows[0]?.lastInboundDmAt != null &&
          Date.now() - cRows[0].lastInboundDmAt < 24 * 60 * 60 * 1000;
        chosenHandle = within24h ? "true" : "false";
      } else {
        const needle = (config.conditionValue ?? "").toLowerCase();
        const text = (payload.commentText ?? "").toLowerCase();
        chosenHandle = needle && text.includes(needle) ? "true" : "false";
      }
    } else if (nodeType === "DELAY") {
      const delaySec = Math.max(5, Math.min(config.delaySeconds ?? 60, 86_400));
      const nextEdge =
        edges.find((e) => e.sourceNodeKey === current!.nodeKey && e.sourceHandle === "default") ??
        edges.find((e) => e.sourceNodeKey === current!.nodeKey);

      if (nextEdge) {
        const nextJobId = randomId("job");
        const nextPayload: QueueJobPayload = {
          ...payload,
          jobId: nextJobId,
          jobType: "WORKFLOW_STEP",
          nextNodeKey: nextEdge.targetNodeKey,
        };
        const nextRunAt = Date.now() + delaySec * 1000;

        await db.insert(deliveryJobs).values({
          id: nextJobId,
          workspaceId: campaign.workspaceId,
          instagramAccountId: account.id,
          campaignId: campaign.id,
          contactId: payload.contactId ?? null,
          commentId: payload.commentId,
          idempotencyKey: `step:${job.id}:${current.nodeKey}:${nextEdge.targetNodeKey}`,
          jobType: "WORKFLOW_STEP",
          payloadJson: JSON.stringify(nextPayload),
          status: "PENDING",
          attempts: 0,
          maxAttempts: 3,
          nextRunAt,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        });

        if (delaySec <= MAX_QUEUE_DELAY_SECONDS) {
          await env.DM_QUEUE.send(nextPayload, { delaySeconds: delaySec });
        }
        await markJobCompleted(env, job.id);
        return;
      }
    } else if (
      nodeType === "MESSAGE" ||
      nodeType === "BUTTONS" ||
      nodeType === "LINK_DELIVERY"
    ) {
      const messageText = config.text || campaign.dmMessage;
      const baseUrl = env.APP_URL || "http://127.0.0.1:8787";
      const resolvedButtons = resolveButtons(config.buttons, links, baseUrl);

      const outcome = await sendWorkflowDm(env, {
        jobId: job.id,
        campaign,
        account,
        accessToken,
        payload,
        text: messageText,
        links,
        quickReplies: config.quickReplies,
        buttons: resolvedButtons,
        usePrivateReply: !privateReplyUsed,
      });
      if (outcome === "HALTED") return;
      privateReplyUsed = true;
    } else if (nodeType === "END") {
      break;
    }

    const outgoing =
      edges.find(
        (e) => e.sourceNodeKey === current!.nodeKey && e.sourceHandle === chosenHandle
      ) ?? edges.find((e) => e.sourceNodeKey === current!.nodeKey);

    current = outgoing ? nodeMap.get(outgoing.targetNodeKey) : undefined;
  }

  await markJobCompleted(env, job.id);
}

async function executeSimpleCampaignFallback(
  env: WorkerEnv,
  params: {
    jobId: string;
    campaign: typeof campaigns.$inferSelect;
    account: typeof instagramAccounts.$inferSelect;
    accessToken: string;
    payload: QueueJobPayload;
    links: Array<typeof trackedLinks.$inferSelect>;
  }
) {
  const outcome = await sendWorkflowDm(env, {
    jobId: params.jobId,
    campaign: params.campaign,
    account: params.account,
    accessToken: params.accessToken,
    payload: params.payload,
    text: params.campaign.dmMessage,
    links: params.links,
    usePrivateReply: true,
  });
  if (outcome !== "HALTED") {
    await markJobCompleted(env, params.jobId);
  }
}

async function executeOutboundInboxDm(
  env: WorkerEnv,
  payload: QueueJobPayload,
  account: typeof instagramAccounts.$inferSelect,
  accessToken: string
) {
  const db = createDb(env.DB);
  if (!payload.conversationId || !payload.commenterIgsid || !payload.messageBody) {
    await markJobFailed(env, payload.jobId, "Missing outbound DM target fields", false);
    return;
  }

  const convRows = await db
    .select()
    .from(conversations)
    .where(eq(conversations.id, payload.conversationId))
    .limit(1);

  const conv = convRows[0];
  if (!conv?.windowExpiresAt || Date.now() > conv.windowExpiresAt) {
    await db
      .update(deliveryJobs)
      .set({
        status: "SKIPPED_WINDOW",
        lastError: "24-hour Instagram messaging window is closed for this conversation",
        updatedAt: Date.now(),
      })
      .where(eq(deliveryJobs.id, payload.jobId));
    return;
  }

  const quota = await reserveDmQuota(env, payload.workspaceId, account.id);
  if (!quota.allowed) {
    await db
      .update(deliveryJobs)
      .set({
        status: "SKIPPED_QUOTA",
        lastError: `Safety limit reached (${quota.reason})`,
        updatedAt: Date.now(),
      })
      .where(eq(deliveryJobs.id, payload.jobId));
    return;
  }

  try {
    const res = await sendDirectMessage(env, {
      accessToken,
      instagramAccountId: account.instagramId,
      accountType: account.accountType,
      recipientIgsid: payload.commenterIgsid,
      text: payload.messageBody,
      quickReplies: payload.quickReplies,
      buttons: payload.buttons,
    });

    await db.insert(messages).values({
      id: randomId("msg"),
      workspaceId: payload.workspaceId,
      instagramAccountId: account.id,
      conversationId: conv.id,
      igMessageId: res.message_id,
      direction: "OUTBOUND",
      messageType: "DM",
      body: payload.messageBody,
      status: "SENT",
      sentAt: Date.now(),
      createdAt: Date.now(),
    });

    await db
      .update(conversations)
      .set({
        lastMessagePreview: payload.messageBody.slice(0, 160),
        lastMessageAt: Date.now(),
        unreadCount: 0,
        updatedAt: Date.now(),
      })
      .where(eq(conversations.id, conv.id));

    await markJobCompleted(env, payload.jobId);
  } catch (err) {
    await handleSendError(env, payload.jobId, payload.workspaceId, account.id, err);
  }
}

async function sendWorkflowDm(
  env: WorkerEnv,
  params: {
    jobId: string;
    campaign: typeof campaigns.$inferSelect;
    account: typeof instagramAccounts.$inferSelect;
    accessToken: string;
    payload: QueueJobPayload;
    text: string;
    links: Array<typeof trackedLinks.$inferSelect>;
    quickReplies?: QuickReplyItem[];
    buttons?: ButtonItem[];
    usePrivateReply: boolean;
  }
): Promise<"SENT" | "SKIPPED_DUP" | "HALTED"> {
  const db = createDb(env.DB);
  const baseUrl = env.APP_URL || "http://127.0.0.1:8787";
  const renderedText = renderMessageWithTracking({
    message: params.text,
    commenterUsername: params.payload.commenterUsername,
    trackedLinks: params.links,
    baseUrl,
  });

  const messageType = params.usePrivateReply
    ? "PRIVATE_REPLY"
    : params.buttons?.length
      ? "BUTTON_TEMPLATE"
      : "DM";

  // Check if a SENT message already exists for this campaign + comment + type
  if (params.payload.commentId) {
    const dup = await db
      .select({ id: messages.id, status: messages.status })
      .from(messages)
      .where(
        and(
          eq(messages.campaignId, params.campaign.id),
          eq(messages.commentId, params.payload.commentId),
          eq(messages.messageType, messageType)
        )
      )
      .limit(1);

    if (dup.length && dup[0].status === "SENT") {
      return "SKIPPED_DUP";
    }
  }

  // If sending a follow-up DM (not initial private reply), verify 24h messaging window
  if (!params.usePrivateReply && params.payload.conversationId) {
    const convRows = await db
      .select({ windowExpiresAt: conversations.windowExpiresAt })
      .from(conversations)
      .where(eq(conversations.id, params.payload.conversationId))
      .limit(1);
    const windowExpiresAt = convRows[0]?.windowExpiresAt;
    if (!windowExpiresAt || Date.now() > windowExpiresAt) {
      await db
        .update(deliveryJobs)
        .set({
          status: "SKIPPED_WINDOW",
          lastError:
            "Follow-up DM skipped because user has not opened the 24-hour messaging window",
          updatedAt: Date.now(),
        })
        .where(eq(deliveryJobs.id, params.jobId));
      return "HALTED";
    }
  }

  // Reserve quota right before calling Meta API
  const quota = await reserveDmQuota(
    env,
    params.campaign.workspaceId,
    params.account.id
  );
  if (!quota.allowed) {
    await db
      .update(deliveryJobs)
      .set({
        status: "SKIPPED_QUOTA",
        lastError: `Stopped safely before exceeding ${quota.reason} quota`,
        updatedAt: Date.now(),
      })
      .where(eq(deliveryJobs.id, params.jobId));
    await writeAuditLog(env.DB, {
      workspaceId: params.campaign.workspaceId,
      category: "DELIVERY",
      level: "WARN",
      action: "QUOTA_SAFETY_STOP",
      message: `DM delivery skipped safely due to ${quota.reason}`,
    });
    return "HALTED";
  }

  const msgId = randomId("msg");
  const conversationId = params.payload.conversationId ?? "";

  try {
    const res = params.usePrivateReply
      ? await sendPrivateReply(env, {
          accessToken: params.accessToken,
          instagramAccountId: params.account.instagramId,
          accountType: params.account.accountType,
          commentId: params.payload.commentId!,
          text: renderedText,
          quickReplies: params.quickReplies,
          buttons: params.buttons,
        })
      : await sendDirectMessage(env, {
          accessToken: params.accessToken,
          instagramAccountId: params.account.instagramId,
          accountType: params.account.accountType,
          recipientIgsid: params.payload.commenterIgsid!,
          text: renderedText,
          quickReplies: params.quickReplies,
          buttons: params.buttons,
        });

    if (conversationId) {
      await env.DB.prepare(
        `INSERT INTO messages (
           id, workspace_id, instagram_account_id, conversation_id, campaign_id,
           comment_id, ig_message_id, direction, message_type, body, payload_json,
           status, sent_at, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, 'OUTBOUND', ?, ?, ?, 'SENT', ?, ?)
         ON CONFLICT(campaign_id, comment_id, message_type)
           WHERE comment_id IS NOT NULL AND campaign_id IS NOT NULL
         DO UPDATE SET status = 'SENT', ig_message_id = excluded.ig_message_id, sent_at = excluded.sent_at`
      )
        .bind(
          msgId,
          params.campaign.workspaceId,
          params.account.id,
          conversationId,
          params.campaign.id,
          params.payload.commentId ?? null,
          res.message_id ?? null,
          messageType,
          renderedText,
          JSON.stringify({
            quickReplies: params.quickReplies ?? [],
            buttons: params.buttons ?? [],
          }),
          Date.now(),
          Date.now()
        )
        .run();

      await db
        .update(conversations)
        .set({
          lastMessagePreview: renderedText.slice(0, 160),
          lastMessageAt: Date.now(),
          updatedAt: Date.now(),
        })
        .where(eq(conversations.id, conversationId));
    }

    await writeAuditLog(env.DB, {
      workspaceId: params.campaign.workspaceId,
      category: "DELIVERY",
      action: "DM_SENT",
      message: `Sent ${messageType} for campaign "${params.campaign.name}"`,
    });
    return "SENT";
  } catch (err) {
    await handleSendError(
      env,
      params.jobId,
      params.campaign.workspaceId,
      params.account.id,
      err
    );
    return "HALTED";
  }
}

async function handleSendError(
  env: WorkerEnv,
  jobId: string,
  workspaceId: string,
  accountId: string,
  err: unknown
): Promise<never | void> {
  const db = createDb(env.DB);

  // Ambiguous response: DO NOT release quota blindly and DO NOT auto-retry!
  if (err instanceof AmbiguousMetaResponseError) {
    await markJobFailed(
      env,
      jobId,
      `${err.message} (Ambiguous API response — auto-retry halted to prevent duplicate DM)`,
      true
    );
    await writeAuditLog(env.DB, {
      workspaceId,
      category: "DELIVERY",
      level: "ERROR",
      action: "AMBIGUOUS_META_RESPONSE",
      message: err.message,
      metadata: { jobId },
    });
    return;
  }

  // Definitive failure before delivery: release reserved quota
  await releaseDmQuota(env, workspaceId);

  if (err instanceof TokenExpiredError) {
    await db
      .update(instagramAccounts)
      .set({ tokenStatus: "EXPIRED", lastError: err.message, updatedAt: Date.now() })
      .where(eq(instagramAccounts.id, accountId));
    await markJobFailed(env, jobId, `Token expired: ${err.message}`, false);
    return;
  }

  if (err instanceof RateLimitError) {
    await db
      .update(deliveryJobs)
      .set({
        status: "PENDING",
        lastError: `Rate limited by Meta (${err.code}): ${err.message}`,
        updatedAt: Date.now(),
      })
      .where(eq(deliveryJobs.id, jobId));
    throw new RetryableJobError(err.message, 300);
  }

  const msg = err instanceof Error ? err.message : "Unknown Meta API error";
  await markJobFailed(env, jobId, msg, false);
  await writeAuditLog(env.DB, {
    workspaceId,
    category: "DELIVERY",
    level: "ERROR",
    action: "DM_SEND_FAILED",
    message: msg,
    metadata: { jobId },
  });
}

async function markJobCompleted(env: WorkerEnv, jobId: string) {
  const db = createDb(env.DB);
  await db
    .update(deliveryJobs)
    .set({ status: "COMPLETED", lastError: null, updatedAt: Date.now() })
    .where(eq(deliveryJobs.id, jobId));
}

async function markJobFailed(
  env: WorkerEnv,
  jobId: string,
  error: string,
  ambiguous: boolean
) {
  const db = createDb(env.DB);
  await db
    .update(deliveryJobs)
    .set({
      status: "FAILED",
      lastError: redactSecrets(error),
      ambiguousResponse: ambiguous,
      updatedAt: Date.now(),
    })
    .where(eq(deliveryJobs.id, jobId));
}

function safeParseConfig(raw: string): WorkflowNodeConfig {
  try {
    return JSON.parse(raw) as WorkflowNodeConfig;
  } catch {
    return {};
  }
}

function resolveButtons(
  buttons: ButtonItem[] | undefined,
  links: Array<typeof trackedLinks.$inferSelect>,
  baseUrl: string
): ButtonItem[] | undefined {
  if (!buttons?.length) return undefined;
  const primary = links[0];
  return buttons.map((b) => {
    if (b.type === "web_url" && b.url && /\{link\}/i.test(b.url) && primary) {
      return {
        ...b,
        url: `${baseUrl.replace(/\/$/, "")}/r/${primary.slug}`,
      };
    }
    return b;
  });
}
