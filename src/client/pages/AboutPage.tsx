import React from "react";
import {
  Code2,
  ExternalLink,
  GitBranch,
  Globe,
  HeartHandshake,
  Scale,
  ShieldCheck,
  User,
} from "lucide-react";
import { BRAND } from "../../shared/brand";
import { BrandLogo } from "../components/Brand";
import { Badge, Card, PageHeader } from "../components/Ui";

export function AboutPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        title={`About ${BRAND.appName}`}
        subtitle={BRAND.tagline}
      />

      <Card className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-5 dark:border-slate-800">
          <BrandLogo size="lg" showTagline />
          <div className="flex flex-wrap gap-2">
            <Badge variant="info">Version {BRAND.version}</Badge>
            <Badge variant="success">{BRAND.license} License</Badge>
            <Badge variant="neutral">Cloudflare Free-Tier</Badge>
          </div>
        </div>

        <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">
          {BRAND.description}
        </p>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
              <User className="h-3.5 w-3.5 text-indigo-500" />
              Developer Information
            </div>
            <p className="mt-2 text-sm font-semibold text-slate-900 dark:text-white">
              {BRAND.developerName}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {BRAND.developerBrand} • {BRAND.copyright}
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
              <Globe className="h-3.5 w-3.5 text-indigo-500" />
              Official Website
            </div>
            <a
              href={BRAND.officialWebsite}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-2 inline-flex items-center gap-1.5 text-sm font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
            >
              {BRAND.officialWebsite}
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Official {BRAND.developerBrand} portal & product updates
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
              <GitBranch className="h-3.5 w-3.5 text-indigo-500" />
              GitHub Repository
            </div>
            <a
              href={BRAND.repositoryUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-2 inline-flex items-center gap-1.5 text-sm font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
            >
              crsietech/crsie-autodm
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Open-source repository powered by Cloudflare Workers, D1, KV &amp; Queues
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
              <ShieldCheck className="h-3.5 w-3.5 text-indigo-500" />
              Legal, License & Privacy
            </div>
            <div className="mt-2 flex flex-wrap gap-3 text-xs font-semibold text-indigo-600 dark:text-indigo-400">
              <a href="/privacy" className="hover:underline">
                Privacy Policy
              </a>
              <a href="/terms" className="hover:underline">
                Terms of Service
              </a>
              <a href="/data-deletion" className="hover:underline">
                Data Deletion
              </a>
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Licensed under the {BRAND.license} License ({BRAND.copyright})
            </p>
          </div>
        </div>
      </Card>

      <Card className="space-y-3">
        <div className="flex items-center gap-2">
          <HeartHandshake className="h-4 w-4 text-indigo-500" />
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
            Open-Source Credits & License Notice
          </h2>
        </div>
        <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
          <strong>{BRAND.appName}</strong> is derived from the open-source{" "}
          <strong>{BRAND.upstream.projectName}</strong> project (
          <a
            href={BRAND.upstream.repositoryUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="text-indigo-600 underline dark:text-indigo-400"
          >
            {BRAND.upstream.repositoryUrl}
          </a>
          ), originally created by <strong>{BRAND.upstream.author}</strong> under the{" "}
          {BRAND.license} License. All original MIT copyright and license notices are preserved.
        </p>
        <div className="flex flex-wrap gap-2 pt-1">
          {[
            "React 19 + Vite",
            "TypeScript",
            "Tailwind CSS",
            "Hono",
            "Cloudflare Workers",
            "Cloudflare D1 + Drizzle ORM",
            "Cloudflare KV",
            "Cloudflare Queues",
            "Meta / Instagram Graph API",
          ].map((tech) => (
            <span
              key={tech}
              className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-1 text-[11px] font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300"
            >
              <Code2 className="h-3 w-3 text-indigo-500" />
              {tech}
            </span>
          ))}
        </div>
        <div className="flex items-center gap-1.5 pt-1 text-[11px] text-slate-500">
          <Scale className="h-3.5 w-3.5" />
          <span>
            {BRAND.copyright} • Original {BRAND.upstream.projectName} Copyright (c) 2026{" "}
            {BRAND.upstream.author}
          </span>
        </div>
      </Card>
    </div>
  );
}
