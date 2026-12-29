import { describe, expect, it } from "vitest";
import { renderMessageWithTracking } from "../src/shared/message-renderer";
import { parseCommentEvents, parseMessagingEvents } from "../src/worker/meta/webhook";

describe("Meta webhook parser", () => {
  it("parses comment events and filters out self-comments", () => {
    const events = parseCommentEvents({
      object: "instagram",
      entry: [
        {
          id: "ig_biz_1",
          time: 1735440000,
          changes: [
            {
              field: "comments",
              value: {
                id: "cmt_1",
                text: "LINK please!",
                from: { id: "user_1", username: "maya" },
                media: { id: "media_1" },
              },
            },
            {
              field: "comments",
              value: {
                id: "cmt_self",
                text: "Sent!",
                from: { id: "ig_biz_1", username: "biz" },
                media: { id: "media_1" },
              },
            },
          ],
        },
      ],
    });

    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      instagramAccountId: "ig_biz_1",
      commentId: "cmt_1",
      commentText: "LINK please!",
      commenterIgsid: "user_1",
      commenterUsername: "maya",
      mediaId: "media_1",
    });
  });

  it("parses inbound messaging & quick-reply events while ignoring echoes", () => {
    const events = parseMessagingEvents({
      object: "instagram",
      entry: [
        {
          id: "ig_biz_1",
          messaging: [
            {
              sender: { id: "user_2" },
              recipient: { id: "ig_biz_1" },
              timestamp: 1735440001000,
              message: {
                mid: "mid_1",
                text: "Yes send it!",
                quick_reply: { payload: "SEND_PDF" },
              },
            },
            {
              sender: { id: "ig_biz_1" },
              recipient: { id: "user_2" },
              message: { mid: "mid_echo", text: "echo", is_echo: true },
            },
          ],
        },
      ],
    });

    expect(events).toHaveLength(1);
    expect(events[0].quickReplyPayload).toBe("SEND_PDF");
  });

  it("renders tracked link placeholders and usernames", () => {
    const out = renderMessageWithTracking({
      message: "Hey {username}, grab your guide here: {link}",
      commenterUsername: "maya",
      trackedLinks: [{ slug: "abc123", destinationUrl: "https://example.com/pdf" }],
      baseUrl: "https://autodm.workers.dev",
    });
    expect(out).toBe("Hey maya, grab your guide here: https://autodm.workers.dev/r/abc123");
  });
});
