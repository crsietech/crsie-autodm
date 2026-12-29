import { sql } from "drizzle-orm";
import {
  sqliteTable,
  text,
  integer,
  real,
  uniqueIndex,
  index,
} from "drizzle-orm/sqlite-core";

export const users = sqliteTable(
  "users",
  {
    id: text("id").primaryKey(),
    email: text("email").notNull(),
    name: text("name"),
    passwordHash: text("password_hash").notNull(),
    isSuperAdmin: integer("is_super_admin", { mode: "boolean" })
      .notNull()
      .default(false),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [uniqueIndex("users_email_unique").on(table.email)]
);

export const sessions = sqliteTable(
  "sessions",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull(),
    expiresAt: integer("expires_at").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [
    uniqueIndex("sessions_token_hash_unique").on(table.tokenHash),
    index("sessions_user_id_idx").on(table.userId),
  ]
);

export const workspaces = sqliteTable(
  "workspaces",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    ownerId: text("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    pollIntervalMinutes: integer("poll_interval_minutes").notNull().default(30),
    pollingEnabled: integer("polling_enabled", { mode: "boolean" })
      .notNull()
      .default(false),
    dailyDmLimit: integer("daily_dm_limit").notNull().default(500),
    hourlyDmLimit: integer("hourly_dm_limit").notNull().default(150),
    dailyApiCallLimit: integer("daily_api_call_limit").notNull().default(2000),
    usageDate: text("usage_date").notNull(),
    dmsSentToday: integer("dms_sent_today").notNull().default(0),
    apiCallsToday: integer("api_calls_today").notNull().default(0),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [
    uniqueIndex("workspaces_slug_unique").on(table.slug),
    index("workspaces_owner_id_idx").on(table.ownerId),
  ]
);

export const workspaceMembers = sqliteTable(
  "workspace_members",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: text("role").notNull().default("OWNER"), // OWNER | ADMIN | MEMBER
    createdAt: integer("created_at").notNull(),
  },
  (table) => [
    uniqueIndex("workspace_members_ws_user_unique").on(
      table.workspaceId,
      table.userId
    ),
    index("workspace_members_user_id_idx").on(table.userId),
  ]
);

export const instagramAccounts = sqliteTable(
  "instagram_accounts",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    instagramId: text("instagram_id").notNull(),
    username: text("username").notNull(),
    name: text("name"),
    profilePictureUrl: text("profile_picture_url"),
    accountType: text("account_type"),
    encryptedAccessToken: text("encrypted_access_token").notNull(),
    tokenExpiresAt: integer("token_expires_at"),
    tokenStatus: text("token_status").notNull().default("VALID"), // VALID | EXPIRING_SOON | EXPIRED | REVOKED
    webhookSubscribed: integer("webhook_subscribed", { mode: "boolean" })
      .notNull()
      .default(false),
    followVerificationSupported: integer("follow_verification_supported", {
      mode: "boolean",
    })
      .notNull()
      .default(true),
    lastPolledAt: integer("last_polled_at"),
    lastError: text("last_error"),
    connectedAt: integer("connected_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [
    uniqueIndex("instagram_accounts_ig_id_unique").on(table.instagramId),
    index("instagram_accounts_ws_idx").on(table.workspaceId),
    index("instagram_accounts_expiry_idx").on(table.tokenExpiresAt),
  ]
);

export const campaigns = sqliteTable(
  "campaigns",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    instagramAccountId: text("instagram_account_id")
      .notNull()
      .references(() => instagramAccounts.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description"),
    goal: text("goal"),
    status: text("status").notNull().default("ACTIVE"), // ACTIVE | PAUSED | DRAFT
    triggerType: text("trigger_type").notNull().default("SPECIFIC_POST"), // SPECIFIC_POST | ALL_POSTS
    postId: text("post_id").notNull(),
    postUrl: text("post_url"),
    postThumbnailUrl: text("post_thumbnail_url"),
    postCaption: text("post_caption"),
    matchMode: text("match_mode").notNull().default("EXACT"), // EXACT | CONTAINS | ANY
    caseSensitive: integer("case_sensitive", { mode: "boolean" })
      .notNull()
      .default(false),
    keywordsJson: text("keywords_json").notNull().default("[]"),
    publicReplyEnabled: integer("public_reply_enabled", { mode: "boolean" })
      .notNull()
      .default(false),
    publicReplyTemplatesJson: text("public_reply_templates_json")
      .notNull()
      .default("[]"),
    dmMessage: text("dm_message").notNull(),
    followVerificationEnabled: integer("follow_verification_enabled", {
      mode: "boolean",
    })
      .notNull()
      .default(false),
    followPromptMessage: text("follow_prompt_message"),
    reportShareSlug: text("report_share_slug"),
    reportShareEnabled: integer("report_share_enabled", { mode: "boolean" })
      .notNull()
      .default(true),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [
    uniqueIndex("campaigns_report_slug_unique").on(table.reportShareSlug),
    index("campaigns_ws_idx").on(table.workspaceId),
    index("campaigns_ig_acc_idx").on(table.instagramAccountId),
    index("campaigns_post_idx").on(table.postId),
    index("campaigns_status_idx").on(table.status),
  ]
);

export const triggers = sqliteTable(
  "triggers",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    campaignId: text("campaign_id")
      .notNull()
      .references(() => campaigns.id, { onDelete: "cascade" }),
    instagramAccountId: text("instagram_account_id")
      .notNull()
      .references(() => instagramAccounts.id, { onDelete: "cascade" }),
    triggerKind: text("trigger_kind").notNull().default("COMMENT"), // COMMENT | DM_KEYWORD
    postId: text("post_id").notNull(),
    matchMode: text("match_mode").notNull().default("EXACT"),
    caseSensitive: integer("case_sensitive", { mode: "boolean" })
      .notNull()
      .default(false),
    keywordsJson: text("keywords_json").notNull().default("[]"),
    excludeKeywordsJson: text("exclude_keywords_json").notNull().default("[]"),
    isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [
    index("triggers_campaign_idx").on(table.campaignId),
    index("triggers_ig_post_idx").on(table.instagramAccountId, table.postId),
  ]
);

export const workflowNodes = sqliteTable(
  "workflow_nodes",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    campaignId: text("campaign_id")
      .notNull()
      .references(() => campaigns.id, { onDelete: "cascade" }),
    nodeKey: text("node_key").notNull(),
    nodeType: text("node_type").notNull(), // TRIGGER | PUBLIC_REPLY | CONDITION | MESSAGE | BUTTONS | DELAY | FOLLOW_CHECK | LINK_DELIVERY | END
    label: text("label").notNull(),
    positionX: real("position_x").notNull().default(0),
    positionY: real("position_y").notNull().default(0),
    configJson: text("config_json").notNull().default("{}"),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [
    uniqueIndex("workflow_nodes_campaign_key_unique").on(
      table.campaignId,
      table.nodeKey
    ),
    index("workflow_nodes_ws_idx").on(table.workspaceId),
  ]
);

export const workflowEdges = sqliteTable(
  "workflow_edges",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    campaignId: text("campaign_id")
      .notNull()
      .references(() => campaigns.id, { onDelete: "cascade" }),
    sourceNodeKey: text("source_node_key").notNull(),
    targetNodeKey: text("target_node_key").notNull(),
    sourceHandle: text("source_handle").notNull().default("default"),
    label: text("label"),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [
    uniqueIndex("workflow_edges_unique").on(
      table.campaignId,
      table.sourceNodeKey,
      table.targetNodeKey,
      table.sourceHandle
    ),
    index("workflow_edges_campaign_idx").on(table.campaignId),
  ]
);

export const contacts = sqliteTable(
  "contacts",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    instagramAccountId: text("instagram_account_id")
      .notNull()
      .references(() => instagramAccounts.id, { onDelete: "cascade" }),
    igsid: text("igsid").notNull(),
    username: text("username"),
    name: text("name"),
    isFollower: integer("is_follower", { mode: "boolean" }),
    followCheckedAt: integer("follow_checked_at"),
    lastInteractionAt: integer("last_interaction_at").notNull(),
    lastInboundDmAt: integer("last_inbound_dm_at"),
    tagsJson: text("tags_json").notNull().default("[]"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [
    uniqueIndex("contacts_account_igsid_unique").on(
      table.instagramAccountId,
      table.igsid
    ),
    index("contacts_ws_idx").on(table.workspaceId),
    index("contacts_username_idx").on(table.username),
  ]
);

export const comments = sqliteTable(
  "comments",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    instagramAccountId: text("instagram_account_id")
      .notNull()
      .references(() => instagramAccounts.id, { onDelete: "cascade" }),
    campaignId: text("campaign_id").references(() => campaigns.id, {
      onDelete: "set null",
    }),
    contactId: text("contact_id").references(() => contacts.id, {
      onDelete: "set null",
    }),
    commentId: text("comment_id").notNull(),
    mediaId: text("media_id").notNull(),
    commenterIgsid: text("commenter_igsid").notNull(),
    commenterUsername: text("commenter_username"),
    commentText: text("comment_text").notNull(),
    matchedKeyword: text("matched_keyword"),
    publicReplyStatus: text("public_reply_status").notNull().default("NONE"), // NONE | PENDING | SENT | FAILED
    publicReplyId: text("public_reply_id"),
    source: text("source").notNull().default("WEBHOOK"), // WEBHOOK | POLL
    commentedAt: integer("commented_at").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [
    uniqueIndex("comments_account_comment_unique").on(
      table.instagramAccountId,
      table.commentId
    ),
    index("comments_ws_idx").on(table.workspaceId),
    index("comments_campaign_idx").on(table.campaignId),
  ]
);

export const conversations = sqliteTable(
  "conversations",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    instagramAccountId: text("instagram_account_id")
      .notNull()
      .references(() => instagramAccounts.id, { onDelete: "cascade" }),
    contactId: text("contact_id")
      .notNull()
      .references(() => contacts.id, { onDelete: "cascade" }),
    igConversationId: text("ig_conversation_id"),
    lastMessagePreview: text("last_message_preview"),
    lastMessageAt: integer("last_message_at").notNull(),
    windowExpiresAt: integer("window_expires_at"),
    unreadCount: integer("unread_count").notNull().default(0),
    status: text("status").notNull().default("OPEN"), // OPEN | CLOSED
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [
    uniqueIndex("conversations_account_contact_unique").on(
      table.instagramAccountId,
      table.contactId
    ),
    index("conversations_ws_last_msg_idx").on(
      table.workspaceId,
      table.lastMessageAt
    ),
  ]
);

export const messages = sqliteTable(
  "messages",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    instagramAccountId: text("instagram_account_id")
      .notNull()
      .references(() => instagramAccounts.id, { onDelete: "cascade" }),
    conversationId: text("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    campaignId: text("campaign_id").references(() => campaigns.id, {
      onDelete: "set null",
    }),
    commentId: text("comment_id"),
    igMessageId: text("ig_message_id"),
    direction: text("direction").notNull(), // INBOUND | OUTBOUND
    messageType: text("message_type").notNull(), // PRIVATE_REPLY | DM | QUICK_REPLY | BUTTON_TEMPLATE | MEDIA_LINK | PUBLIC_REPLY
    body: text("body").notNull(),
    payloadJson: text("payload_json"),
    status: text("status").notNull().default("QUEUED"), // QUEUED | SENT | DELIVERED | FAILED | SKIPPED
    errorCode: text("error_code"),
    errorMessage: text("error_message"),
    sentAt: integer("sent_at"),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [
    uniqueIndex("messages_campaign_comment_type_unique")
      .on(table.campaignId, table.commentId, table.messageType)
      .where(sql`${table.commentId} IS NOT NULL AND ${table.campaignId} IS NOT NULL`),
    uniqueIndex("messages_account_ig_msg_unique")
      .on(table.instagramAccountId, table.igMessageId)
      .where(sql`${table.igMessageId} IS NOT NULL`),
    index("messages_conversation_idx").on(table.conversationId, table.createdAt),
    index("messages_ws_status_idx").on(table.workspaceId, table.status),
  ]
);

export const deliveryJobs = sqliteTable(
  "delivery_jobs",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    instagramAccountId: text("instagram_account_id")
      .notNull()
      .references(() => instagramAccounts.id, { onDelete: "cascade" }),
    campaignId: text("campaign_id").references(() => campaigns.id, {
      onDelete: "set null",
    }),
    contactId: text("contact_id").references(() => contacts.id, {
      onDelete: "set null",
    }),
    commentId: text("comment_id"),
    idempotencyKey: text("idempotency_key").notNull(),
    jobType: text("job_type").notNull(), // COMMENT_WORKFLOW | WORKFLOW_STEP | PUBLIC_REPLY | OUTBOUND_DM
    payloadJson: text("payload_json").notNull(),
    status: text("status").notNull().default("PENDING"), // PENDING | PROCESSING | COMPLETED | FAILED | DEAD_LETTER | SKIPPED_QUOTA | SKIPPED_WINDOW
    attempts: integer("attempts").notNull().default(0),
    maxAttempts: integer("max_attempts").notNull().default(3),
    nextRunAt: integer("next_run_at"),
    lastError: text("last_error"),
    ambiguousResponse: integer("ambiguous_response", { mode: "boolean" })
      .notNull()
      .default(false),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [
    uniqueIndex("delivery_jobs_idempotency_unique").on(table.idempotencyKey),
    index("delivery_jobs_ws_status_idx").on(table.workspaceId, table.status),
    index("delivery_jobs_next_run_idx").on(table.status, table.nextRunAt),
  ]
);

export const trackedLinks = sqliteTable(
  "tracked_links",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    campaignId: text("campaign_id").references(() => campaigns.id, {
      onDelete: "set null",
    }),
    slug: text("slug").notNull(),
    label: text("label"),
    linkType: text("link_type").notNull().default("WEBSITE"), // WEBSITE | PDF | CALENDAR | CHECKOUT
    destinationUrl: text("destination_url").notNull(),
    clickCount: integer("click_count").notNull().default(0),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [
    uniqueIndex("tracked_links_slug_unique").on(table.slug),
    index("tracked_links_ws_idx").on(table.workspaceId),
    index("tracked_links_campaign_idx").on(table.campaignId),
  ]
);

export const linkClicks = sqliteTable(
  "link_clicks",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    trackedLinkId: text("tracked_link_id")
      .notNull()
      .references(() => trackedLinks.id, { onDelete: "cascade" }),
    campaignId: text("campaign_id").references(() => campaigns.id, {
      onDelete: "set null",
    }),
    instagramAccountId: text("instagram_account_id").references(
      () => instagramAccounts.id,
      { onDelete: "set null" }
    ),
    ipHash: text("ip_hash"),
    userAgent: text("user_agent"),
    referrer: text("referrer"),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [
    index("link_clicks_ws_created_idx").on(table.workspaceId, table.createdAt),
    index("link_clicks_link_idx").on(table.trackedLinkId),
  ]
);

export const messageTemplates = sqliteTable(
  "message_templates",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id").references(() => workspaces.id, {
      onDelete: "cascade",
    }),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    category: text("category").notNull(),
    description: text("description").notNull(),
    keywordsJson: text("keywords_json").notNull().default("[]"),
    matchMode: text("match_mode").notNull().default("EXACT"),
    dmMessage: text("dm_message").notNull(),
    publicReplyText: text("public_reply_text"),
    buttonsJson: text("buttons_json").notNull().default("[]"),
    quickRepliesJson: text("quick_replies_json").notNull().default("[]"),
    workflowGraphJson: text("workflow_graph_json"),
    isSystem: integer("is_system", { mode: "boolean" })
      .notNull()
      .default(false),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [
    uniqueIndex("message_templates_slug_unique").on(table.slug),
    index("message_templates_ws_idx").on(table.workspaceId),
  ]
);

export const webhookEvents = sqliteTable(
  "webhook_events",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id").references(() => workspaces.id, {
      onDelete: "set null",
    }),
    objectType: text("object_type"),
    eventHash: text("event_hash"),
    payloadJson: text("payload_json").notNull(),
    status: text("status").notNull().default("PENDING"), // PENDING | PROCESSED | FAILED
    errorMessage: text("error_message"),
    createdAt: integer("created_at").notNull(),
    processedAt: integer("processed_at"),
  },
  (table) => [
    index("webhook_events_ws_status_idx").on(table.workspaceId, table.status),
  ]
);

export const auditLogs = sqliteTable(
  "audit_logs",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id").references(() => workspaces.id, {
      onDelete: "set null",
    }),
    userId: text("user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    category: text("category").notNull(), // AUTH | OAUTH | CAMPAIGN | WEBHOOK | DELIVERY | CRON | SECURITY | ADMIN
    level: text("level").notNull().default("INFO"), // INFO | WARN | ERROR
    action: text("action").notNull(),
    message: text("message").notNull(),
    metadataJson: text("metadata_json"),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [
    index("audit_logs_ws_created_idx").on(table.workspaceId, table.createdAt),
    index("audit_logs_category_idx").on(table.category, table.level),
  ]
);
