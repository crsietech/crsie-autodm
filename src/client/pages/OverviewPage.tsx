import React, { useEffect, useState } from "react";
import {
  Bot,
  MousePointerClick,
  Plus,
  Send,
  ShieldAlert,
  Wand2,
} from "lucide-react";
import { apiFetch } from "../lib/api";
import { useRouter } from "../lib/router";
import {
  AlertBanner,
  Badge,
  Button,
  Card,
  PageHeader,
  Spinner,
  StatCard,
} from "../components/Ui";

interface OverviewData {
  workspace: {
    name: string;
    dailyDmLimit: number;
    hourlyDmLimit: number;
    dailyApiCallLimit: number;
    dmsSentToday: number;
    apiCallsToday: number;
    pollingEnabled: boolean;
  };
  accounts: Array<{
    id: string;
    username: string;
    tokenStatus: string;
    webhookSubscribed: boolean;
    tokenExpiresAt: number | null;
  }>;
  expiringTokens: Array<{ id: string; username: string; tokenStatus: string }>;
  metrics: {
    totalCampaigns: number;
    activeCampaigns: number;
    dmsSentToday: number;
    dmsSentTotal: number;
    failedJobsCount: number;
    totalClicks: number;
    ctr: number;
  };
  dailySeries: Array<{ date: string; sent: number; failed: number }>;
  recentLogs: Array<{
    id: string;
    category: string;
    level: string;
    action: string;
    message: string;
    createdAt: number;
  }>;
}

export function OverviewPage() {
  const { navigate } = useRouter();
  const [data, setData] = useState<OverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<OverviewData>("/api/overview")
      .then(setData)
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <Spinner label="Loading workspace overview..." />;
  if (error || !data) {
    return <AlertBanner type="error" message={error || "Failed to load overview"} />;
  }

  const maxDay = Math.max(1, ...data.dailySeries.map((d) => d.sent + d.failed));
  const dmQuotaPct = Math.min(
    100,
    Math.round(
      (data.metrics.dmsSentToday / Math.max(1, data.workspace.dailyDmLimit)) * 100
    )
  );
  const apiQuotaPct = Math.min(
    100,
    Math.round(
      (data.workspace.apiCallsToday / Math.max(1, data.workspace.dailyApiCallLimit)) *
        100
    )
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Overview"
        subtitle={`Workspace: ${data.workspace.name} — Cloudflare Free-Tier optimized`}
        actions={
          <>
            <Button variant="secondary" onClick={() => navigate("/setup")}>
              <Wand2 className="h-4 w-4" />
              Setup Wizard
            </Button>
            <Button onClick={() => navigate("/builder")}>
              <Plus className="h-4 w-4" />
              New Campaign
            </Button>
          </>
        }
      />

      {data.accounts.length === 0 && (
        <AlertBanner
          type="info"
          title="Connect your first Instagram Professional account"
          message="Run the Setup Wizard to configure Meta App secrets and connect an Instagram Business or Creator account via official Instagram Login."
          action={
            <Button size="sm" onClick={() => navigate("/setup")}>
              Open Setup Wizard
            </Button>
          }
        />
      )}

      {data.expiringTokens.length > 0 && (
        <AlertBanner
          type="warning"
          title="Instagram Token Expiration Alert"
          message={`${data.expiringTokens.map((t) => `@${t.username}`).join(", ")} token is expiring soon or expired.`}
          action={
            <Button size="sm" variant="secondary" onClick={() => navigate("/accounts")}>
              Manage Tokens
            </Button>
          }
        />
      )}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="DMs Sent (Total)"
          value={data.metrics.dmsSentTotal}
          hint={`${data.metrics.dmsSentToday} sent today`}
          icon={<Send className="h-5 w-5" />}
          tone="indigo"
        />
        <StatCard
          label="Active Campaigns"
          value={data.metrics.activeCampaigns}
          hint={`${data.metrics.totalCampaigns} total campaigns`}
          icon={<Bot className="h-5 w-5" />}
          tone="emerald"
        />
        <StatCard
          label="Link Clicks & CTR"
          value={data.metrics.totalClicks}
          hint={`${data.metrics.ctr}% click-through rate`}
          icon={<MousePointerClick className="h-5 w-5" />}
          tone="amber"
        />
        <StatCard
          label="Failed / Attention"
          value={data.metrics.failedJobsCount}
          hint="Queue jobs needing review"
          icon={<ShieldAlert className="h-5 w-5" />}
          tone={data.metrics.failedJobsCount > 0 ? "rose" : "emerald"}
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                7-Day Delivery Activity
              </h2>
              <p className="text-xs text-slate-500">
                Outbound DMs and private replies processed by Cloudflare Queues
              </p>
            </div>
          </div>
          <div className="flex h-48 items-end gap-3 pt-4">
            {data.dailySeries.map((day) => {
              const sentH = Math.round((day.sent / maxDay) * 140);
              const failH = Math.round((day.failed / maxDay) * 140);
              return (
                <div key={day.date} className="flex flex-1 flex-col items-center gap-2">
                  <div className="flex w-full max-w-[44px] flex-col justify-end gap-0.5" style={{ height: 145 }}>
                    {day.failed > 0 && (
                      <div
                        className="w-full rounded-t bg-rose-500"
                        style={{ height: Math.max(4, failH) }}
                        title={`${day.failed} failed`}
                      />
                    )}
                    <div
                      className="w-full rounded-t bg-indigo-500 transition-all dark:bg-indigo-400"
                      style={{ height: Math.max(day.sent > 0 ? 6 : 2, sentH) }}
                      title={`${day.sent} sent`}
                    />
                  </div>
                  <span className="text-[11px] font-medium text-slate-500">
                    {day.date}
                  </span>
                </div>
              );
            })}
          </div>
        </Card>

        <Card className="space-y-5">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Free-Tier Safety Quotas
            </h2>
            <p className="text-xs text-slate-500">
              Automatic stops before exceeding Cloudflare or Meta limits
            </p>
          </div>

          <div className="space-y-2">
            <div className="flex justify-between text-xs">
              <span className="font-medium">Daily DMs</span>
              <span className="text-slate-500">
                {data.metrics.dmsSentToday} / {data.workspace.dailyDmLimit}
              </span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
              <div
                className="h-full rounded-full bg-indigo-500"
                style={{ width: `${dmQuotaPct}%` }}
              />
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex justify-between text-xs">
              <span className="font-medium">Daily Meta API Calls</span>
              <span className="text-slate-500">
                {data.workspace.apiCallsToday} / {data.workspace.dailyApiCallLimit}
              </span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
              <div
                className="h-full rounded-full bg-emerald-500"
                style={{ width: `${apiQuotaPct}%` }}
              />
            </div>
          </div>

          <div className="rounded-lg bg-slate-50 p-3 text-xs dark:bg-slate-800/60">
            <div className="flex items-center justify-between">
              <span className="font-medium">Polling Fallback</span>
              <Badge variant={data.workspace.pollingEnabled ? "info" : "neutral"}>
                {data.workspace.pollingEnabled ? "Enabled" : "Webhooks Only"}
              </Badge>
            </div>
            <p className="mt-1 text-slate-500">
              Webhooks are preferred to keep D1 & Worker requests near zero when idle.
            </p>
          </div>
        </Card>
      </div>

      <Card>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
            Recent Activity
          </h2>
          <Button size="sm" variant="ghost" onClick={() => navigate("/logs")}>
            View all logs
          </Button>
        </div>
        {data.recentLogs.length === 0 ? (
          <p className="py-6 text-center text-xs text-slate-500">
            No activity recorded yet.
          </p>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {data.recentLogs.map((log) => (
              <div key={log.id} className="flex items-center justify-between gap-4 py-2.5 text-xs">
                <div className="flex items-center gap-2.5 min-w-0">
                  <Badge
                    variant={
                      log.level === "ERROR"
                        ? "danger"
                        : log.level === "WARN"
                          ? "warning"
                          : "neutral"
                    }
                  >
                    {log.category}
                  </Badge>
                  <span className="truncate font-medium text-slate-800 dark:text-slate-200">
                    {log.message}
                  </span>
                </div>
                <span className="shrink-0 text-slate-400">
                  {new Date(log.createdAt).toLocaleString()}
                </span>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
