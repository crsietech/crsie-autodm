import React, { useEffect, useState } from "react";
import { apiFetch } from "../lib/api";
import { AlertBanner, Badge, Card, PageHeader, Spinner } from "../components/Ui";

interface AuditRow {
  id: string;
  category: string;
  level: string;
  action: string;
  message: string;
  createdAt: number;
}

interface CommentRow {
  id: string;
  commentId: string;
  mediaId: string;
  commenterUsername: string | null;
  commentText: string;
  matchedKeyword: string | null;
  publicReplyStatus: string;
  source: string;
  createdAt: number;
}

export function LogsPage() {
  const [audits, setAudits] = useState<AuditRow[]>([]);
  const [comments, setComments] = useState<CommentRow[]>([]);
  const [category, setCategory] = useState("ALL");
  const [tab, setTab] = useState<"audit" | "comments">("audit");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    apiFetch<{ auditLogs: AuditRow[]; comments: CommentRow[] }>(
      `/api/logs?category=${category}`
    )
      .then((res) => {
        setAudits(res.auditLogs);
        setComments(res.comments);
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [category]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Activity Logs"
        subtitle="Real-time audit trail (secrets redacted) and deduplicated Instagram comment events"
        actions={
          <div className="flex items-center gap-2">
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
            >
              <option value="ALL">All Categories</option>
              <option value="DELIVERY">Delivery</option>
              <option value="WEBHOOK">Webhook</option>
              <option value="OAUTH">OAuth</option>
              <option value="CRON">Cron</option>
              <option value="CAMPAIGN">Campaign</option>
              <option value="SECURITY">Security</option>
            </select>
            <button
              onClick={() => setTab("audit")}
              className={`cursor-pointer rounded-lg px-3 py-1.5 text-xs font-medium ${
                tab === "audit"
                  ? "bg-indigo-600 text-white"
                  : "bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300"
              }`}
            >
              Audit Logs ({audits.length})
            </button>
            <button
              onClick={() => setTab("comments")}
              className={`cursor-pointer rounded-lg px-3 py-1.5 text-xs font-medium ${
                tab === "comments"
                  ? "bg-indigo-600 text-white"
                  : "bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300"
              }`}
            >
              Comments ({comments.length})
            </button>
          </div>
        }
      />

      {error && <AlertBanner type="error" message={error} />}

      {loading ? (
        <Spinner />
      ) : tab === "audit" ? (
        <Card className="overflow-x-auto p-0">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-800/50">
              <tr>
                <th className="px-4 py-3 font-medium">Category</th>
                <th className="px-4 py-3 font-medium">Level</th>
                <th className="px-4 py-3 font-medium">Action</th>
                <th className="px-4 py-3 font-medium">Message</th>
                <th className="px-4 py-3 font-medium">Timestamp</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {audits.map((a) => (
                <tr key={a.id}>
                  <td className="px-4 py-3">
                    <Badge variant="neutral">{a.category}</Badge>
                  </td>
                  <td className="px-4 py-3">
                    <Badge
                      variant={
                        a.level === "ERROR"
                          ? "danger"
                          : a.level === "WARN"
                            ? "warning"
                            : "info"
                      }
                    >
                      {a.level}
                    </Badge>
                  </td>
                  <td className="px-4 py-3 font-mono">{a.action}</td>
                  <td className="px-4 py-3">{a.message}</td>
                  <td className="px-4 py-3 text-slate-400">
                    {new Date(a.createdAt).toLocaleString()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      ) : (
        <Card className="overflow-x-auto p-0">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-800/50">
              <tr>
                <th className="px-4 py-3 font-medium">Commenter</th>
                <th className="px-4 py-3 font-medium">Comment</th>
                <th className="px-4 py-3 font-medium">Matched</th>
                <th className="px-4 py-3 font-medium">Source</th>
                <th className="px-4 py-3 font-medium">Public Reply</th>
                <th className="px-4 py-3 font-medium">Time</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {comments.map((c) => (
                <tr key={c.id}>
                  <td className="px-4 py-3 font-semibold">
                    @{c.commenterUsername || "unknown"}
                  </td>
                  <td className="px-4 py-3 max-w-xs truncate">{c.commentText}</td>
                  <td className="px-4 py-3">
                    {c.matchedKeyword ? (
                      <Badge variant="success">{c.matchedKeyword}</Badge>
                    ) : (
                      <Badge variant="neutral">No match</Badge>
                    )}
                  </td>
                  <td className="px-4 py-3">{c.source}</td>
                  <td className="px-4 py-3">{c.publicReplyStatus}</td>
                  <td className="px-4 py-3 text-slate-400">
                    {new Date(c.createdAt).toLocaleString()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}
