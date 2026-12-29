import React, { useEffect, useState } from "react";
import { BRAND } from "../../shared/brand";
import { BrandFooter, BrandLogo } from "../components/Brand";
import { apiFetch } from "../lib/api";
import { AlertBanner, Badge, Card, Spinner, StatCard } from "../components/Ui";

export function PublicReportPage({ shareSlug }: { shareSlug: string }) {
  const [report, setReport] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<any>(`/api/public/reports/${encodeURIComponent(shareSlug)}`)
      .then(setReport)
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [shareSlug]);

  if (loading) return <Spinner label="Loading campaign report..." />;
  if (error || !report) return <AlertBanner type="error" message={error || "Report not found"} />;

  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 py-12">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-indigo-500">
            CRSIE AutoDM Client Report
          </p>
          <h1 className="mt-1 text-2xl font-bold">{report.name}</h1>
        <p className="mt-1 text-xs text-slate-500">@{report.accountUsername}</p>
        </div>
        <Badge variant={report.status === "ACTIVE" ? "success" : "neutral"}>
          {report.status}
        </Badge>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label="DMs Sent" value={report.sent} tone="indigo" />
        <StatCard label="Link Clicks" value={report.clicks} tone="emerald" />
        <StatCard label="Click-Through Rate" value={`${report.ctr}%`} tone="amber" />
      </div>

      <Card>
        <p className="text-xs font-semibold text-slate-500">Trigger Keywords</p>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {(report.keywords || []).map((k: string) => (
            <Badge key={k} variant="info">
              {k}
            </Badge>
          ))}
        </div>
      </Card>
      <BrandFooter compact />
    </div>
  );
}

export function LegalPage({ kind }: { kind: "privacy" | "terms" | "data-deletion" }) {
  const titles = {
    privacy: "Privacy Policy",
    terms: "Terms of Service",
    "data-deletion": "User Data Deletion Instructions",
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 py-12">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="mb-3">
            <BrandLogo size="sm" />
          </div>
          <h1 className="mt-1 text-2xl font-bold text-slate-900 dark:text-white">
            {titles[kind]}
          </h1>
          <p className="mt-1 text-xs text-slate-500">Effective Date: December 29, 2026</p>
        </div>
        <div className="flex gap-3 text-xs font-medium text-indigo-600 dark:text-indigo-400">
          <a href="/about" className="hover:underline">About</a>
          <a href="/privacy" className="hover:underline">Privacy</a>
          <a href="/terms" className="hover:underline">Terms</a>
          <a href="/data-deletion" className="hover:underline">Data Deletion</a>
        </div>
      </div>

      <Card className="space-y-5 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
        {kind === "privacy" && (
          <>
            <section className="space-y-2">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                1. Overview
              </h2>
              <p>
                <strong>CRSIE AutoDM</strong> (&ldquo;the Application&rdquo;, &ldquo;we&rdquo;, &ldquo;our&rdquo;) provides Instagram comment-to-direct-message automation, inbox management, and link analytics for authorized Instagram Professional (Business and Creator) accounts using the official Meta / Instagram Graph API.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                2. Information We Collect & Process
              </h2>
              <ul className="list-disc space-y-1 pl-5">
                <li>
                  <strong>Account & Authentication Data:</strong> Workspace user email address, display name, and salted PBKDF2-SHA256 password hash.
                </li>
                <li>
                  <strong>Connected Instagram Professional Account Data:</strong> Instagram Account ID, username, display name, profile picture URL, media IDs/captions/permalinks, and OAuth access tokens (encrypted at rest using AES-256-GCM).
                </li>
                <li>
                  <strong>Comment & Messaging Webhook Data:</strong> Comment IDs, media IDs, comment text, commenter Instagram-Scoped IDs (IGSIDs) and usernames, inbound direct messages, and quick-reply/postback payloads received via Meta webhooks for accounts that explicitly authorize the Application.
                </li>
                <li>
                  <strong>Link Click Analytics:</strong> Redirect click timestamps, SHA-256 hashed IP addresses (used only for aggregate counting; raw IPs are not stored), user-agent headers, and referrer URLs on tracked links.
                </li>
              </ul>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                3. How We Use Meta / Instagram Data
              </h2>
              <p>We process Meta Platform Data strictly to provide the features authorized by the Instagram account owner:</p>
              <ul className="list-disc space-y-1 pl-5">
                <li>Matching incoming comments against user-defined campaign keywords.</li>
                <li>Sending one Meta-compliant private reply DM and optional public comment reply when a comment matches an active automation.</li>
                <li>Displaying and replying to Instagram DM conversations inside the workspace Inbox within Meta&apos;s 24-hour messaging window.</li>
                <li>Generating aggregate campaign delivery and link click statistics.</li>
              </ul>
              <p>
                We <strong>never</strong> sell, rent, or transfer Instagram or Meta Platform Data to third-party data brokers, advertisers, or unrelated services, and we never use scraping or unofficial Instagram APIs.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                4. Data Storage, Security & Infrastructure
              </h2>
              <p>
                CRSIE AutoDM runs on Cloudflare Workers, Cloudflare D1, Cloudflare KV, and Cloudflare Queues. All traffic is encrypted in transit via HTTPS/TLS. Instagram OAuth tokens are encrypted at rest with AES-256-GCM using a private Worker encryption secret and are never exposed to client browsers or application logs. All incoming Meta webhook requests are verified using HMAC-SHA256 (<code>X-Hub-Signature-256</code>).
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                5. Data Retention & User Rights (Access & Deletion)
              </h2>
              <p>
                We retain connected account data, comments, and conversation logs only while the Instagram Professional account remains connected to the workspace. Account owners may revoke access or permanently delete their data at any time by following our{" "}
                <a href="/data-deletion" className="font-medium text-indigo-600 underline dark:text-indigo-400">
                  User Data Deletion Instructions
                </a>
                .
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                6. Contact Information
              </h2>
              <p>
                For privacy inquiries, data access, or deletion requests, contact the application administrator at{" "}
                <a href={`mailto:${BRAND.supportEmail}`} className="font-medium text-indigo-600 underline dark:text-indigo-400">
                  {BRAND.supportEmail}
                </a>
                .
              </p>
            </section>
          </>
        )}

        {kind === "terms" && (
          <>
            <section className="space-y-2">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                1. Acceptance & Authorized Use
              </h2>
              <p>
                By connecting an Instagram Professional account to CRSIE AutoDM, you confirm that you own or are authorized to manage that account and agree to comply with Meta Platform Terms, Instagram Community Guidelines, and Instagram Messaging Policies.
              </p>
            </section>
            <section className="space-y-2">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                2. Meta Messaging & Rate Limits
              </h2>
              <p>
                You may only use automated private replies to respond to users who comment on your connected media within Meta&apos;s 7-day private reply window and 24-hour customer messaging window. Unsolicited bulk messaging or spam is strictly prohibited.
              </p>
            </section>
            <section className="space-y-2">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                3. Contact
              </h2>
              <p>
                Questions regarding these Terms may be sent to{" "}
                <a href={`mailto:${BRAND.supportEmail}`} className="font-medium text-indigo-600 underline dark:text-indigo-400">
                  {BRAND.supportEmail}
                </a>
                .
              </p>
            </section>
          </>
        )}

        {kind === "data-deletion" && (
          <>
            <section className="space-y-2">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                How to Delete Your Instagram Data
              </h2>
              <p>
                You can remove your Instagram Professional account and all associated tokens, campaigns, comments, contacts, conversations, and DM logs from CRSIE AutoDM using any of the following methods:
              </p>
              <ol className="list-decimal space-y-1.5 pl-5">
                <li>
                  <strong>In CRSIE AutoDM Dashboard:</strong> Sign in, open <strong>Instagram Accounts</strong>, and click <strong>Disconnect</strong> on your account. This immediately deletes the encrypted token and cascades deletion of all related campaigns, contacts, comments, messages, and jobs from Cloudflare D1.
                </li>
                <li>
                  <strong>In Instagram / Meta Settings:</strong> Open Instagram → <strong>Settings → Apps and Websites</strong> (or Meta Business Integrations) and remove CRSIE AutoDM to revoke OAuth access immediately.
                </li>
                <li>
                  <strong>Automated Meta Data Deletion Callback:</strong> Meta Platform deletion requests sent to <code>/api/meta/data-deletion</code> remove the associated account data and return a confirmation code.
                </li>
                <li>
                  <strong>Email Request:</strong> Send a deletion request to{" "}
                  <a href={`mailto:${BRAND.supportEmail}`} className="font-medium text-indigo-600 underline dark:text-indigo-400">
                    {BRAND.supportEmail}
                  </a>{" "}
                  with your Instagram username or account ID. Requests are processed within 48 hours.
                </li>
              </ol>
            </section>
          </>
        )}
      </Card>
      <BrandFooter compact />
    </div>
  );
}
