import React, { useEffect, useState } from "react";
import {
  CheckCircle2,
  Instagram,
  RefreshCw,
  ShieldAlert,
  Trash2,
  Webhook,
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

interface IgAccount {
  id: string;
  instagramId: string;
  username: string;
  name: string | null;
  accountType: string | null;
  tokenExpiresAt: number | null;
  tokenStatus: string;
  webhookSubscribed: boolean;
  followVerificationSupported: boolean;
  daysRemaining: number | null;
  expiringSoon: boolean;
  isExpired: boolean;
  lastError: string | null;
}

export function AccountsPage() {
  const { search } = useRouter();
  const [accounts, setAccounts] = useState<IgAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = () => {
    setLoading(true);
    apiFetch<IgAccount[]>("/api/instagram/accounts")
      .then(setAccounts)
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
    const params = new URLSearchParams(search);
    const status = params.get("instagram");
    if (status === "connected") {
      setNotice("Instagram Professional account connected and encrypted with AES-256-GCM.");
    } else if (status === "denied") {
      setError("Instagram authorization was cancelled.");
    } else if (status === "no_accounts_assigned") {
      setError("Login succeeded, but no Instagram Professional account was selected/assigned in your Meta Business Portfolio.");
    } else if (status === "missing_secrets") {
      setError("Configure Worker secrets (ENCRYPTION_KEY, SESSION_SECRET, and Instagram Login or Unified Login credentials) first.");
    } else if (status) {
      setError(`Instagram connection status: ${status}`);
    }
  }, [search]);

  async function handleConnect() {
    setError(null);
    try {
      const res = await apiFetch<{ url: string }>("/api/instagram/connect?format=json");
      window.location.href = res.url;
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to start Instagram OAuth");
    }
  }

  async function handleRefresh(id: string) {
    setBusyId(id);
    setError(null);
    try {
      await apiFetch(`/api/instagram/accounts/${id}/refresh`, { method: "POST" });
      setNotice("Long-lived Instagram access token refreshed.");
      load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Token refresh failed");
    } finally {
      setBusyId(null);
    }
  }

  async function handleSubscribe(id: string) {
    setBusyId(id);
    setError(null);
    try {
      await apiFetch(`/api/instagram/accounts/${id}/subscribe`, { method: "POST" });
      setNotice("Subscribed account to Instagram comments & messages webhooks.");
      load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Webhook subscription failed");
    } finally {
      setBusyId(null);
    }
  }

  async function handleDisconnect(id: string, username: string) {
    if (!confirm(`Disconnect @${username} and delete its campaigns/logs?`)) return;
    setBusyId(id);
    try {
      await apiFetch(`/api/instagram/accounts/${id}`, { method: "DELETE" });
      load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to disconnect");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Instagram Accounts"
        subtitle="Connect multiple Professional accounts via official Instagram Login (graph.instagram.com)"
        actions={
          <Button onClick={handleConnect}>
            <Instagram className="h-4 w-4" />
            Connect Instagram Account
          </Button>
        }
      />

      {notice && <AlertBanner type="success" message={notice} />}
      {error && <AlertBanner type="error" message={error} />}

      {loading ? (
        <Spinner />
      ) : accounts.length === 0 ? (
        <Card className="py-12 text-center">
          <Instagram className="mx-auto h-10 w-10 text-slate-400" />
          <h3 className="mt-3 text-base font-semibold">No Instagram accounts connected</h3>
          <p className="mx-auto mt-1 max-w-md text-xs text-slate-500">
            Connect an Instagram Business or Creator account to discover Reels/Posts,
            subscribe to comment webhooks, and send private replies.
          </p>
          <div className="mt-4">
            <Button onClick={handleConnect}>Connect via Instagram Login</Button>
          </div>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {accounts.map((acc) => (
            <Card key={acc.id} className="space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="flex h-11 w-11 items-center justify-center rounded-full bg-gradient-to-tr from-amber-500 via-rose-500 to-violet-600 text-white font-bold">
                    {acc.username[0]?.toUpperCase()}
                  </div>
                  <div>
                    <h3 className="font-semibold text-slate-900 dark:text-white">
                      @{acc.username}
                    </h3>
                    <p className="text-xs text-slate-500">
                      ID: {acc.instagramId} • {acc.accountType || "PROFESSIONAL"}
                    </p>
                  </div>
                </div>
                <Badge
                  variant={
                    acc.tokenStatus === "VALID"
                      ? "success"
                      : acc.tokenStatus === "EXPIRING_SOON"
                        ? "warning"
                        : "danger"
                  }
                >
                  {acc.tokenStatus}
                </Badge>
              </div>

              <div className="grid grid-cols-2 gap-2 rounded-lg bg-slate-50 p-3 text-xs dark:bg-slate-800/60">
                <div>
                  <span className="text-slate-500">Token Expiry</span>
                  <p className="font-medium">
                    {acc.daysRemaining != null ? `${acc.daysRemaining} days left` : "Unknown"}
                  </p>
                </div>
                <div>
                  <span className="text-slate-500">Webhooks</span>
                  <p className="flex items-center gap-1 font-medium">
                    {acc.webhookSubscribed ? (
                      <>
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                        Subscribed
                      </>
                    ) : (
                      <>
                        <ShieldAlert className="h-3.5 w-3.5 text-amber-500" />
                        Not subscribed
                      </>
                    )}
                  </p>
                </div>
                <div className="col-span-2 pt-1">
                  <span className="text-slate-500">Follow Verification API: </span>
                  {acc.followVerificationSupported ? (
                    <Badge variant="info">Supported (Auto-checks eligibility)</Badge>
                  ) : (
                    <Badge variant="warning">Auto-disabled (Unsupported by Meta permissions)</Badge>
                  )}
                </div>
              </div>

              {acc.lastError && (
                <p className="text-xs text-rose-500">Last error: {acc.lastError}</p>
              )}

              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={busyId === acc.id}
                  onClick={() => handleRefresh(acc.id)}
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Refresh Token
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={busyId === acc.id}
                  onClick={() => handleSubscribe(acc.id)}
                >
                  <Webhook className="h-3.5 w-3.5" />
                  Subscribe Webhooks
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busyId === acc.id}
                  onClick={() => handleDisconnect(acc.id, acc.username)}
                  className="text-rose-600 hover:bg-rose-50 dark:text-rose-400"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Disconnect
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
