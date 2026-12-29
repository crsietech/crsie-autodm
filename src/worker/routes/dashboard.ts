import { and, desc, eq, gte, inArray, like, or, sql } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import {
  auditLogs,
  campaigns,
  comments,
  contacts,
  conversations,
  createDb,
  deliveryJobs,
  instagramAccounts,
  linkClicks,
  messages,
  messageTemplates,
  trackedLinks,
  users,
  webhookEvents,
  workspaceMembers,
  workspaces,
} from "../../db";
import { matchKeywords } from "../../shared/keyword-matcher";
import { SYSTEM_TEMPLATES } from "../../shared/templates";
import type { MatchMode, QueueJobPayload } from "../../shared/types";
import { passwordSchema, safeHttpUrlSchema } from "../../shared/validation";
import { writeAuditLog } from "../lib/audit";
import { requireRole, requireWorkspace } from "../lib/auth";
import { hashPassword, randomId, randomSlug, redactSecrets } from "../lib/crypto";
import { currentUtcDate } from "../lib/rate-limiter";
import type { AppVariables, WorkerEnv } from "../types";

const dashboardRoutes = new Hono<{ Bindings: WorkerEnv; Variables: AppVariables }>();

dashboardRoutes.get("/overview", requireWorkspace, async (c) => {
  const ws = c.get("workspace")!;
  const db = createDb(c.env.DB);
  const now = Date.now();
  const sevenDaysAgo = now - 7 * 24 * 60 * 60 * 1000;

  const [
    wsRows,
    accounts,
    allCampaigns,
    sentTotalRows,
    failedTotalRows,
    clicksTotalRows,
    recentLogs,
    recentMessages,
  ] = await Promise.all([
    db.select().from(workspaces).where(eq(workspaces.id, ws.workspaceId)).limit(1),
    db
      .select({
        id: instagramAccounts.id,
        username: instagramAccounts.username,
        tokenExpiresAt: instagramAccounts.tokenExpiresAt,
        tokenStatus: instagramAccounts.tokenStatus,
        webhookSubscribed: instagramAccounts.webhookSubscribed,
        followVerificationSupported: instagramAccounts.followVerificationSupported,
      })
      .from(instagramAccounts)
      .where(eq(instagramAccounts.workspaceId, ws.workspaceId)),
    db
      .select({ id: campaigns.id, status: campaigns.status })
      .from(campaigns)
      .where(eq(campaigns.workspaceId, ws.workspaceId)),
    db
      .select({ count: sql<number>`count(*)` })
      .from(messages)
      .where(
        and(
          eq(messages.workspaceId, ws.workspaceId),
          eq(messages.direction, "OUTBOUND"),
          inArray(messages.status, ["SENT", "DELIVERED"])
        )
      ),
    db
      .select({ count: sql<number>`count(*)` })
      .from(deliveryJobs)
      .where(
        and(
          eq(deliveryJobs.workspaceId, ws.workspaceId),
          inArray(deliveryJobs.status, ["FAILED", "DEAD_LETTER"])
        )
      ),
    db
      .select({ count: sql<number>`count(*)` })
      .from(linkClicks)
      .where(eq(linkClicks.workspaceId, ws.workspaceId)),
    db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.workspaceId, ws.workspaceId))
      .orderBy(desc(auditLogs.createdAt))
      .limit(8),
    db
      .select({ createdAt: messages.createdAt, status: messages.status })
      .from(messages)
      .where(
        and(
          eq(messages.workspaceId, ws.workspaceId),
          eq(messages.direction, "OUTBOUND"),
          gte(messages.createdAt, sevenDaysAgo)
        )
      ),
  ]);

  const workspace = wsRows[0];
  const dmsSentTotal = Number(sentTotalRows[0]?.count ?? 0);
  const failedJobsCount = Number(failedTotalRows[0]?.count ?? 0);
  const totalClicks = Number(clicksTotalRows[0]?.count ?? 0);
  const ctr = dmsSentTotal > 0 ? Number(((totalClicks / dmsSentTotal) * 100).toFixed(1)) : 0;

  // Build 7-day daily chart
  const dailySeries: Array<{ date: string; sent: number; failed: number }> = [];
  for (let i = 6; i >= 0; i--) {
    const day = new Date(now - i * 86_400_000).toISOString().slice(0, 10);
    dailySeries.push({ date: day.slice(5), sent: 0, failed: 0 });
  }
  for (const m of recentMessages) {
    const dayKey = new Date(m.createdAt).toISOString().slice(5, 10);
    const bucket = dailySeries.find((d) => d.date === dayKey);
    if (!bucket) continue;
    if (m.status === "SENT" || m.status === "DELIVERED") bucket.sent++;
    else if (m.status === "FAILED") bucket.failed++;
  }

  const expiringTokens = accounts.filter(
    (a) =>
      a.tokenStatus === "EXPIRING_SOON" ||
      a.tokenStatus === "EXPIRED" ||
      (a.tokenExpiresAt != null && a.tokenExpiresAt - now < 10 * 86_400_000)
  );

  return c.json({
    success: true,
    data: {
      workspace,
      accounts,
      expiringTokens,
      metrics: {
        totalCampaigns: allCampaigns.length,
        activeCampaigns: allCampaigns.filter((x) => x.status === "ACTIVE").length,
        dmsSentToday:
          workspace?.usageDate === currentUtcDate() ? workspace.dmsSentToday : 0,
        dmsSentTotal,
        failedJobsCount,
        totalClicks,
        ctr,
      },
      dailySeries,
      recentLogs,
    },
  });
});

dashboardRoutes.get("/analytics", requireWorkspace, async (c) => {
  const ws = c.get("workspace")!;
  const db = createDb(c.env.DB);

  const [keywordRows, statusRows, linkRows, clickRows] = await Promise.all([
    db
      .select({
        keyword: comments.matchedKeyword,
        count: sql<number>`count(*)`,
      })
      .from(comments)
      .where(eq(comments.workspaceId, ws.workspaceId))
      .groupBy(comments.matchedKeyword),
    db
      .select({
        status: deliveryJobs.status,
        count: sql<number>`count(*)`,
      })
      .from(deliveryJobs)
      .where(eq(deliveryJobs.workspaceId, ws.workspaceId))
      .groupBy(deliveryJobs.status),
    db
      .select()
      .from(trackedLinks)
      .where(eq(trackedLinks.workspaceId, ws.workspaceId))
      .orderBy(desc(trackedLinks.clickCount)),
    db
      .select({ createdAt: linkClicks.createdAt })
      .from(linkClicks)
      .where(
        and(
          eq(linkClicks.workspaceId, ws.workspaceId),
          gte(linkClicks.createdAt, Date.now() - 14 * 86_400_000)
        )
      ),
  ]);

  const topKeywords = keywordRows
    .filter((k) => Boolean(k.keyword))
    .map((k) => ({ keyword: k.keyword as string, count: Number(k.count) }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 10);

  return c.json({
    success: true,
    data: {
      topKeywords,
      jobStatusBreakdown: statusRows.map((s) => ({
        status: s.status,
        count: Number(s.count),
      })),
      topLinks: linkRows.slice(0, 10),
      clicksLast14Days: clickRows.length,
    },
  });
});

dashboardRoutes.get("/inbox/conversations", requireWorkspace, async (c) => {
  const ws = c.get("workspace")!;
  const db = createDb(c.env.DB);

  const rows = await db
    .select({
      conversation: conversations,
      contactUsername: contacts.username,
      contactName: contacts.name,
      contactIgsid: contacts.igsid,
      isFollower: contacts.isFollower,
      accountUsername: instagramAccounts.username,
    })
    .from(conversations)
    .innerJoin(contacts, eq(conversations.contactId, contacts.id))
    .innerJoin(
      instagramAccounts,
      eq(conversations.instagramAccountId, instagramAccounts.id)
    )
    .where(eq(conversations.workspaceId, ws.workspaceId))
    .orderBy(desc(conversations.lastMessageAt))
    .limit(50);

  const now = Date.now();
  return c.json({
    success: true,
    data: rows.map((r) => ({
      ...r.conversation,
      contactUsername: r.contactUsername,
      contactName: r.contactName,
      contactIgsid: r.contactIgsid,
      isFollower: r.isFollower,
      accountUsername: r.accountUsername,
      windowOpen:
        r.conversation.windowExpiresAt != null && r.conversation.windowExpiresAt > now,
    })),
  });
});

dashboardRoutes.get("/inbox/conversations/:id/messages", requireWorkspace, async (c) => {
  const ws = c.get("workspace")!;
  const conversationId = c.req.param("id")!;
  const db = createDb(c.env.DB);

  const convRows = await db
    .select()
    .from(conversations)
    .where(
      and(
        eq(conversations.id, conversationId),
        eq(conversations.workspaceId, ws.workspaceId)
      )
    )
    .limit(1);

  if (!convRows.length) {
    return c.json({ success: false, error: "Conversation not found" }, 404);
  }

  await db
    .update(conversations)
    .set({ unreadCount: 0, updatedAt: Date.now() })
    .where(eq(conversations.id, conversationId));

  const thread = await db
    .select()
    .from(messages)
    .where(eq(messages.conversationId, conversationId))
    .orderBy(messages.createdAt)
    .limit(100);

  return c.json({ success: true, data: thread });
});

dashboardRoutes.post("/inbox/conversations/:id/reply", requireWorkspace, async (c) => {
  const ws = c.get("workspace")!;
  const conversationId = c.req.param("id")!;
  const db = createDb(c.env.DB);

  const body = await c.req.json().catch(() => null);
  const parsed = z.object({ text: z.string().trim().min(1).max(1000) }).safeParse(body);
  if (!parsed.success) {
    return c.json({ success: false, error: "Message text is required" }, 400);
  }

  const rows = await db
    .select({
      conversation: conversations,
      contactIgsid: contacts.igsid,
    })
    .from(conversations)
    .innerJoin(contacts, eq(conversations.contactId, contacts.id))
    .where(
      and(
        eq(conversations.id, conversationId),
        eq(conversations.workspaceId, ws.workspaceId)
      )
    )
    .limit(1);

  if (!rows.length) {
    return c.json({ success: false, error: "Conversation not found" }, 404);
  }
  const { conversation, contactIgsid } = rows[0];

  if (!conversation.windowExpiresAt || Date.now() > conversation.windowExpiresAt) {
    return c.json(
      {
        success: false,
        error:
          "24-hour messaging window is closed. Meta prohibits outbound DMs until the user sends a new message.",
      },
      400
    );
  }

  const jobId = randomId("job");
  const now = Date.now();
  const payload: QueueJobPayload = {
    jobId,
    workspaceId: ws.workspaceId,
    instagramAccountId: conversation.instagramAccountId,
    jobType: "OUTBOUND_DM",
    conversationId,
    contactId: conversation.contactId,
    commenterIgsid: contactIgsid,
    messageBody: parsed.data.text,
  };

  await db.insert(deliveryJobs).values({
    id: jobId,
    workspaceId: ws.workspaceId,
    instagramAccountId: conversation.instagramAccountId,
    contactId: conversation.contactId,
    idempotencyKey: `inbox:${jobId}`,
    jobType: "OUTBOUND_DM",
    payloadJson: JSON.stringify(payload),
    status: "PENDING",
    attempts: 0,
    maxAttempts: 3,
    createdAt: now,
    updatedAt: now,
  });

  await c.env.DM_QUEUE.send(payload);
  return c.json({ success: true, data: { jobId } }, 202);
});

dashboardRoutes.get("/contacts", requireWorkspace, async (c) => {
  const ws = c.get("workspace")!;
  const q = c.req.query("q")?.trim();
  const db = createDb(c.env.DB);

  const whereClause = q
    ? and(
        eq(contacts.workspaceId, ws.workspaceId),
        or(like(contacts.username, `%${q}%`), like(contacts.igsid, `%${q}%`))
      )
    : eq(contacts.workspaceId, ws.workspaceId);

  const rows = await db
    .select({
      contact: contacts,
      accountUsername: instagramAccounts.username,
    })
    .from(contacts)
    .innerJoin(
      instagramAccounts,
      eq(contacts.instagramAccountId, instagramAccounts.id)
    )
    .where(whereClause)
    .orderBy(desc(contacts.lastInteractionAt))
    .limit(100);

  return c.json({
    success: true,
    data: rows.map((r) => ({
      ...r.contact,
      tags: JSON.parse(r.contact.tagsJson) as string[],
      accountUsername: r.accountUsername,
    })),
  });
});

dashboardRoutes.get("/templates", requireWorkspace, async (c) => {
  const ws = c.get("workspace")!;
  const db = createDb(c.env.DB);

  const customRows = await db
    .select()
    .from(messageTemplates)
    .where(eq(messageTemplates.workspaceId, ws.workspaceId))
    .orderBy(desc(messageTemplates.createdAt));

  return c.json({
    success: true,
    data: {
      system: SYSTEM_TEMPLATES,
      custom: customRows.map((t) => ({
        ...t,
        keywords: JSON.parse(t.keywordsJson) as string[],
        buttons: JSON.parse(t.buttonsJson),
        quickReplies: JSON.parse(t.quickRepliesJson),
      })),
    },
  });
});

dashboardRoutes.post("/templates", requireWorkspace, requireRole("ADMIN"), async (c) => {
  const ws = c.get("workspace")!;
  const db = createDb(c.env.DB);
  const body = await c.req.json().catch(() => null);
  const parsed = z
    .object({
      name: z.string().trim().min(1).max(100),
      category: z.string().trim().min(1).max(50).default("Custom"),
      description: z.string().trim().max(300).default(""),
      keywords: z.array(z.string().trim().min(1)).default(["LINK"]),
      matchMode: z.enum(["EXACT", "CONTAINS", "ANY"]).default("EXACT"),
      dmMessage: z.string().trim().min(1).max(1000),
      publicReplyText: z.string().trim().max(300).optional().nullable(),
    })
    .safeParse(body);

  if (!parsed.success) {
    return c.json({ success: false, error: "Invalid template data" }, 400);
  }

  const id = randomId("tpl");
  await db.insert(messageTemplates).values({
    id,
    workspaceId: ws.workspaceId,
    slug: `custom-${randomSlug(8)}`,
    name: parsed.data.name,
    category: parsed.data.category,
    description: parsed.data.description,
    keywordsJson: JSON.stringify(parsed.data.keywords),
    matchMode: parsed.data.matchMode,
    dmMessage: parsed.data.dmMessage,
    publicReplyText: parsed.data.publicReplyText ?? null,
    buttonsJson: "[]",
    quickRepliesJson: "[]",
    isSystem: false,
    createdAt: Date.now(),
  });

  return c.json({ success: true, data: { id } }, 201);
});

dashboardRoutes.get("/links", requireWorkspace, async (c) => {
  const ws = c.get("workspace")!;
  const db = createDb(c.env.DB);

  const rows = await db
    .select({
      link: trackedLinks,
      campaignName: campaigns.name,
    })
    .from(trackedLinks)
    .leftJoin(campaigns, eq(trackedLinks.campaignId, campaigns.id))
    .where(eq(trackedLinks.workspaceId, ws.workspaceId))
    .orderBy(desc(trackedLinks.createdAt));

  return c.json({
    success: true,
    data: rows.map((r) => ({ ...r.link, campaignName: r.campaignName })),
  });
});

dashboardRoutes.post("/links", requireWorkspace, requireRole("ADMIN"), async (c) => {
  const ws = c.get("workspace")!;
  const db = createDb(c.env.DB);
  const body = await c.req.json().catch(() => null);
  const parsed = z
    .object({
      label: z.string().trim().min(1).max(100),
      destinationUrl: safeHttpUrlSchema,
      linkType: z.enum(["WEBSITE", "PDF", "CALENDAR", "CHECKOUT"]).default("WEBSITE"),
      campaignId: z.string().max(64).optional().nullable(),
    })
    .safeParse(body);

  if (!parsed.success) {
    return c.json({ success: false, error: "Invalid link URL or label" }, 400);
  }

  const now = Date.now();
  const id = randomId("lnk");
  const slug = randomSlug(8);
  await db.insert(trackedLinks).values({
    id,
    workspaceId: ws.workspaceId,
    campaignId: parsed.data.campaignId ?? null,
    slug,
    label: parsed.data.label,
    linkType: parsed.data.linkType,
    destinationUrl: parsed.data.destinationUrl,
    clickCount: 0,
    createdAt: now,
    updatedAt: now,
  });

  return c.json({ success: true, data: { id, slug } }, 201);
});

dashboardRoutes.delete("/links/:id", requireWorkspace, requireRole("ADMIN"), async (c) => {
  const ws = c.get("workspace")!;
  const id = c.req.param("id")!;
  const db = createDb(c.env.DB);
  await db
    .delete(trackedLinks)
    .where(and(eq(trackedLinks.id, id), eq(trackedLinks.workspaceId, ws.workspaceId)));
  return c.json({ success: true });
});

dashboardRoutes.get("/logs", requireWorkspace, async (c) => {
  const ws = c.get("workspace")!;
  const db = createDb(c.env.DB);
  const category = c.req.query("category");
  const level = c.req.query("level");

  const conditions = [eq(auditLogs.workspaceId, ws.workspaceId)];
  if (category && category !== "ALL") {
    conditions.push(eq(auditLogs.category, category));
  }
  if (level && level !== "ALL") {
    conditions.push(eq(auditLogs.level, level));
  }

  const [audits, recentComments] = await Promise.all([
    db
      .select()
      .from(auditLogs)
      .where(and(...conditions))
      .orderBy(desc(auditLogs.createdAt))
      .limit(100),
    db
      .select()
      .from(comments)
      .where(eq(comments.workspaceId, ws.workspaceId))
      .orderBy(desc(comments.createdAt))
      .limit(50),
  ]);

  return c.json({
    success: true,
    data: { auditLogs: audits, comments: recentComments },
  });
});

dashboardRoutes.get("/failed-jobs", requireWorkspace, async (c) => {
  const ws = c.get("workspace")!;
  const db = createDb(c.env.DB);

  const rows = await db
    .select({
      job: deliveryJobs,
      campaignName: campaigns.name,
      accountUsername: instagramAccounts.username,
    })
    .from(deliveryJobs)
    .leftJoin(campaigns, eq(deliveryJobs.campaignId, campaigns.id))
    .innerJoin(
      instagramAccounts,
      eq(deliveryJobs.instagramAccountId, instagramAccounts.id)
    )
    .where(
      and(
        eq(deliveryJobs.workspaceId, ws.workspaceId),
        inArray(deliveryJobs.status, [
          "FAILED",
          "DEAD_LETTER",
          "SKIPPED_QUOTA",
          "SKIPPED_WINDOW",
        ])
      )
    )
    .orderBy(desc(deliveryJobs.updatedAt))
    .limit(100);

  return c.json({
    success: true,
    data: rows.map((r) => ({
      ...r.job,
      campaignName: r.campaignName,
      accountUsername: r.accountUsername,
    })),
  });
});

dashboardRoutes.post("/failed-jobs/:id/retry", requireWorkspace, requireRole("ADMIN"), async (c) => {
  const ws = c.get("workspace")!;
  const jobId = c.req.param("id")!;
  const confirmAmbiguous = c.req.query("confirmAmbiguous") === "true";
  const db = createDb(c.env.DB);

  const rows = await db
    .select()
    .from(deliveryJobs)
    .where(and(eq(deliveryJobs.id, jobId), eq(deliveryJobs.workspaceId, ws.workspaceId)))
    .limit(1);

  if (!rows.length) {
    return c.json({ success: false, error: "Job not found" }, 404);
  }
  const job = rows[0];

  if (job.ambiguousResponse && !confirmAmbiguous) {
    return c.json(
      {
        success: false,
        error:
          "This job had an ambiguous Meta API response (timeout/5xx). Check Inbox/Instagram first and pass confirmAmbiguous=true to force retry.",
      },
      409
    );
  }

  const payload = JSON.parse(job.payloadJson) as QueueJobPayload;
  await db
    .update(deliveryJobs)
    .set({
      status: "PENDING",
      ambiguousResponse: false,
      lastError: null,
      updatedAt: Date.now(),
    })
    .where(eq(deliveryJobs.id, jobId));

  await c.env.DM_QUEUE.send(payload);
  return c.json({ success: true });
});

dashboardRoutes.post("/failed-jobs/:id/dismiss", requireWorkspace, requireRole("ADMIN"), async (c) => {
  const ws = c.get("workspace")!;
  const jobId = c.req.param("id")!;
  const db = createDb(c.env.DB);

  await db
    .update(deliveryJobs)
    .set({ status: "COMPLETED", lastError: "Dismissed by admin", updatedAt: Date.now() })
    .where(and(eq(deliveryJobs.id, jobId), eq(deliveryJobs.workspaceId, ws.workspaceId)));

  return c.json({ success: true });
});

dashboardRoutes.get("/settings", requireWorkspace, async (c) => {
  const ws = c.get("workspace")!;
  const db = createDb(c.env.DB);

  const [wsRows, memberRows] = await Promise.all([
    db.select().from(workspaces).where(eq(workspaces.id, ws.workspaceId)).limit(1),
    db
      .select({
        userId: users.id,
        email: users.email,
        name: users.name,
        role: workspaceMembers.role,
        createdAt: workspaceMembers.createdAt,
      })
      .from(workspaceMembers)
      .innerJoin(users, eq(workspaceMembers.userId, users.id))
      .where(eq(workspaceMembers.workspaceId, ws.workspaceId)),
  ]);

  return c.json({
    success: true,
    data: {
      workspace: wsRows[0],
      members: memberRows,
      currentRole: ws.role,
    },
  });
});

dashboardRoutes.patch("/settings", requireWorkspace, requireRole("ADMIN"), async (c) => {
  const ws = c.get("workspace")!;
  const user = c.get("user")!;
  const db = createDb(c.env.DB);

  const body = await c.req.json().catch(() => null);
  const parsed = z
    .object({
      name: z.string().trim().min(1).max(80).optional(),
      pollingEnabled: z.boolean().optional(),
      pollIntervalMinutes: z.number().int().min(15).max(1440).optional(),
      dailyDmLimit: z.number().int().min(1).max(10000).optional(),
      hourlyDmLimit: z.number().int().min(1).max(200).optional(),
      dailyApiCallLimit: z.number().int().min(50).max(50000).optional(),
    })
    .safeParse(body);

  if (!parsed.success) {
    return c.json({ success: false, error: "Invalid settings values" }, 400);
  }

  await db
    .update(workspaces)
    .set({ ...parsed.data, updatedAt: Date.now() })
    .where(eq(workspaces.id, ws.workspaceId));

  await writeAuditLog(c.env.DB, {
    workspaceId: ws.workspaceId,
    userId: user.id,
    category: "ADMIN",
    action: "SETTINGS_UPDATED",
    message: "Updated workspace polling & free-tier safety quota settings",
  });

  return c.json({ success: true });
});

dashboardRoutes.post("/settings/members", requireWorkspace, requireRole("OWNER"), async (c) => {
  const ws = c.get("workspace")!;
  const db = createDb(c.env.DB);

  const body = await c.req.json().catch(() => null);
  const parsed = z
    .object({
      email: z.string().email().max(200),
      name: z.string().trim().min(1).max(100),
      password: passwordSchema,
      role: z.enum(["ADMIN", "MEMBER"]).default("MEMBER"),
    })
    .safeParse(body);

  if (!parsed.success) {
    return c.json({ success: false, error: "Invalid member details (password must contain letters and numbers, min 8 chars)" }, 400);
  }

  const email = parsed.data.email.toLowerCase().trim();
  const now = Date.now();
  const existingUsers = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, email))
    .limit(1);

  let memberUserId: string;
  if (existingUsers.length) {
    memberUserId = existingUsers[0].id;
  } else {
    memberUserId = randomId("usr");
    await db.insert(users).values({
      id: memberUserId,
      email,
      name: parsed.data.name,
      passwordHash: await hashPassword(parsed.data.password),
      isSuperAdmin: false,
      createdAt: now,
      updatedAt: now,
    });
  }

  await c.env.DB.prepare(
    `INSERT INTO workspace_members (id, workspace_id, user_id, role, created_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(workspace_id, user_id) DO UPDATE SET role = excluded.role`
  )
    .bind(randomId("wm"), ws.workspaceId, memberUserId, parsed.data.role, now)
    .run();

  await writeAuditLog(c.env.DB, {
    workspaceId: ws.workspaceId,
    userId: c.get("user")!.id,
    category: "ADMIN",
    action: "MEMBER_ADDED",
    message: `Added/updated workspace member ${email} as ${parsed.data.role}`,
  });

  return c.json({ success: true }, 201);
});

dashboardRoutes.patch("/settings/members/:userId", requireWorkspace, requireRole("OWNER"), async (c) => {
  const ws = c.get("workspace")!;
  const actor = c.get("user")!;
  const targetUserId = c.req.param("userId")!;
  const db = createDb(c.env.DB);

  if (targetUserId === actor.id) {
    return c.json({ success: false, error: "Cannot demote the workspace owner" }, 400);
  }

  const body = await c.req.json().catch(() => null);
  const parsed = z.object({ role: z.enum(["ADMIN", "MEMBER"]) }).safeParse(body);
  if (!parsed.success) {
    return c.json({ success: false, error: "Invalid role" }, 400);
  }

  await db
    .update(workspaceMembers)
    .set({ role: parsed.data.role })
    .where(
      and(
        eq(workspaceMembers.workspaceId, ws.workspaceId),
        eq(workspaceMembers.userId, targetUserId)
      )
    );

  await writeAuditLog(c.env.DB, {
    workspaceId: ws.workspaceId,
    userId: actor.id,
    category: "ADMIN",
    action: "MEMBER_ROLE_UPDATED",
    message: `Updated member ${targetUserId} role to ${parsed.data.role}`,
  });

  return c.json({ success: true });
});

dashboardRoutes.delete("/settings/members/:userId", requireWorkspace, requireRole("OWNER"), async (c) => {
  const ws = c.get("workspace")!;
  const actor = c.get("user")!;
  const targetUserId = c.req.param("userId")!;
  const db = createDb(c.env.DB);

  if (targetUserId === actor.id) {
    return c.json({ success: false, error: "Owner cannot remove themselves" }, 400);
  }

  await db
    .delete(workspaceMembers)
    .where(
      and(
        eq(workspaceMembers.workspaceId, ws.workspaceId),
        eq(workspaceMembers.userId, targetUserId)
      )
    );

  await writeAuditLog(c.env.DB, {
    workspaceId: ws.workspaceId,
    userId: actor.id,
    category: "ADMIN",
    action: "MEMBER_REMOVED",
    message: `Removed member ${targetUserId} from workspace`,
  });

  return c.json({ success: true });
});

dashboardRoutes.get("/admin/diagnostics", requireWorkspace, requireRole("ADMIN"), async (c) => {
  const ws = c.get("workspace")!;
  const db = createDb(c.env.DB);
  const origin = (c.env.APP_URL || new URL(c.req.url).origin).replace(/\/$/, "");

  let dbHealthy: boolean;
  try {
    await c.env.DB.prepare("SELECT 1").first();
    dbHealthy = true;
  } catch {
    dbHealthy = false;
  }

  let kvHealthy: boolean;
  try {
    await c.env.CACHE_KV.put("health:ping", "ok", { expirationTtl: 60 });
    kvHealthy = (await c.env.CACHE_KV.get("health:ping")) === "ok";
  } catch {
    kvHealthy = false;
  }

  const hasNoControlChars = (val: string) =>
    ![...val].some((ch) => {
      const code = ch.charCodeAt(0);
      return code >= 0 && code <= 31;
    });

  const [recentWebhookFailures, accounts] = await Promise.all([
    db
      .select({
        id: webhookEvents.id,
        objectType: webhookEvents.objectType,
        errorMessage: webhookEvents.errorMessage,
        createdAt: webhookEvents.createdAt,
      })
      .from(webhookEvents)
      .where(
        and(
          eq(webhookEvents.workspaceId, ws.workspaceId),
          eq(webhookEvents.status, "FAILED")
        )
      )
      .orderBy(desc(webhookEvents.createdAt))
      .limit(10),
    db
      .select({
        id: instagramAccounts.id,
        username: instagramAccounts.username,
        tokenStatus: instagramAccounts.tokenStatus,
        webhookSubscribed: instagramAccounts.webhookSubscribed,
        followVerificationSupported: instagramAccounts.followVerificationSupported,
      })
      .from(instagramAccounts)
      .where(eq(instagramAccounts.workspaceId, ws.workspaceId)),
  ]);

  return c.json({
    success: true,
    data: {
      bindings: {
        d1Database: dbHealthy,
        cacheKv: kvHealthy,
        dmQueueBound: Boolean(c.env.DM_QUEUE),
      },
      secretsConfigured: {
        ENCRYPTION_KEY: Boolean(c.env.ENCRYPTION_KEY && /^[a-f0-9]{64}$/i.test(c.env.ENCRYPTION_KEY.trim())),
        SESSION_SECRET: Boolean(c.env.SESSION_SECRET && c.env.SESSION_SECRET.trim().length >= 16 && hasNoControlChars(c.env.SESSION_SECRET)),
        INSTAGRAM_APP_ID: Boolean(c.env.INSTAGRAM_APP_ID && /^\d+$/.test(c.env.INSTAGRAM_APP_ID.trim())),
        INSTAGRAM_APP_SECRET: Boolean(c.env.INSTAGRAM_APP_SECRET && c.env.INSTAGRAM_APP_SECRET.trim().length >= 16 && hasNoControlChars(c.env.INSTAGRAM_APP_SECRET)),
        FACEBOOK_APP_ID: Boolean(c.env.FACEBOOK_APP_ID && /^\d+$/.test(c.env.FACEBOOK_APP_ID.trim())),
        FACEBOOK_APP_SECRET: Boolean(c.env.FACEBOOK_APP_SECRET && c.env.FACEBOOK_APP_SECRET.trim().length >= 16 && hasNoControlChars(c.env.FACEBOOK_APP_SECRET)),
        FACEBOOK_CONFIG_ID: Boolean(c.env.FACEBOOK_CONFIG_ID && /^\d+$/.test(c.env.FACEBOOK_CONFIG_ID.trim())),
        WEBHOOK_VERIFY_TOKEN: Boolean(c.env.WEBHOOK_VERIFY_TOKEN && c.env.WEBHOOK_VERIFY_TOKEN.trim().length >= 8 && hasNoControlChars(c.env.WEBHOOK_VERIFY_TOKEN)),
      },
      endpoints: {
        webhookUrl: `${origin}/api/webhook`,
        oauthRedirectUri: `${origin}/api/instagram/callback`,
        graphApiVersion: c.env.META_GRAPH_API_VERSION ?? "v25.0",
      },
      accounts,
      recentWebhookFailures,
    },
  });
});

dashboardRoutes.post("/admin/test-webhook", requireWorkspace, requireRole("ADMIN"), async (c) => {
  const ws = c.get("workspace")!;
  const body = await c.req.json().catch(() => null);
  const parsed = z
    .object({
      instagramAccountId: z.string().min(1).max(64),
      mediaId: z.string().min(1).max(120),
      commentText: z.string().min(1).max(1000),
      commenterUsername: z.string().max(64).default("test_reviewer"),
    })
    .safeParse(body);

  if (!parsed.success) {
    return c.json({ success: false, error: "Invalid diagnostic input" }, 400);
  }

  const db = createDb(c.env.DB);
  const accRows = await db
    .select({ id: instagramAccounts.id, username: instagramAccounts.username })
    .from(instagramAccounts)
    .where(
      and(
        eq(instagramAccounts.id, parsed.data.instagramAccountId),
        eq(instagramAccounts.workspaceId, ws.workspaceId)
      )
    )
    .limit(1);

  if (!accRows.length) {
    return c.json({ success: false, error: "Account not found" }, 404);
  }

  // Safe dry-run simulation: evaluates matching active campaigns without polluting
  // production tables or dispatching real Meta API calls.
  const activeCampaigns = await db
    .select()
    .from(campaigns)
    .where(
      and(
        eq(campaigns.workspaceId, ws.workspaceId),
        eq(campaigns.instagramAccountId, accRows[0].id),
        eq(campaigns.status, "ACTIVE"),
        or(
          eq(campaigns.postId, parsed.data.mediaId),
          eq(campaigns.triggerType, "ALL_POSTS")
        )
      )
    );

  const matched = activeCampaigns
    .map((cmp) => {
      let kws: string[];
      try {
        kws = JSON.parse(cmp.keywordsJson) as string[];
      } catch {
        kws = [];
      }
      const res = matchKeywords(parsed.data.commentText, kws, {
        matchMode: cmp.matchMode as MatchMode,
        caseSensitive: cmp.caseSensitive,
      });
      return res.matched
        ? { id: cmp.id, name: cmp.name, matchedKeyword: res.matchedKeyword }
        : null;
    })
    .filter((x): x is { id: string; name: string; matchedKeyword: string | null } => Boolean(x));

  return c.json({
    success: true,
    data: {
      dryRun: true,
      accepted: true,
      enqueuedCount: matched.length,
      matchedCampaigns: matched,
    },
  });
});

// Touch redactSecrets import so error redaction helper remains bound
void redactSecrets;

export default dashboardRoutes;
