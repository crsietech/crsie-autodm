import React, { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, RotateCw, Trash2 } from "lucide-react";
import { apiFetch, ApiError } from "../lib/api";
import { AlertBanner, Badge, Button, Card, PageHeader, Spinner } from "../components/Ui";

interface FailedJobRow {
  id: string;
  jobType: string;
  status: string;
  attempts: number;
  lastError: string | null;
  ambiguousResponse: boolean;
  campaignName: string | null;
  accountUsername: string;
  updatedAt: number;
}

export function FailedMessagesPage() {
  const [jobs, setJobs] = useState<FailedJobRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = () => {
    setLoading(true);
    apiFetch<FailedJobRow[]>("/api/failed-jobs")
      .then(setJobs)
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, []);

  async function retryJob(job: FailedJobRow) {
    setError(null);
    let url = `/api/failed-jobs/${job.id}/retry`;
    if (job.ambiguousResponse) {
      const ok = confirm(
        "WARNING: Meta returned an ambiguous response (timeout or 5xx). The DM may already have been delivered! Have you verified the Instagram Inbox and still want to retry?"
      );
      if (!ok) return;
      url += "?confirmAmbiguous=true";
    }
    try {
      await apiFetch(url, { method: "POST" });
      setNotice("Job re-queued safely.");
      load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Retry failed");
    }
  }

  async function dismissJob(id: string) {
    await apiFetch(`/api/failed-jobs/${id}/dismiss`, { method: "POST" });
    load();
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Failed Messages & Recovery"
        subtitle="Inspect delivery errors, skipped quota/window items, and ambiguous Meta API responses before retrying"
      />

      {notice && <AlertBanner type="success" message={notice} />}
      {error && <AlertBanner type="error" message={error} />}

      {loading ? (
        <Spinner />
      ) : jobs.length === 0 ? (
        <Card className="py-12 text-center">
          <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-500" />
          <p className="mt-3 text-sm font-semibold">All clear — no failed jobs</p>
          <p className="mt-1 text-xs text-slate-500">
            Idempotent queue consumers prevent duplicate sends and catch transient issues here.
          </p>
        </Card>
      ) : (
        <div className="space-y-3">
          {jobs.map((job) => (
            <Card key={job.id} className="flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1 min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant={job.status === "FAILED" || job.status === "DEAD_LETTER" ? "danger" : "warning"}>
                    {job.status}
                  </Badge>
                  {job.ambiguousResponse && (
                    <Badge variant="warning">
                      <AlertTriangle className="h-3 w-3" /> Ambiguous Response (Auto-retry halted)
                    </Badge>
                  )}
                  <span className="text-xs font-semibold">
                    {job.campaignName || job.jobType}
                  </span>
                  <span className="text-xs text-slate-500">@{job.accountUsername}</span>
                </div>
                <p className="text-xs text-rose-600 dark:text-rose-400">
                  {job.lastError || "Unknown failure"}
                </p>
                <p className="text-[11px] text-slate-400">
                  Attempts: {job.attempts} • Updated {new Date(job.updatedAt).toLocaleString()}
                </p>
              </div>
              <div className="flex gap-2">
                <Button size="sm" variant="secondary" onClick={() => retryJob(job)}>
                  <RotateCw className="h-3.5 w-3.5" />
                  Retry
                </Button>
                <Button size="sm" variant="ghost" onClick={() => dismissJob(job.id)}>
                  <Trash2 className="h-3.5 w-3.5" />
                  Dismiss
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
