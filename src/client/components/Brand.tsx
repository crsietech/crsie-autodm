import React from "react";
import { Bot, ExternalLink } from "lucide-react";
import { BRAND } from "../../shared/brand";
import { useRouter } from "../lib/router";

export function BrandLogo({
  size = "md",
  showTagline = false,
}: {
  size?: "sm" | "md" | "lg";
  showTagline?: boolean;
}) {
  const boxSize =
    size === "lg"
      ? "h-14 w-14 rounded-2xl"
      : size === "sm"
        ? "h-8 w-8 rounded-lg"
        : "h-9 w-9 rounded-xl";
  const iconSize = size === "lg" ? "h-7 w-7" : size === "sm" ? "h-4 w-4" : "h-5 w-5";

  return (
    <div className="inline-flex items-center gap-2.5">
      <div
        className={`flex shrink-0 items-center justify-center bg-gradient-to-br from-indigo-500 via-violet-500 to-fuchsia-500 text-white shadow-sm ${boxSize}`}
      >
        <Bot className={iconSize} />
      </div>
      <div className="text-left">
        <div className="flex items-center gap-1.5">
          <span
            className={`font-bold tracking-tight text-slate-900 dark:text-white ${
              size === "lg" ? "text-xl" : "text-sm"
            }`}
          >
            {BRAND.appName}
          </span>
          <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-600 dark:bg-indigo-950/70 dark:text-indigo-300">
            v{BRAND.version}
          </span>
        </div>
        {showTagline && (
          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            {BRAND.tagline}
          </p>
        )}
      </div>
    </div>
  );
}

export function BrandFooter({ compact = false }: { compact?: boolean }) {
  const { navigate } = useRouter();

  return (
    <footer
      className={`border-t border-slate-200/80 text-xs text-slate-500 dark:border-slate-800/80 dark:text-slate-400 ${
        compact ? "mt-6 pt-4" : "mt-10 py-5"
      }`}
    >
      <div className="flex flex-col items-center justify-between gap-2 text-center sm:flex-row sm:text-left">
        <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 sm:justify-start">
          <span>
            Developed by{" "}
            <strong className="font-semibold text-slate-700 dark:text-slate-200">
              {BRAND.developerName}
            </strong>
          </span>
          <span aria-hidden="true">•</span>
          <span>
            Powered by{" "}
            <a
              href={BRAND.officialWebsite}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
            >
              {BRAND.developerBrand}
              <ExternalLink className="h-3 w-3" />
            </a>
          </span>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-3 text-[11px]">
          <span>
            {BRAND.copyright} • {BRAND.license} License
          </span>
          <button
            type="button"
            onClick={() => navigate("/about")}
            className="cursor-pointer font-medium hover:text-slate-800 hover:underline dark:hover:text-slate-200"
          >
            About
          </button>
          <a
            href="/privacy"
            className="font-medium hover:text-slate-800 hover:underline dark:hover:text-slate-200"
          >
            Privacy
          </a>
        </div>
      </div>
    </footer>
  );
}
