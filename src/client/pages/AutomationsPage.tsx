import React, { useEffect, useState } from "react";
import {
  Copy,
  Edit3,
  ExternalLink,
  Pause,
  Play,
  Plus,
  Share2,
  Trash2,
} from "lucide-react";
import { apiFetch, ApiError } from "../lib/api";
import { useRouter } from "../lib/router";
import {
  AlertBanner,
  Badge,
  Button,
  Card,
  PageHeader,
  Spinner,
} from "../components/Ui";

interface CampaignRow {
  id: string;
  name: string;
  goal: string | null;
  status: "ACTIVE" | "PAUSED" | "DRAFT";
  triggerType: string;
  postId: string;
  matchMode: string;
  keywords: string[];
  accountUsername: string;
  reportShareSlug: string | null;
  stats: { sent: number; failed: number; clicks: number; ctr: number };
}

export function AutomationsPage() {
  const { navigate } = useRouter();
  const [campaigns, setCampaigns] = useState<CampaignRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = () => {
    setLoading(true);
    apiFetch<CampaignRow[]>("/api/campaigns")
      .then(setCampaigns)
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, []);

  async function toggleStatus(c: CampaignRow) {
    const nextStatus = c.status === "ACTIVE" ? "PAUSED" : "ACTIVE";
    try {
      await apiFetch(`/api/campaigns/${c.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status: nextStatus }),
      });
      load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to update campaign");
    }
  }

  async function duplicateCampaign(c: CampaignRow) {
    try {
      await apiFetch(`/api/campaigns/${c.id}/duplicate`, { method: "POST" });
      setNotice(`Duplicated "${c.name}" as a paused copy.`);
      load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to duplicate");
    }
  }

  async function deleteCampaign(c: CampaignRow) {
    if (!confirm(`Delete campaign "${c.name}"?`)) return;
    try {
      await apiFetch(`/api/campaigns/${c.id}`, { method: "DELETE" });
      load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to delete");
    }
  }

  function copyReport(slug: string | null) {
    if (!slug) return;
    const url = `${window.location.origin}/reports/${slug}`;
    navigator.clipboard?.writeText(url);
    setNotice("Copied shareable client report URL.");
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Automations"
        subtitle="Manage Comment-to-DM workflows, keyword triggers, and campaign analytics"
        actions={
          <Button onClick={() => navigate("/builder")}>
            <Plus className="h-4 w-4" />
            Create Automation
          </Button>
        }
      />

      {notice && <AlertBanner type="success" message={notice} />}
      {error && <AlertBanner type="error" message={error} />}

      {loading ? (
        <Spinner />
      ) : campaigns.length === 0 ? (
        <Card className="py-12 text-center">
          <h3 className="text-base font-semibold">No automations yet</h3>
          <p className="mt-1 text-xs text-slate-500">
            Launch the visual Campaign Builder or pick a template to start turning comments into DMs.
          </p>
          <div className="mt-4 flex justify-center gap-2">
            <Button variant="secondary" onClick={() => navigate("/templates")}>
              Browse Templates
            </Button>
            <Button onClick={() => navigate("/builder")}>Open Campaign Builder</Button>
          </div>
        </Card>
      ) : (
        <div className="grid gap-4">
          {campaigns.map((cmp) => (
            <Card key={cmp.id} className="flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1.5 min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-semibold text-slate-900 dark:text-white">
                    {cmp.name}
                  </h3>
                  <Badge
                    variant={
                      cmp.status === "ACTIVE"
                        ? "success"
                        : cmp.status === "PAUSED"
                          ? "warning"
                          : "neutral"
                    }
                  >
                    {cmp.status}
                  </Badge>
                  <span className="text-xs text-slate-500">@{cmp.accountUsername}</span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                  <span>Mode: {cmp.matchMode}</span>
                  <span>•</span>
                  <span>Post: {cmp.triggerType === "ALL_POSTS" ? "All Posts & Reels" : cmp.postId}</span>
                  <span>•</span>
                  {cmp.keywords.map((kw) => (
                    <span
                      key={kw}
                      className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] dark:bg-slate-800"
                    >
                      {kw}
                    </span>
                  ))}
                </div>
              </div>

              <div className="flex items-center gap-6 text-center text-xs">
                <div>
                  <p className="font-bold text-slate-900 dark:text-white">{cmp.stats.sent}</p>
                  <p className="text-slate-500">DMs Sent</p>
                </div>
                <div>
                  <p className="font-bold text-slate-900 dark:text-white">{cmp.stats.clicks}</p>
                  <p className="text-slate-500">Clicks</p>
                </div>
                <div>
                  <p className="font-bold text-slate-900 dark:text-white">{cmp.stats.ctr}%</p>
                  <p className="text-slate-500">CTR</p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => toggleStatus(cmp)}
                >
                  {cmp.status === "ACTIVE" ? (
                    <>
                      <Pause className="h-3.5 w-3.5" /> Pause
                    </>
                  ) : (
                    <>
                      <Play className="h-3.5 w-3.5" /> Enable
                    </>
                  )}
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => navigate(`/builder/${cmp.id}`)}
                >
                  <Edit3 className="h-3.5 w-3.5" /> Flow
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  title="Duplicate"
                  onClick={() => duplicateCampaign(cmp)}
                >
                  <Copy className="h-3.5 w-3.5" />
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  title="Copy shareable client report"
                  onClick={() => copyReport(cmp.reportShareSlug)}
                >
                  <Share2 className="h-3.5 w-3.5" />
                </Button>
                {cmp.reportShareSlug && (
                  <Button
                    size="sm"
                    variant="ghost"
                    title="Open report"
                    onClick={() => navigate(`/reports/${cmp.reportShareSlug}`)}
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-rose-600"
                  onClick={() => deleteCampaign(cmp)}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
