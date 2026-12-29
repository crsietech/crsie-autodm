import React, { useEffect, useState } from "react";
import { apiFetch } from "../lib/api";
import { AlertBanner, Badge, Card, PageHeader, Spinner } from "../components/Ui";

interface AnalyticsData {
  topKeywords: Array<{ keyword: string; count: number }>;
  jobStatusBreakdown: Array<{ status: string; count: number }>;
  topLinks: Array<{ id: string; label: string | null; slug: string; clickCount: number }>;
  clicksLast14Days: number;
}

export function AnalyticsPage() {
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<AnalyticsData>("/api/analytics")
      .then(setData)
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <Spinner />;
  if (error || !data) return <AlertBanner type="error" message={error || "Failed to load"} />;

  const maxKw = Math.max(1, ...data.topKeywords.map((k) => k.count));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Analytics"
        subtitle={`Keyword performance, queue delivery outcomes, and ${data.clicksLast14Days} link clicks in the last 14 days`}
      />

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="space-y-4">
          <h2 className="text-sm font-semibold">Top Matched Keywords</h2>
          {data.topKeywords.length === 0 ? (
            <p className="text-xs text-slate-500">No keyword matches yet.</p>
          ) : (
            <div className="space-y-3">
              {data.topKeywords.map((k) => (
                <div key={k.keyword} className="space-y-1 text-xs">
                  <div className="flex justify-between">
                    <span className="font-mono font-semibold">{k.keyword}</span>
                    <span className="text-slate-500">{k.count} comments</span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                    <div
                      className="h-full rounded-full bg-indigo-500"
                      style={{ width: `${Math.round((k.count / maxKw) * 100)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card className="space-y-4">
          <h2 className="text-sm font-semibold">Delivery Queue Breakdown</h2>
          {data.jobStatusBreakdown.length === 0 ? (
            <p className="text-xs text-slate-500">No queue jobs recorded yet.</p>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              {data.jobStatusBreakdown.map((row) => (
                <div
                  key={row.status}
                  className="flex items-center justify-between rounded-lg border border-slate-200 p-3 text-xs dark:border-slate-800"
                >
                  <Badge
                    variant={
                      row.status === "COMPLETED"
                        ? "success"
                        : row.status === "FAILED" || row.status === "DEAD_LETTER"
                          ? "danger"
                          : "neutral"
                    }
                  >
                    {row.status}
                  </Badge>
                  <span className="font-bold">{row.count}</span>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      <Card className="space-y-3">
        <h2 className="text-sm font-semibold">Top Tracked Links</h2>
        {data.topLinks.length === 0 ? (
          <p className="text-xs text-slate-500">No tracked links yet.</p>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
            {data.topLinks.map((l) => (
              <div key={l.id} className="flex items-center justify-between py-2.5">
                <span className="font-medium">{l.label || l.slug}</span>
                <span className="font-bold">{l.clickCount} clicks</span>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
