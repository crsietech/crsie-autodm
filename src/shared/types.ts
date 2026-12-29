export type WorkspaceRole = "OWNER" | "ADMIN" | "MEMBER";

export type CampaignStatus = "ACTIVE" | "PAUSED" | "DRAFT";
export type MatchMode = "EXACT" | "CONTAINS" | "ANY";
export type TriggerType = "SPECIFIC_POST" | "ALL_POSTS";

export type WorkflowNodeType =
  | "TRIGGER"
  | "PUBLIC_REPLY"
  | "CONDITION"
  | "MESSAGE"
  | "BUTTONS"
  | "DELAY"
  | "FOLLOW_CHECK"
  | "LINK_DELIVERY"
  | "END";

export interface QuickReplyItem {
  title: string; // Max 20 chars per Meta spec
  payload: string;
}

export interface ButtonItem {
  type: "web_url" | "postback";
  title: string; // Max 20 chars per Meta spec
  url?: string;
  payload?: string;
}

export interface WorkflowNodeConfig {
  // TRIGGER
  postId?: string;
  matchMode?: MatchMode;
  caseSensitive?: boolean;
  keywords?: string[];
  excludeKeywords?: string[];
  // PUBLIC_REPLY
  replyTemplates?: string[];
  // CONDITION
  conditionField?: "KEYWORD" | "IS_FOLLOWER" | "HAS_24H_WINDOW";
  conditionValue?: string;
  // MESSAGE / BUTTONS / LINK_DELIVERY
  text?: string;
  quickReplies?: QuickReplyItem[];
  buttons?: ButtonItem[];
  linkUrl?: string;
  linkLabel?: string;
  linkType?: "WEBSITE" | "PDF" | "CALENDAR" | "CHECKOUT";
  trackedLinkSlug?: string;
  // DELAY
  delaySeconds?: number;
  // FOLLOW_CHECK
  followPromptText?: string;
  skipIfUnsupported?: boolean;
}

export interface WorkflowNodeDTO {
  nodeKey: string;
  nodeType: WorkflowNodeType;
  label: string;
  positionX: number;
  positionY: number;
  config: WorkflowNodeConfig;
}

export interface WorkflowEdgeDTO {
  sourceNodeKey: string;
  targetNodeKey: string;
  sourceHandle: string;
  label?: string | null;
}

export interface QueueJobPayload {
  jobId: string;
  workspaceId: string;
  instagramAccountId: string;
  campaignId?: string;
  commentId?: string;
  jobType: "COMMENT_WORKFLOW" | "WORKFLOW_STEP" | "OUTBOUND_DM";
  nextNodeKey?: string;
  contactId?: string;
  commenterIgsid?: string;
  commenterUsername?: string;
  commentText?: string;
  matchedKeyword?: string;
  conversationId?: string;
  messageBody?: string;
  quickReplies?: QuickReplyItem[];
  buttons?: ButtonItem[];
}
