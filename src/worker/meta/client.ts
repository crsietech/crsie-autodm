import type { ButtonItem, QuickReplyItem } from "../../shared/types";
import type { WorkerEnv } from "../types";

const IG_OAUTH_URL = "https://www.instagram.com/oauth/authorize";
const IG_TOKEN_URL = "https://api.instagram.com/oauth/access_token";
const FB_OAUTH_URL = "https://www.facebook.com/dialog/oauth";
const DEFAULT_TIMEOUT_MS = 12_000;

export class MetaApiError extends Error {
  constructor(
    public readonly code: number,
    public readonly subcode: number | undefined,
    public readonly fbTraceId: string | undefined,
    public readonly httpStatus: number,
    message: string
  ) {
    super(message);
    this.name = "MetaApiError";
  }
}

export class TokenExpiredError extends MetaApiError {
  constructor(message: string, httpStatus = 401, fbTraceId?: string) {
    super(190, undefined, fbTraceId, httpStatus, message);
    this.name = "TokenExpiredError";
  }
}

export class RateLimitError extends MetaApiError {
  constructor(code: number, message: string, httpStatus = 429, fbTraceId?: string) {
    super(code, undefined, fbTraceId, httpStatus, message);
    this.name = "RateLimitError";
  }
}

export class PermissionError extends MetaApiError {
  constructor(code: number, message: string, httpStatus = 403, fbTraceId?: string) {
    super(code, undefined, fbTraceId, httpStatus, message);
    this.name = "PermissionError";
  }
}

/**
 * Thrown on network timeouts, aborted connections, or opaque 5xx responses where
 * Meta may or may not have already delivered the message. Callers MUST NOT
 * blindly auto-retry to prevent duplicate DMs.
 */
export class AmbiguousMetaResponseError extends Error {
  constructor(message: string, public readonly httpStatus?: number) {
    super(message);
    this.name = "AmbiguousMetaResponseError";
  }
}

export interface InstagramUserInfo {
  id: string;
  user_id?: string;
  username: string;
  name?: string;
  account_type?: string;
  profile_picture_url?: string;
}

export interface InstagramMediaItem {
  id: string;
  caption?: string;
  media_type: "IMAGE" | "VIDEO" | "CAROUSEL_ALBUM" | string;
  media_product_type?: "FEED" | "REELS" | "STORY" | string;
  media_url?: string;
  thumbnail_url?: string;
  timestamp: string;
  permalink?: string;
  comments_count?: number;
  like_count?: number;
}

export interface InstagramCommentItem {
  id: string;
  text: string;
  timestamp: string;
  from?: {
    id: string;
    username: string;
  };
}

export interface InstagramConversationItem {
  id: string;
  updated_time: string;
}

export interface InstagramConversationMessage {
  id: string;
  message?: string;
  created_time: string;
  from?: { id?: string; username?: string };
  to?: { data?: Array<{ id?: string; username?: string }> };
}

export function getGraphBase(env: WorkerEnv, accountType?: string | null): string {
  const version = env.META_GRAPH_API_VERSION || "v25.0";
  if (accountType === "UNIFIED_LOGIN") {
    return `https://graph.facebook.com/${version}`;
  }
  return `https://graph.instagram.com/${version}`;
}

export function buildInstagramAuthUrl(params: {
  appId: string;
  redirectUri: string;
  state: string;
}): string {
  const search = new URLSearchParams({
    client_id: params.appId,
    redirect_uri: params.redirectUri,
    scope:
      "instagram_business_basic,instagram_business_manage_comments,instagram_business_manage_messages",
    response_type: "code",
    state: params.state,
  });
  return `${IG_OAUTH_URL}?${search.toString()}`;
}

export function buildUnifiedLoginAuthUrl(params: {
  appId: string;
  configId: string;
  redirectUri: string;
  state: string;
}): string {
  const search = new URLSearchParams({
    client_id: params.appId,
    config_id: params.configId,
    display: "page",
    override_default_response_type: "true",
    redirect_uri: params.redirectUri,
    response_type: "code",
    state: params.state,
  });
  return `${FB_OAUTH_URL}?${search.toString()}`;
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs = DEFAULT_TIMEOUT_MS
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Network error";
    throw new AmbiguousMetaResponseError(
      `Meta API network/timeout error: ${msg}`
    );
  } finally {
    clearTimeout(timer);
  }
}

async function parseMetaJson<T>(
  response: Response,
  isWriteOperation = false
): Promise<T> {
  let rawText: string;
  try {
    rawText = await response.text();
  } catch {
    if (isWriteOperation) {
      throw new AmbiguousMetaResponseError(
        `Failed reading Meta API response body (HTTP ${response.status})`,
        response.status
      );
    }
    throw new MetaApiError(response.status, undefined, undefined, response.status, "Failed reading Meta response");
  }

  let data: Record<string, unknown>;
  try {
    data = JSON.parse(rawText) as Record<string, unknown>;
  } catch {
    if (isWriteOperation && response.status >= 500) {
      throw new AmbiguousMetaResponseError(
        `Opaque HTTP ${response.status} from Meta during write operation`,
        response.status
      );
    }
    throw new MetaApiError(
      response.status,
      undefined,
      undefined,
      response.status,
      `Non-JSON response from Meta (HTTP ${response.status})`
    );
  }

  const errObj = data.error as
    | {
        message?: string;
        code?: number;
        error_subcode?: number;
        fbtrace_id?: string;
      }
    | undefined;

  if (!response.ok || errObj) {
    const code = errObj?.code ?? response.status;
    const subcode = errObj?.error_subcode;
    const traceId = errObj?.fbtrace_id;
    const message = errObj?.message ?? `Meta API HTTP ${response.status}`;

    if (response.status >= 500 && !errObj && isWriteOperation) {
      throw new AmbiguousMetaResponseError(message, response.status);
    }
    if (code === 190) {
      throw new TokenExpiredError(message, response.status, traceId);
    }
    if (code === 4 || code === 17 || code === 32 || code === 368 || response.status === 429) {
      throw new RateLimitError(code, message, response.status, traceId);
    }
    if (code === 10 || code === 100 || code === 200 || code === 230) {
      throw new PermissionError(code, message, response.status, traceId);
    }
    throw new MetaApiError(code, subcode, traceId, response.status, message);
  }

  return data as T;
}

export async function exchangeCodeForShortLivedToken(params: {
  appId: string;
  appSecret: string;
  redirectUri: string;
  code: string;
}): Promise<{ accessToken: string; userId: string }> {
  const body = new URLSearchParams({
    client_id: params.appId,
    client_secret: params.appSecret,
    grant_type: "authorization_code",
    redirect_uri: params.redirectUri,
    code: params.code,
  });

  const response = await fetchWithTimeout(IG_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
  });

  const data = await parseMetaJson<{ access_token: string; user_id: string | number }>(
    response
  );
  return {
    accessToken: data.access_token,
    userId: String(data.user_id),
  };
}

export async function exchangeUnifiedCodeForToken(
  env: WorkerEnv,
  params: {
    appId: string;
    appSecret: string;
    redirectUri: string;
    code: string;
  }
): Promise<{ accessToken: string; expiresIn?: number }> {
  const url = new URL(`${getGraphBase(env, "UNIFIED_LOGIN")}/oauth/access_token`);
  url.searchParams.set("client_id", params.appId);
  url.searchParams.set("client_secret", params.appSecret);
  url.searchParams.set("redirect_uri", params.redirectUri);
  url.searchParams.set("code", params.code);

  const response = await fetchWithTimeout(url.toString());
  const data = await parseMetaJson<{ access_token: string; expires_in?: number }>(
    response
  );
  return {
    accessToken: data.access_token,
    expiresIn: data.expires_in,
  };
}

export async function getUnifiedAssignedInstagramAccounts(
  env: WorkerEnv,
  accessToken: string
): Promise<InstagramUserInfo[]> {
  const base = getGraphBase(env, "UNIFIED_LOGIN");
  const assignedUrl = new URL(`${base}/me/assigned_instagram_accounts`);
  assignedUrl.searchParams.set("fields", "id,username,name,profile_picture_url");
  assignedUrl.searchParams.set("access_token", accessToken);

  try {
    const res = await fetchWithTimeout(assignedUrl.toString());
    const data = await parseMetaJson<{ data?: InstagramUserInfo[] }>(res);
    if (data.data && data.data.length > 0) {
      return data.data.map((acc) => ({
        ...acc,
        id: String(acc.id),
        account_type: "UNIFIED_LOGIN",
      }));
    }
  } catch {
    // Fallback to Page-linked IG business accounts if assigned_instagram_accounts is unavailable
  }

  const pagesUrl = new URL(`${base}/me/accounts`);
  pagesUrl.searchParams.set(
    "fields",
    "instagram_business_account{id,username,name,profile_picture_url}"
  );
  pagesUrl.searchParams.set("access_token", accessToken);

  const pagesRes = await fetchWithTimeout(pagesUrl.toString());
  const pagesData = await parseMetaJson<{
    data?: Array<{ instagram_business_account?: InstagramUserInfo }>;
  }>(pagesRes);

  const found: InstagramUserInfo[] = [];
  for (const page of pagesData.data ?? []) {
    if (page.instagram_business_account?.id) {
      found.push({
        ...page.instagram_business_account,
        id: String(page.instagram_business_account.id),
        account_type: "UNIFIED_LOGIN",
      });
    }
  }
  return found;
}

export async function exchangeForLongLivedToken(
  env: WorkerEnv,
  shortLivedToken: string,
  appSecret: string
): Promise<{ accessToken: string; expiresIn: number }> {
  const url = new URL(`${getGraphBase(env)}/access_token`);
  url.searchParams.set("grant_type", "ig_exchange_token");
  url.searchParams.set("client_secret", appSecret);
  url.searchParams.set("access_token", shortLivedToken);

  const response = await fetchWithTimeout(url.toString());
  const data = await parseMetaJson<{ access_token: string; expires_in?: number }>(response);
  return {
    accessToken: data.access_token,
    expiresIn: data.expires_in ?? 5_184_000,
  };
}

export async function refreshLongLivedToken(
  env: WorkerEnv,
  longLivedToken: string
): Promise<{ accessToken: string; expiresIn: number }> {
  const url = new URL(`${getGraphBase(env)}/refresh_access_token`);
  url.searchParams.set("grant_type", "ig_refresh_token");
  url.searchParams.set("access_token", longLivedToken);

  const response = await fetchWithTimeout(url.toString());
  const data = await parseMetaJson<{ access_token: string; expires_in?: number }>(response);
  return {
    accessToken: data.access_token,
    expiresIn: data.expires_in ?? 5_184_000,
  };
}

export async function getInstagramUserInfo(
  env: WorkerEnv,
  accessToken: string
): Promise<InstagramUserInfo> {
  const url = new URL(`${getGraphBase(env)}/me`);
  url.searchParams.set(
    "fields",
    "id,user_id,username,name,account_type,profile_picture_url"
  );
  url.searchParams.set("access_token", accessToken);

  const response = await fetchWithTimeout(url.toString());
  const data = await parseMetaJson<InstagramUserInfo>(response);
  return {
    ...data,
    id: String(data.user_id || data.id),
  };
}

export async function subscribeAccountWebhooks(
  env: WorkerEnv,
  instagramAccountId: string,
  accessToken: string,
  accountType?: string | null
): Promise<{ success: boolean }> {
  const url = new URL(
    `${getGraphBase(env, accountType)}/${instagramAccountId}/subscribed_apps`
  );
  url.searchParams.set("subscribed_fields", "comments,messages");
  url.searchParams.set("access_token", accessToken);

  const response = await fetchWithTimeout(url.toString(), {
    method: "POST",
  });
  return parseMetaJson<{ success: boolean }>(response);
}

export async function getInstagramMedia(
  env: WorkerEnv,
  accessToken: string,
  limit = 25,
  after?: string,
  instagramAccountId?: string,
  accountType?: string | null
): Promise<{ items: InstagramMediaItem[]; nextCursor?: string }> {
  const base = getGraphBase(env, accountType);
  const path =
    accountType === "UNIFIED_LOGIN" && instagramAccountId
      ? `${base}/${instagramAccountId}/media`
      : `${base}/me/media`;

  const url = new URL(path);
  url.searchParams.set(
    "fields",
    "id,caption,media_type,media_product_type,media_url,thumbnail_url,timestamp,permalink,comments_count,like_count"
  );
  url.searchParams.set("limit", String(Math.min(Math.max(limit, 1), 50)));
  if (after) url.searchParams.set("after", after);
  url.searchParams.set("access_token", accessToken);

  const response = await fetchWithTimeout(url.toString());
  const data = await parseMetaJson<{
    data?: InstagramMediaItem[];
    paging?: { cursors?: { after?: string }; next?: string };
  }>(response);

  return {
    items: data.data ?? [],
    nextCursor: data.paging?.next ? data.paging?.cursors?.after : undefined,
  };
}

export async function getMediaComments(
  env: WorkerEnv,
  accessToken: string,
  mediaId: string,
  limit = 25,
  accountType?: string | null
): Promise<InstagramCommentItem[]> {
  const url = new URL(`${getGraphBase(env, accountType)}/${mediaId}/comments`);
  url.searchParams.set("fields", "id,text,from,timestamp");
  url.searchParams.set("limit", String(Math.min(Math.max(limit, 1), 50)));
  url.searchParams.set("access_token", accessToken);

  const response = await fetchWithTimeout(url.toString());
  const data = await parseMetaJson<{ data?: InstagramCommentItem[] }>(response);
  return data.data ?? [];
}

function buildMessagePayload(params: {
  text: string;
  quickReplies?: QuickReplyItem[];
  buttons?: ButtonItem[];
}) {
  const validButtons = (params.buttons ?? [])
    .filter((b) => b.title.trim().length > 0)
    .slice(0, 3)
    .map((b) =>
      b.type === "web_url"
        ? { type: "web_url", url: b.url, title: b.title.slice(0, 20) }
        : {
            type: "postback",
            title: b.title.slice(0, 20),
            payload: b.payload ?? b.title,
          }
    );

  const validQuickReplies = (params.quickReplies ?? [])
    .filter((q) => q.title.trim().length > 0)
    .slice(0, 13)
    .map((q) => ({
      content_type: "text",
      title: q.title.slice(0, 20),
      payload: q.payload || q.title,
    }));

  if (validButtons.length > 0) {
    return {
      attachment: {
        type: "template",
        payload: {
          template_type: "button",
          text: params.text.slice(0, 640),
          buttons: validButtons,
        },
      },
      ...(validQuickReplies.length > 0 ? { quick_replies: validQuickReplies } : {}),
    };
  }

  return {
    text: params.text.slice(0, 1000),
    ...(validQuickReplies.length > 0 ? { quick_replies: validQuickReplies } : {}),
  };
}

/**
 * Sends a private reply to a comment (1 private reply per comment within 7 days).
 */
export async function sendPrivateReply(
  env: WorkerEnv,
  params: {
    accessToken: string;
    instagramAccountId: string;
    accountType?: string | null;
    commentId: string;
    text: string;
    quickReplies?: QuickReplyItem[];
    buttons?: ButtonItem[];
  }
): Promise<{ recipient_id?: string; message_id: string }> {
  const response = await fetchWithTimeout(
    `${getGraphBase(env, params.accountType)}/${params.instagramAccountId}/messages`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${params.accessToken}`,
      },
      body: JSON.stringify({
        recipient: { comment_id: params.commentId },
        message: buildMessagePayload({
          text: params.text,
          quickReplies: params.quickReplies,
          buttons: params.buttons,
        }),
      }),
    }
  );

  return parseMetaJson<{ recipient_id?: string; message_id: string }>(response, true);
}

/**
 * Sends an outbound DM inside an open 24-hour messaging window.
 */
export async function sendDirectMessage(
  env: WorkerEnv,
  params: {
    accessToken: string;
    instagramAccountId: string;
    accountType?: string | null;
    recipientIgsid: string;
    text: string;
    quickReplies?: QuickReplyItem[];
    buttons?: ButtonItem[];
  }
): Promise<{ recipient_id?: string; message_id: string }> {
  const response = await fetchWithTimeout(
    `${getGraphBase(env, params.accountType)}/${params.instagramAccountId}/messages`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${params.accessToken}`,
      },
      body: JSON.stringify({
        recipient: { id: params.recipientIgsid },
        messaging_type: "RESPONSE",
        message: buildMessagePayload({
          text: params.text,
          quickReplies: params.quickReplies,
          buttons: params.buttons,
        }),
      }),
    }
  );

  return parseMetaJson<{ recipient_id?: string; message_id: string }>(response, true);
}

/**
 * Posts a public reply underneath an Instagram comment.
 */
export async function sendPublicCommentReply(
  env: WorkerEnv,
  params: {
    accessToken: string;
    accountType?: string | null;
    commentId: string;
    message: string;
  }
): Promise<{ id: string }> {
  const url = new URL(
    `${getGraphBase(env, params.accountType)}/${params.commentId}/replies`
  );
  url.searchParams.set("message", params.message.slice(0, 300));
  url.searchParams.set("access_token", params.accessToken);

  const response = await fetchWithTimeout(url.toString(), {
    method: "POST",
  });

  return parseMetaJson<{ id: string }>(response, true);
}

/**
 * Checks whether an IGSID follows the connected business account.
 * Automatically detects unsupported/restricted API responses so the caller can
 * disable follow verification on the account without breaking automations.
 */
export async function checkUserFollowsBusiness(
  env: WorkerEnv,
  params: {
    accessToken: string;
    accountType?: string | null;
    igsid: string;
  }
): Promise<
  | { supported: true; isFollower: boolean; username?: string; name?: string }
  | { supported: false; reason: string }
> {
  const url = new URL(
    `${getGraphBase(env, params.accountType)}/${params.igsid}`
  );
  url.searchParams.set("fields", "id,username,name,is_user_follow_business");
  url.searchParams.set("access_token", params.accessToken);

  try {
    const response = await fetchWithTimeout(url.toString());
    const data = await parseMetaJson<{
      id: string;
      username?: string;
      name?: string;
      is_user_follow_business?: boolean;
    }>(response);

    if (typeof data.is_user_follow_business !== "boolean") {
      return {
        supported: false,
        reason:
          "Meta did not return is_user_follow_business (user consent or eligibility not met)",
      };
    }

    return {
      supported: true,
      isFollower: data.is_user_follow_business,
      username: data.username,
      name: data.name,
    };
  } catch (err) {
    if (err instanceof PermissionError || err instanceof MetaApiError) {
      return {
        supported: false,
        reason: `Follow verification unsupported (${err.code}): ${err.message}`,
      };
    }
    return {
      supported: false,
      reason: err instanceof Error ? err.message : "Follow check unavailable",
    };
  }
}

export async function getInstagramConversations(
  env: WorkerEnv,
  accessToken: string,
  limit = 20,
  instagramAccountId?: string,
  accountType?: string | null
): Promise<InstagramConversationItem[]> {
  const base = getGraphBase(env, accountType);
  const path =
    accountType === "UNIFIED_LOGIN" && instagramAccountId
      ? `${base}/${instagramAccountId}/conversations`
      : `${base}/me/conversations`;
  const url = new URL(path);
  url.searchParams.set("platform", "instagram");
  url.searchParams.set("limit", String(Math.min(Math.max(limit, 1), 50)));
  url.searchParams.set("access_token", accessToken);

  const response = await fetchWithTimeout(url.toString());
  const data = await parseMetaJson<{ data?: InstagramConversationItem[] }>(response);
  return data.data ?? [];
}

export async function getConversationMessages(
  env: WorkerEnv,
  accessToken: string,
  conversationId: string,
  accountType?: string | null
): Promise<InstagramConversationMessage[]> {
  const url = new URL(`${getGraphBase(env, accountType)}/${conversationId}`);
  url.searchParams.set("fields", "messages{id,message,from,to,created_time}");
  url.searchParams.set("access_token", accessToken);

  const response = await fetchWithTimeout(url.toString());
  const data = await parseMetaJson<{
    messages?: { data?: InstagramConversationMessage[] };
  }>(response);
  return data.messages?.data ?? [];
}
