import React, { useEffect, useState } from "react";
import { Save, UserPlus } from "lucide-react";
import { apiFetch, ApiError } from "../lib/api";
import { AlertBanner, Badge, Button, Card, PageHeader, Spinner } from "../components/Ui";

export function SettingsPage() {
  const [ws, setWs] = useState<any>(null);
  const [members, setMembers] = useState<any[]>([]);
  const [role, setRole] = useState("MEMBER");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [newEmail, setNewEmail] = useState("");
  const [newName, setNewName] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newRole, setNewRole] = useState<"ADMIN" | "MEMBER">("MEMBER");

  const load = () => {
    setLoading(true);
    apiFetch<{ workspace: any; members: any[]; currentRole: string }>("/api/settings")
      .then((res) => {
        setWs(res.workspace);
        setMembers(res.members);
        setRole(res.currentRole);
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, []);

  async function saveSettings(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      await apiFetch("/api/settings", {
        method: "PATCH",
        body: JSON.stringify({
          name: ws.name,
          pollingEnabled: Boolean(ws.pollingEnabled),
          pollIntervalMinutes: Number(ws.pollIntervalMinutes),
          dailyDmLimit: Number(ws.dailyDmLimit),
          hourlyDmLimit: Number(ws.hourlyDmLimit),
          dailyApiCallLimit: Number(ws.dailyApiCallLimit),
        }),
      });
      setNotice("Workspace safety limits and polling configuration saved.");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to save settings");
    }
  }

  async function addMember(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch("/api/settings/members", {
        method: "POST",
        body: JSON.stringify({
          email: newEmail,
          name: newName,
          password: newPassword,
          role: newRole,
        }),
      });
      setNewEmail("");
      setNewName("");
      setNewPassword("");
      setNotice("Workspace member added.");
      load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to add member");
    }
  }

  if (loading) return <Spinner />;
  if (!ws) return <AlertBanner type="error" message={error || "Settings unavailable"} />;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Settings"
        subtitle="Configure Cloudflare Free-Tier safety limits, polling fallback intervals, and workspace RBAC"
      />

      {notice && <AlertBanner type="success" message={notice} />}
      {error && <AlertBanner type="error" message={error} />}

      <Card>
        <form onSubmit={saveSettings} className="space-y-4">
          <h2 className="text-base font-semibold">Workspace & Free-Tier Quotas</h2>
          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium">Workspace Name</label>
              <input
                value={ws.name}
                onChange={(e) => setWs({ ...ws, name: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">
                Polling Interval (minutes, min 15)
              </label>
              <input
                type="number"
                min={15}
                max={1440}
                value={ws.pollIntervalMinutes}
                onChange={(e) =>
                  setWs({ ...ws, pollIntervalMinutes: Number(e.target.value) })
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Daily DM Safety Limit</label>
              <input
                type="number"
                min={1}
                max={10000}
                value={ws.dailyDmLimit}
                onChange={(e) => setWs({ ...ws, dailyDmLimit: Number(e.target.value) })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Hourly DM Safety Limit</label>
              <input
                type="number"
                min={1}
                max={200}
                value={ws.hourlyDmLimit}
                onChange={(e) => setWs({ ...ws, hourlyDmLimit: Number(e.target.value) })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Daily Meta API Call Limit</label>
              <input
                type="number"
                min={50}
                max={50000}
                value={ws.dailyApiCallLimit}
                onChange={(e) =>
                  setWs({ ...ws, dailyApiCallLimit: Number(e.target.value) })
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
            <div className="flex items-center gap-2 pt-5 text-xs">
              <input
                type="checkbox"
                checked={Boolean(ws.pollingEnabled)}
                onChange={(e) => setWs({ ...ws, pollingEnabled: e.target.checked })}
              />
              <span>
                Enable Cron comment polling fallback (leave off when webhooks are active to save D1/API quota)
              </span>
            </div>
          </div>
          <Button type="submit">
            <Save className="h-4 w-4" />
            Save Settings
          </Button>
        </form>
      </Card>

      <Card className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold">Workspace Members & RBAC</h2>
          <Badge variant="info">Your role: {role}</Badge>
        </div>

        <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
          {members.map((m) => (
            <div key={m.userId} className="flex items-center justify-between py-2.5">
              <div>
                <p className="font-semibold">{m.name || m.email}</p>
                <p className="text-slate-500">{m.email}</p>
              </div>
              <Badge variant={m.role === "OWNER" ? "success" : "neutral"}>{m.role}</Badge>
            </div>
          ))}
        </div>

        {role === "OWNER" && (
          <form onSubmit={addMember} className="grid gap-2 border-t border-slate-200 pt-4 dark:border-slate-800 md:grid-cols-4">
            <input
              required
              type="email"
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              placeholder="teammate@domain.com"
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
            />
            <input
              required
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Full name"
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
            />
            <input
              required
              minLength={8}
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Initial password"
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
            />
            <div className="flex gap-2">
              <select
                value={newRole}
                onChange={(e) => setNewRole(e.target.value as any)}
                className="rounded-lg border border-slate-300 px-2 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="MEMBER">MEMBER</option>
                <option value="ADMIN">ADMIN</option>
              </select>
              <Button type="submit" size="sm">
                <UserPlus className="h-3.5 w-3.5" /> Add
              </Button>
            </div>
          </form>
        )}
      </Card>
    </div>
  );
}
