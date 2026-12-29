import React, { useEffect, useState } from "react";
import { CheckCircle2, Copy, Terminal, XCircle } from "lucide-react";
import { BRAND } from "../../shared/brand";
import { BrandLogo } from "../components/Brand";
import { apiFetch } from "../lib/api";
import { useRouter } from "../lib/router";
import { AlertBanner, Badge, Button, Card, PageHeader, Spinner } from "../components/Ui";

interface DiagnosticsPayload {
  bindings: { d1Database: boolean; cacheKv: boolean; dmQueueBound: boolean };
  secretsConfigured: Record<string, boolean>;
  endpoints: { webhookUrl: string; oauthRedirectUri: string; graphApiVersion: string };
  accounts: Array<{ id: string; username: string; webhookSubscribed: boolean }>;
}

export function SetupWizardPage() {
  const { navigate } = useRouter();
  const [diag, setDiag] = useState<DiagnosticsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<DiagnosticsPayload>("/api/admin/diagnostics")
      .then(setDiag)
      .finally(() => setLoading(false));
  }, []);

  function copyText(text: string, label: string) {
    navigator.clipboard?.writeText(text);
    setCopied(label);
    setTimeout(() => setCopied(null), 2000);
  }

  if (loading) return <Spinner label="Checking Cloudflare bindings and secrets..." />;

  return (
    <div className="space-y-6">
      <PageHeader
        title={`${BRAND.appName} Setup Wizard`}
        subtitle="Configure Cloudflare Secrets, Meta App Webhooks, and Instagram OAuth securely via terminal or Cloudflare Dashboard"
      />

      <Card className="flex flex-wrap items-center justify-between gap-4 border-indigo-200/80 bg-indigo-50/40 dark:border-indigo-900/50 dark:bg-indigo-950/20">
        <BrandLogo size="md" showTagline />
        <p className="text-xs text-slate-600 dark:text-slate-300">
          Developed by <strong>{BRAND.developerName}</strong> • Powered by{" "}
          <a
            href={BRAND.officialWebsite}
            target="_blank"
            rel="noopener noreferrer"
            className="font-semibold text-indigo-600 underline dark:text-indigo-400"
          >
            {BRAND.developerBrand}
          </a>
        </p>
      </Card>

      {copied && <AlertBanner type="success" message={`Copied ${copied} to clipboard`} />}

      <Card className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold">Step 1: Verify Cloudflare Bindings & Secrets</h2>
          <Badge variant="info">Never enter secrets in chat or source code</Badge>
        </div>

        {diag && (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {Object.entries(diag.secretsConfigured).map(([key, ok]) => (
              <div
                key={key}
                className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-xs dark:border-slate-800"
              >
                <span className="font-mono font-medium">{key}</span>
                {ok ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                ) : (
                  <XCircle className="h-4 w-4 text-rose-500" />
                )}
              </div>
            ))}
          </div>
        )}

        <div className="rounded-lg bg-slate-900 p-4 text-xs text-slate-100">
          <div className="mb-2 flex items-center justify-between text-slate-400">
            <span className="flex items-center gap-1.5">
              <Terminal className="h-3.5 w-3.5" />
              Run in your local terminal to set Cloudflare Worker Secrets:
            </span>
          </div>
          <pre className="overflow-x-auto leading-relaxed">
{`npx wrangler secret put ENCRYPTION_KEY
npx wrangler secret put SESSION_SECRET
npx wrangler secret put INSTAGRAM_APP_ID
npx wrangler secret put INSTAGRAM_APP_SECRET
npx wrangler secret put FACEBOOK_APP_SECRET
npx wrangler secret put WEBHOOK_VERIFY_TOKEN`}
          </pre>
        </div>
      </Card>

      {diag && (
        <Card className="space-y-4">
          <h2 className="text-base font-semibold">
            Step 2: Meta App Dashboard — Instagram Login & Webhooks
          </h2>
          <p className="text-xs text-slate-500">
            In Meta for Developers → Use Cases → Instagram → API setup with Instagram Login,
            configure these exact URLs and request{" "}
            <code>instagram_business_basic</code>,{" "}
            <code>instagram_business_manage_comments</code>, and{" "}
            <code>instagram_business_manage_messages</code>.
          </p>

          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 p-3 dark:border-slate-800">
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase text-slate-400">
                  OAuth Redirect URI
                </p>
                <p className="truncate font-mono text-xs">{diag.endpoints.oauthRedirectUri}</p>
              </div>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => copyText(diag.endpoints.oauthRedirectUri, "OAuth Redirect URI")}
              >
                <Copy className="h-3.5 w-3.5" />
                Copy
              </Button>
            </div>

            <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 p-3 dark:border-slate-800">
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase text-slate-400">
                  Webhook Callback URL (subscribe to comments & messages)
                </p>
                <p className="truncate font-mono text-xs">{diag.endpoints.webhookUrl}</p>
              </div>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => copyText(diag.endpoints.webhookUrl, "Webhook Callback URL")}
              >
                <Copy className="h-3.5 w-3.5" />
                Copy
              </Button>
            </div>
          </div>
        </Card>
      )}

      <Card className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold">Step 3: Connect Account & Build First Campaign</h2>
          <p className="text-xs text-slate-500">
            {diag?.accounts.length
              ? `${diag.accounts.length} account(s) connected. You can now launch campaigns.`
              : "Once secrets are set, connect your Instagram Professional account."}
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" onClick={() => navigate("/accounts")}>
            Go to Instagram Accounts
          </Button>
          <Button onClick={() => navigate("/builder")}>Open Campaign Builder</Button>
        </div>
      </Card>
    </div>
  );
}
