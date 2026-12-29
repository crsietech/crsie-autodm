import React, { useState } from "react";
import { Lock, Mail, Sparkles, User } from "lucide-react";
import { BRAND } from "../../shared/brand";
import { BrandFooter, BrandLogo } from "../components/Brand";
import { apiFetch, ApiError } from "../lib/api";
import { AlertBanner, Button, Card } from "../components/Ui";

export function AuthPage({
  needsBootstrap,
  onAuthenticated,
}: {
  needsBootstrap: boolean;
  onAuthenticated: () => void;
}) {
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [workspaceName, setWorkspaceName] = useState("Personal AutoDM");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      if (needsBootstrap) {
        await apiFetch("/api/auth/bootstrap", {
          method: "POST",
          body: JSON.stringify({ email, name, password, workspaceName }),
        });
      } else {
        await apiFetch("/api/auth/login", {
          method: "POST",
          body: JSON.stringify({ email, password }),
        });
      }
      onAuthenticated();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Authentication failed");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-12 dark:bg-slate-950">
      <div className="w-full max-w-md space-y-6">
        <div className="text-center">
          <div className="flex justify-center">
            <BrandLogo size="lg" />
          </div>
          <h1 className="mt-4 text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            {needsBootstrap ? `Initialize ${BRAND.appName}` : `Sign in to ${BRAND.appName}`}
          </h1>
          <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400">
            {needsBootstrap
              ? `Create your self-hosted owner account on Cloudflare D1 • ${BRAND.tagline}.`
              : BRAND.tagline}
          </p>
        </div>

        <Card>
          {error && (
            <div className="mb-4">
              <AlertBanner type="error" message={error} />
            </div>
          )}

          {needsBootstrap && (
            <div className="mb-4 flex items-start gap-2 rounded-lg bg-indigo-50 p-3 text-xs text-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-200">
              <Sparkles className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                First-run setup detected. This creates the primary workspace owner
                account and unlocks the Setup Wizard.
              </span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {needsBootstrap && (
              <>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Your Name
                  </label>
                  <div className="relative">
                    <User className="absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
                    <input
                      required
                      type="text"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Alex Creator"
                      className="w-full rounded-lg border border-slate-300 bg-white py-2 pr-3 pl-9 text-sm dark:border-slate-700 dark:bg-slate-800"
                    />
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Workspace Name
                  </label>
                  <input
                    required
                    type="text"
                    value={workspaceName}
                    onChange={(e) => setWorkspaceName(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
              </>
            )}

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                Email Address
              </label>
              <div className="relative">
                <Mail className="absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
                <input
                  required
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@domain.com"
                  className="w-full rounded-lg border border-slate-300 bg-white py-2 pr-3 pl-9 text-sm dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                Password
              </label>
              <div className="relative">
                <Lock className="absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
                <input
                  required
                  minLength={8}
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Min 8 chars (letters + numbers)"
                  className="w-full rounded-lg border border-slate-300 bg-white py-2 pr-3 pl-9 text-sm dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
            </div>

            <Button type="submit" disabled={loading} className="w-full">
              {loading
                ? "Processing..."
                : needsBootstrap
                  ? "Create Owner Account & Launch"
                  : "Sign In"}
            </Button>
          </form>
        </Card>

        <BrandFooter compact />
      </div>
    </div>
  );
}
