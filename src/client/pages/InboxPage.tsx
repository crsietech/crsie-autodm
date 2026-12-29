import React, { useEffect, useState } from "react";
import { MessageSquare, Send, ShieldAlert } from "lucide-react";
import { apiFetch, ApiError } from "../lib/api";
import { AlertBanner, Badge, Button, Card, PageHeader, Spinner } from "../components/Ui";

interface ConversationRow {
  id: string;
  contactUsername: string | null;
  contactName: string | null;
  contactIgsid: string;
  accountUsername: string;
  lastMessagePreview: string | null;
  lastMessageAt: number;
  windowExpiresAt: number | null;
  windowOpen: boolean;
  unreadCount: number;
}

interface MessageRow {
  id: string;
  direction: "INBOUND" | "OUTBOUND";
  messageType: string;
  body: string;
  status: string;
  createdAt: number;
}

export function InboxPage() {
  const [conversations, setConversations] = useState<ConversationRow[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [messages, setMessages] = useState<MessageRow[]>([]);
  const [replyText, setReplyText] = useState("");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<ConversationRow[]>("/api/inbox/conversations")
      .then((rows) => {
        setConversations(rows);
        if (rows[0]) setSelectedId(rows[0].id);
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (!selectedId) return;
    apiFetch<MessageRow[]>(`/api/inbox/conversations/${selectedId}/messages`)
      .then(setMessages)
      .catch((e) => setError(e.message));
  }, [selectedId]);

  const selected = conversations.find((c) => c.id === selectedId) ?? null;

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedId || !replyText.trim()) return;
    setSending(true);
    setError(null);
    try {
      await apiFetch(`/api/inbox/conversations/${selectedId}/reply`, {
        method: "POST",
        body: JSON.stringify({ text: replyText }),
      });
      setReplyText("");
      const updated = await apiFetch<MessageRow[]>(
        `/api/inbox/conversations/${selectedId}/messages`
      );
      setMessages(updated);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to queue reply");
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Instagram Inbox"
        subtitle="Manage DM threads and quick-reply interactions while respecting Meta's 24-hour messaging window"
      />

      {error && <AlertBanner type="error" message={error} />}

      {loading ? (
        <Spinner />
      ) : (
        <div className="grid gap-4 lg:grid-cols-12">
          <Card className="p-0 overflow-hidden lg:col-span-4">
            <div className="border-b border-slate-200 px-4 py-3 text-xs font-semibold uppercase tracking-wider text-slate-400 dark:border-slate-800">
              Conversations ({conversations.length})
            </div>
            <div className="max-h-[540px] divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800">
              {conversations.length === 0 ? (
                <p className="p-6 text-center text-xs text-slate-500">
                  No conversations yet.
                </p>
              ) : (
                conversations.map((conv) => (
                  <button
                    key={conv.id}
                    onClick={() => setSelectedId(conv.id)}
                    className={`w-full cursor-pointer p-3.5 text-left transition ${
                      selectedId === conv.id
                        ? "bg-indigo-50 dark:bg-indigo-950/50"
                        : "hover:bg-slate-50 dark:hover:bg-slate-800/50"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-semibold">
                        @{conv.contactUsername || conv.contactIgsid}
                      </span>
                      <Badge variant={conv.windowOpen ? "success" : "neutral"}>
                        {conv.windowOpen ? "24h Open" : "Closed"}
                      </Badge>
                    </div>
                    <p className="mt-1 truncate text-xs text-slate-500">
                      {conv.lastMessagePreview || "No messages"}
                    </p>
                  </button>
                ))
              )}
            </div>
          </Card>

          <Card className="flex min-h-[540px] flex-col justify-between p-0 overflow-hidden lg:col-span-8">
            {!selected ? (
              <div className="flex flex-1 flex-col items-center justify-center p-8 text-slate-400">
                <MessageSquare className="h-10 w-10" />
                <p className="mt-2 text-xs">Select a conversation to inspect messages</p>
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-slate-800">
                  <div>
                    <p className="text-sm font-semibold">
                      @{selected.contactUsername || selected.contactIgsid}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Via @{selected.accountUsername} • IGSID {selected.contactIgsid}
                    </p>
                  </div>
                  <Badge variant={selected.windowOpen ? "success" : "warning"}>
                    {selected.windowOpen ? "24h Messaging Window Open" : "24h Window Closed"}
                  </Badge>
                </div>

                <div className="flex-1 space-y-3 overflow-y-auto p-4 max-h-[400px]">
                  {messages.map((m) => (
                    <div
                      key={m.id}
                      className={`flex ${
                        m.direction === "OUTBOUND" ? "justify-end" : "justify-start"
                      }`}
                    >
                      <div
                        className={`max-w-[75%] rounded-2xl px-3.5 py-2 text-xs ${
                          m.direction === "OUTBOUND"
                            ? "bg-indigo-600 text-white"
                            : "bg-slate-100 text-slate-900 dark:bg-slate-800 dark:text-slate-100"
                        }`}
                      >
                        <p>{m.body}</p>
                        <p className="mt-1 text-[10px] opacity-70">
                          {m.messageType} • {m.status}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>

                <form
                  onSubmit={handleSend}
                  className="border-t border-slate-200 p-3 dark:border-slate-800"
                >
                  {!selected.windowOpen && (
                    <div className="mb-2 flex items-center gap-1.5 text-[11px] text-amber-600 dark:text-amber-400">
                      <ShieldAlert className="h-3.5 w-3.5" />
                      <span>
                        Meta requires an inbound user DM within 24 hours before sending standard outbound DMs.
                      </span>
                    </div>
                  )}
                  <div className="flex gap-2">
                    <input
                      disabled={!selected.windowOpen || sending}
                      value={replyText}
                      onChange={(e) => setReplyText(e.target.value)}
                      placeholder={
                        selected.windowOpen
                          ? "Write a DM reply..."
                          : "24-hour window closed"
                      }
                      className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800"
                    />
                    <Button type="submit" disabled={!selected.windowOpen || sending}>
                      <Send className="h-3.5 w-3.5" />
                      Send
                    </Button>
                  </div>
                </form>
              </>
            )}
          </Card>
        </div>
      )}
    </div>
  );
}
