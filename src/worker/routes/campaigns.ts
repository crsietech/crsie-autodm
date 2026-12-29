import { and, desc, eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import {
  campaigns,
  createDb,
  instagramAccounts,
  linkClicks,
  messages,
  trackedLinks,
  triggers,
  workflowEdges,
  workflowNodes,
} from "../../db";
import { stripSpecialCharacters } from "../../shared/keyword-matcher";
import { buildDefaultWorkflowGraph } from "../../shared/templates";
import { safeHttpUrlSchema } from "../../shared/validation";
import type {
  MatchMode,
  WorkflowEdgeDTO,
  WorkflowNodeDTO,
} from "../../shared/types";
import { writeAuditLog } from "../lib/audit";
import { requireRole, requireWorkspace } from "../lib/auth";
import { randomId, randomSlug } from "../lib/crypto";
import type { AppVariables, WorkerEnv } from "../types";

const campaignRoutes = new Hono<{ Bindings: WorkerEnv; Variables: AppVariables }>();

const nodeSchema = z.object({
  nodeKey: z.string().min(1).max(64),
  nodeType: z.enum([
    "TRIGGER",
    "PUBLIC_REPLY",
    "CONDITION",
    "MESSAGE",
    "BUTTONS",
    "DELAY",
    "FOLLOW_CHECK",
    "LINK_DELIVERY",
    "END",
  ]),
  label: z.string().min(1).max(100),
  positionX: z.number().min(-5000).max(10000),
  positionY: z.number().min(-5000).max(10000),
  config: z.record(z.string(), z.unknown()).default({}),
});

const edgeSchema = z.object({
  sourceNodeKey: z.string().min(1).max(64),
  targetNodeKey: z.string().min(1).max(64),
  sourceHandle: z.string().max(64).default("default"),
  label: z.string().max(64).nullable().optional(),
});

const createCampaignSchema = z.object({
  instagramAccountId: z.string().min(1).max(64),
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(400).optional().nullable(),
  goal: z.string().trim().max(120).optional().nullable(),
  status: z.enum(["ACTIVE", "PAUSED", "DRAFT"]).default("ACTIVE"),
  triggerType: z.enum(["SPECIFIC_POST", "ALL_POSTS"]).default("SPECIFIC_POST"),
  postId: z.string().trim().min(1).max(120),
  postUrl: safeHttpUrlSchema.optional().nullable(),
  postThumbnailUrl: safeHttpUrlSchema.optional().nullable(),
  postCaption: z.string().max(1000).optional().nullable(),
  matchMode: z.enum(["EXACT", "CONTAINS", "ANY"]).default("EXACT"),
  caseSensitive: z.boolean().default(false),
  keywords: z
    .array(z.string().trim().min(1).max(50))
    .max(20)
    .default([]),
  publicReplyEnabled: z.boolean().default(false),
  publicReplyTemplates: z.array(z.string().trim().max(300)).max(10).default([]),
  dmMessage: z.string().trim().min(1).max(1000),
  followVerificationEnabled: z.boolean().default(false),
  followPromptMessage: z.string().trim().max(500).optional().nullable(),
  trackedDestinationUrl: safeHttpUrlSchema.optional().nullable(),
  trackedLinkType: z.enum(["WEBSITE", "PDF", "CALENDAR", "CHECKOUT"]).default("WEBSITE"),
  trackedLinkLabel: z.string().trim().max(100).optional().nullable(),
  nodes: z.array(nodeSchema).max(30).optional(),
  edges: z.array(edgeSchema).max(50).optional(),
});

const updateCampaignSchema = createCampaignSchema.partial();

async function syncCampaignGraphAndTriggers(
  db: ReturnType<typeof createDb>,
  params: {
    workspaceId: string;
    campaignId: string;
    instagramAccountId: string;
    postId: string;
    matchMode: MatchMode;
    caseSensitive: boolean;
    keywords: string[];
    nodes: WorkflowNodeDTO[];
    edges: WorkflowEdgeDTO[];
  }
) {
  const now = Date.now();
  await db.delete(workflowNodes).where(eq(workflowNodes.campaignId, params.campaignId));
  await db.delete(workflowEdges).where(eq(workflowEdges.campaignId, params.campaignId));
  await db.delete(triggers).where(eq(triggers.campaignId, params.campaignId));

  for (const node of params.nodes) {
    await db.insert(workflowNodes).values({
      id: randomId("wnd"),
      workspaceId: params.workspaceId,
      campaignId: params.campaignId,
      nodeKey: node.nodeKey,
      nodeType: node.nodeType,
      label: node.label,
      positionX: node.positionX,
      positionY: node.positionY,
      configJson: JSON.stringify(node.config ?? {}),
      createdAt: now,
    });
  }

  for (const edge of params.edges) {
    await db.insert(workflowEdges).values({
      id: randomId("wed"),
      workspaceId: params.workspaceId,
      campaignId: params.campaignId,
      sourceNodeKey: edge.sourceNodeKey,
      targetNodeKey: edge.targetNodeKey,
      sourceHandle: edge.sourceHandle || "default",
      label: edge.label ?? null,
      createdAt: now,
    });
  }

  await db.insert(triggers).values({
    id: randomId("trg"),
    workspaceId: params.workspaceId,
    campaignId: params.campaignId,
    instagramAccountId: params.instagramAccountId,
    triggerKind: "COMMENT",
    postId: params.postId,
    matchMode: params.matchMode,
    caseSensitive: params.caseSensitive,
    keywordsJson: JSON.stringify(params.keywords),
    excludeKeywordsJson: "[]",
    isActive: true,
    createdAt: now,
  });
}

campaignRoutes.get("/", requireWorkspace, async (c) => {
  const ws = c.get("workspace")!;
  const db = createDb(c.env.DB);
  const accountId = c.req.query("instagramAccountId");

  const rows = await db
    .select({
      campaign: campaigns,
      accountUsername: instagramAccounts.username,
      followVerificationSupported: instagramAccounts.followVerificationSupported,
    })
    .from(campaigns)
    .innerJoin(
      instagramAccounts,
      eq(campaigns.instagramAccountId, instagramAccounts.id)
    )
    .where(
      accountId && accountId !== "all"
        ? and(
            eq(campaigns.workspaceId, ws.workspaceId),
            eq(campaigns.instagramAccountId, accountId)
          )
        : eq(campaigns.workspaceId, ws.workspaceId)
    )
    .orderBy(desc(campaigns.updatedAt));

  const [msgStats, clickStats, links] = await Promise.all([
    db
      .select({
        campaignId: messages.campaignId,
        status: messages.status,
        count: sql<number>`count(*)`,
      })
      .from(messages)
      .where(eq(messages.workspaceId, ws.workspaceId))
      .groupBy(messages.campaignId, messages.status),
    db
      .select({
        campaignId: linkClicks.campaignId,
        count: sql<number>`count(*)`,
      })
      .from(linkClicks)
      .where(eq(linkClicks.workspaceId, ws.workspaceId))
      .groupBy(linkClicks.campaignId),
    db
      .select()
      .from(trackedLinks)
      .where(eq(trackedLinks.workspaceId, ws.workspaceId)),
  ]);

  const data = rows.map(({ campaign, accountUsername, followVerificationSupported }) => {
    let sent = 0;
    let failed = 0;
    for (const s of msgStats) {
      if (s.campaignId !== campaign.id) continue;
      if (s.status === "SENT" || s.status === "DELIVERED") sent += Number(s.count);
      if (s.status === "FAILED") failed += Number(s.count);
    }
    const clicks = Number(
      clickStats.find((cl) => cl.campaignId === campaign.id)?.count ?? 0
    );
    const ctr = sent > 0 ? Number(((clicks / sent) * 100).toFixed(1)) : 0;

    return {
      ...campaign,
      keywords: JSON.parse(campaign.keywordsJson) as string[],
      publicReplyTemplates: JSON.parse(campaign.publicReplyTemplatesJson) as string[],
      accountUsername,
      followVerificationSupported,
      trackedLinks: links.filter((l) => l.campaignId === campaign.id),
      stats: { sent, failed, clicks, ctr },
    };
  });

  return c.json({ success: true, data });
});

campaignRoutes.get("/:id", requireWorkspace, async (c) => {
  const ws = c.get("workspace")!;
  const id = c.req.param("id")!;
  const db = createDb(c.env.DB);

  const rows = await db
    .select()
    .from(campaigns)
    .where(and(eq(campaigns.id, id), eq(campaigns.workspaceId, ws.workspaceId)))
    .limit(1);

  if (!rows.length) {
    return c.json({ success: false, error: "Campaign not found" }, 404);
  }
  const campaign = rows[0];

  const [nodes, edges, links] = await Promise.all([
    db.select().from(workflowNodes).where(eq(workflowNodes.campaignId, id)),
    db.select().from(workflowEdges).where(eq(workflowEdges.campaignId, id)),
    db.select().from(trackedLinks).where(eq(trackedLinks.campaignId, id)),
  ]);

  return c.json({
    success: true,
    data: {
      ...campaign,
      keywords: JSON.parse(campaign.keywordsJson) as string[],
      publicReplyTemplates: JSON.parse(campaign.publicReplyTemplatesJson) as string[],
      nodes: nodes.map((n) => ({
        nodeKey: n.nodeKey,
        nodeType: n.nodeType,
        label: n.label,
        positionX: n.positionX,
        positionY: n.positionY,
        config: JSON.parse(n.configJson),
      })),
      edges: edges.map((e) => ({
        sourceNodeKey: e.sourceNodeKey,
        targetNodeKey: e.targetNodeKey,
        sourceHandle: e.sourceHandle,
        label: e.label,
      })),
      trackedLinks: links,
    },
  });
});

campaignRoutes.post("/", requireWorkspace, requireRole("ADMIN"), async (c) => {
  const ws = c.get("workspace")!;
  const user = c.get("user")!;
  const db = createDb(c.env.DB);

  const body = await c.req.json().catch(() => null);
  const parsed = createCampaignSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      { success: false, error: "Invalid campaign data", details: parsed.error.flatten() },
      400
    );
  }

  const input = parsed.data;
  if (input.matchMode !== "ANY") {
    const validKeywords = input.keywords.filter((k) => Boolean(stripSpecialCharacters(k)));
    if (validKeywords.length === 0) {
      return c.json(
        { success: false, error: "Provide at least one valid keyword or choose ANY match mode." },
        400
      );
    }
  }

  const accRows = await db
    .select()
    .from(instagramAccounts)
    .where(
      and(
        eq(instagramAccounts.id, input.instagramAccountId),
        eq(instagramAccounts.workspaceId, ws.workspaceId)
      )
    )
    .limit(1);

  if (!accRows.length) {
    return c.json({ success: false, error: "Instagram account not found" }, 404);
  }
  const acc = accRows[0];

  const followAllowed = acc.followVerificationSupported
    ? input.followVerificationEnabled
    : false;

  const now = Date.now();
  const campaignId = randomId("cmp");
  const reportShareSlug = randomSlug(10);

  await db.insert(campaigns).values({
    id: campaignId,
    workspaceId: ws.workspaceId,
    instagramAccountId: input.instagramAccountId,
    name: input.name,
    description: input.description ?? null,
    goal: input.goal ?? null,
    status: input.status,
    triggerType: input.triggerType,
    postId: input.triggerType === "ALL_POSTS" ? "ALL_POSTS" : input.postId,
    postUrl: input.postUrl ?? null,
    postThumbnailUrl: input.postThumbnailUrl ?? null,
    postCaption: input.postCaption ?? null,
    matchMode: input.matchMode,
    caseSensitive: input.caseSensitive,
    keywordsJson: JSON.stringify(input.keywords),
    publicReplyEnabled: input.publicReplyEnabled,
    publicReplyTemplatesJson: JSON.stringify(input.publicReplyTemplates),
    dmMessage: input.dmMessage,
    followVerificationEnabled: followAllowed,
    followPromptMessage: input.followPromptMessage ?? null,
    reportShareSlug,
    reportShareEnabled: true,
    createdAt: now,
    updatedAt: now,
  });

  if (input.trackedDestinationUrl) {
    await db.insert(trackedLinks).values({
      id: randomId("lnk"),
      workspaceId: ws.workspaceId,
      campaignId,
      slug: randomSlug(8),
      label: input.trackedLinkLabel || `${input.name} link`,
      linkType: input.trackedLinkType,
      destinationUrl: input.trackedDestinationUrl,
      clickCount: 0,
      createdAt: now,
      updatedAt: now,
    });
  }

  const graph =
    input.nodes && input.nodes.length > 0
      ? {
          nodes: input.nodes as WorkflowNodeDTO[],
          edges: (input.edges ?? []) as WorkflowEdgeDTO[],
        }
      : buildDefaultWorkflowGraph({
          postId: input.triggerType === "ALL_POSTS" ? "ALL_POSTS" : input.postId,
          keywords: input.keywords,
          matchMode: input.matchMode,
          publicReplyEnabled: input.publicReplyEnabled,
          publicReplyText: input.publicReplyTemplates[0],
          dmMessage: input.dmMessage,
          linkUrl: input.trackedDestinationUrl ?? undefined,
          linkType: input.trackedLinkType,
          followVerificationEnabled: followAllowed,
          followPromptMessage: input.followPromptMessage ?? undefined,
        });

  await syncCampaignGraphAndTriggers(db, {
    workspaceId: ws.workspaceId,
    campaignId,
    instagramAccountId: input.instagramAccountId,
    postId: input.triggerType === "ALL_POSTS" ? "ALL_POSTS" : input.postId,
    matchMode: input.matchMode,
    caseSensitive: input.caseSensitive,
    keywords: input.keywords,
    nodes: graph.nodes,
    edges: graph.edges,
  });

  await writeAuditLog(c.env.DB, {
    workspaceId: ws.workspaceId,
    userId: user.id,
    category: "CAMPAIGN",
    action: "CAMPAIGN_CREATED",
    message: `Created campaign "${input.name}"`,
  });

  return c.json({ success: true, data: { id: campaignId, reportShareSlug } }, 201);
});

campaignRoutes.patch("/:id", requireWorkspace, requireRole("ADMIN"), async (c) => {
  const ws = c.get("workspace")!;
  const user = c.get("user")!;
  const id = c.req.param("id")!;
  const db = createDb(c.env.DB);

  const existingRows = await db
    .select()
    .from(campaigns)
    .where(and(eq(campaigns.id, id), eq(campaigns.workspaceId, ws.workspaceId)))
    .limit(1);

  if (!existingRows.length) {
    return c.json({ success: false, error: "Campaign not found" }, 404);
  }
  const existing = existingRows[0];

  const body = await c.req.json().catch(() => null);
  const parsed = updateCampaignSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      { success: false, error: "Invalid update payload", details: parsed.error.flatten() },
      400
    );
  }

  const input = parsed.data;
  const now = Date.now();
  const nextKeywords = input.keywords ?? (JSON.parse(existing.keywordsJson) as string[]);
  const nextMatchMode = (input.matchMode ?? existing.matchMode) as MatchMode;
  const nextPostId =
    input.triggerType === "ALL_POSTS"
      ? "ALL_POSTS"
      : input.postId ?? existing.postId;

  await db
    .update(campaigns)
    .set({
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.description !== undefined ? { description: input.description } : {}),
      ...(input.goal !== undefined ? { goal: input.goal } : {}),
      ...(input.status !== undefined ? { status: input.status } : {}),
      ...(input.triggerType !== undefined ? { triggerType: input.triggerType } : {}),
      postId: nextPostId,
      ...(input.postUrl !== undefined ? { postUrl: input.postUrl } : {}),
      ...(input.postThumbnailUrl !== undefined
        ? { postThumbnailUrl: input.postThumbnailUrl }
        : {}),
      ...(input.matchMode !== undefined ? { matchMode: input.matchMode } : {}),
      ...(input.caseSensitive !== undefined
        ? { caseSensitive: input.caseSensitive }
        : {}),
      ...(input.keywords !== undefined
        ? { keywordsJson: JSON.stringify(input.keywords) }
        : {}),
      ...(input.publicReplyEnabled !== undefined
        ? { publicReplyEnabled: input.publicReplyEnabled }
        : {}),
      ...(input.publicReplyTemplates !== undefined
        ? { publicReplyTemplatesJson: JSON.stringify(input.publicReplyTemplates) }
        : {}),
      ...(input.dmMessage !== undefined ? { dmMessage: input.dmMessage } : {}),
      ...(input.followVerificationEnabled !== undefined
        ? { followVerificationEnabled: input.followVerificationEnabled }
        : {}),
      ...(input.followPromptMessage !== undefined
        ? { followPromptMessage: input.followPromptMessage }
        : {}),
      updatedAt: now,
    })
    .where(eq(campaigns.id, id));

  if (input.nodes && input.edges) {
    await syncCampaignGraphAndTriggers(db, {
      workspaceId: ws.workspaceId,
      campaignId: id,
      instagramAccountId: input.instagramAccountId ?? existing.instagramAccountId,
      postId: nextPostId,
      matchMode: nextMatchMode,
      caseSensitive: input.caseSensitive ?? existing.caseSensitive,
      keywords: nextKeywords,
      nodes: input.nodes as WorkflowNodeDTO[],
      edges: input.edges as WorkflowEdgeDTO[],
    });
  }

  await writeAuditLog(c.env.DB, {
    workspaceId: ws.workspaceId,
    userId: user.id,
    category: "CAMPAIGN",
    action: "CAMPAIGN_UPDATED",
    message: `Updated campaign "${input.name ?? existing.name}"`,
  });

  return c.json({ success: true });
});

campaignRoutes.post("/:id/duplicate", requireWorkspace, requireRole("ADMIN"), async (c) => {
  const ws = c.get("workspace")!;
  const user = c.get("user")!;
  const id = c.req.param("id")!;
  const db = createDb(c.env.DB);

  const rows = await db
    .select()
    .from(campaigns)
    .where(and(eq(campaigns.id, id), eq(campaigns.workspaceId, ws.workspaceId)))
    .limit(1);

  if (!rows.length) {
    return c.json({ success: false, error: "Campaign not found" }, 404);
  }
  const src = rows[0];
  const now = Date.now();
  const newId = randomId("cmp");

  await db.insert(campaigns).values({
    ...src,
    id: newId,
    name: `${src.name} (Copy)`,
    status: "PAUSED",
    reportShareSlug: randomSlug(10),
    createdAt: now,
    updatedAt: now,
  });

  const [nodes, edges, links] = await Promise.all([
    db.select().from(workflowNodes).where(eq(workflowNodes.campaignId, id)),
    db.select().from(workflowEdges).where(eq(workflowEdges.campaignId, id)),
    db.select().from(trackedLinks).where(eq(trackedLinks.campaignId, id)),
  ]);

  for (const n of nodes) {
    await db.insert(workflowNodes).values({
      ...n,
      id: randomId("wnd"),
      campaignId: newId,
      createdAt: now,
    });
  }
  for (const e of edges) {
    await db.insert(workflowEdges).values({
      ...e,
      id: randomId("wed"),
      campaignId: newId,
      createdAt: now,
    });
  }
  for (const l of links) {
    await db.insert(trackedLinks).values({
      ...l,
      id: randomId("lnk"),
      campaignId: newId,
      slug: randomSlug(8),
      clickCount: 0,
      createdAt: now,
      updatedAt: now,
    });
  }

  await writeAuditLog(c.env.DB, {
    workspaceId: ws.workspaceId,
    userId: user.id,
    category: "CAMPAIGN",
    action: "CAMPAIGN_DUPLICATED",
    message: `Duplicated campaign "${src.name}"`,
  });

  return c.json({ success: true, data: { id: newId } }, 201);
});

campaignRoutes.delete("/:id", requireWorkspace, requireRole("ADMIN"), async (c) => {
  const ws = c.get("workspace")!;
  const user = c.get("user")!;
  const id = c.req.param("id")!;
  const db = createDb(c.env.DB);

  const rows = await db
    .select({ id: campaigns.id, name: campaigns.name })
    .from(campaigns)
    .where(and(eq(campaigns.id, id), eq(campaigns.workspaceId, ws.workspaceId)))
    .limit(1);

  if (!rows.length) {
    return c.json({ success: false, error: "Campaign not found" }, 404);
  }

  await db.delete(campaigns).where(eq(campaigns.id, id));
  await writeAuditLog(c.env.DB, {
    workspaceId: ws.workspaceId,
    userId: user.id,
    category: "CAMPAIGN",
    action: "CAMPAIGN_DELETED",
    message: `Deleted campaign "${rows[0].name}"`,
  });

  return c.json({ success: true });
});

export default campaignRoutes;
