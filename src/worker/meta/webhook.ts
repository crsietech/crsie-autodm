export interface WebhookCommentEvent {
  instagramAccountId: string;
  commentId: string;
  commentText: string;
  commenterIgsid: string;
  commenterUsername?: string;
  mediaId: string;
  timestampMs: number;
}

export interface WebhookMessagingEvent {
  instagramAccountId: string;
  senderIgsid: string;
  recipientIgsid: string;
  messageId?: string;
  text?: string;
  quickReplyPayload?: string;
  postbackPayload?: string;
  timestampMs: number;
}

interface RawWebhookPayload {
  object?: string;
  entry?: Array<{
    id?: string;
    time?: number;
    changes?: Array<{
      field?: string;
      value?: {
        id?: string;
        comment_id?: string;
        text?: string;
        from?: { id?: string; username?: string };
        media?: { id?: string };
        media_id?: string;
      };
    }>;
    messaging?: Array<{
      sender?: { id?: string };
      recipient?: { id?: string };
      timestamp?: number;
      message?: {
        mid?: string;
        text?: string;
        is_echo?: boolean;
        quick_reply?: { payload?: string };
      };
      postback?: {
        mid?: string;
        title?: string;
        payload?: string;
      };
    }>;
  }>;
}

export function parseCommentEvents(payload: unknown): WebhookCommentEvent[] {
  const data = payload as RawWebhookPayload;
  if (data?.object !== "instagram" || !Array.isArray(data.entry)) {
    return [];
  }

  const events: WebhookCommentEvent[] = [];
  for (const entry of data.entry) {
    if (!entry?.id || typeof entry.id !== "string" || !Array.isArray(entry.changes)) {
      continue;
    }

    for (const change of entry.changes) {
      if (change?.field !== "comments") continue;
      const val = change.value;
      const commentId = val?.id ?? val?.comment_id;
      const mediaId = val?.media?.id ?? val?.media_id;
      const commenterIgsid = val?.from?.id;

      if (
        !commentId ||
        !mediaId ||
        !commenterIgsid ||
        typeof commentId !== "string" ||
        typeof mediaId !== "string" ||
        typeof commenterIgsid !== "string" ||
        commenterIgsid === entry.id ||
        (val?.text != null && typeof val.text !== "string")
      ) {
        continue;
      }

      events.push({
        instagramAccountId: entry.id,
        commentId,
        commentText: val?.text ?? "",
        commenterIgsid,
        commenterUsername:
          typeof val?.from?.username === "string" ? val.from.username : undefined,
        mediaId,
        timestampMs:
          typeof entry.time === "number" ? entry.time * 1000 : Date.now(),
      });
    }
  }

  return events;
}

export function parseMessagingEvents(payload: unknown): WebhookMessagingEvent[] {
  const data = payload as RawWebhookPayload;
  if (data?.object !== "instagram" || !Array.isArray(data.entry)) {
    return [];
  }

  const events: WebhookMessagingEvent[] = [];
  for (const entry of data.entry) {
    if (!entry?.id || typeof entry.id !== "string" || !Array.isArray(entry.messaging)) {
      continue;
    }

    for (const msgEvent of entry.messaging) {
      const senderIgsid = msgEvent?.sender?.id;
      const recipientIgsid = msgEvent?.recipient?.id;
      if (!senderIgsid || !recipientIgsid) continue;

      // Ignore outbound echoes from our own professional account
      if (msgEvent.message?.is_echo || senderIgsid === entry.id) {
        continue;
      }

      const text = msgEvent.message?.text ?? msgEvent.postback?.title;
      const quickReplyPayload = msgEvent.message?.quick_reply?.payload;
      const postbackPayload = msgEvent.postback?.payload;
      const messageId = msgEvent.message?.mid ?? msgEvent.postback?.mid;

      if (!text && !quickReplyPayload && !postbackPayload) continue;

      events.push({
        instagramAccountId: entry.id,
        senderIgsid,
        recipientIgsid,
        messageId,
        text,
        quickReplyPayload,
        postbackPayload,
        timestampMs:
          typeof msgEvent.timestamp === "number"
            ? msgEvent.timestamp
            : Date.now(),
      });
    }
  }

  return events;
}
