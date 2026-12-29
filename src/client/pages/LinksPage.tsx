import React, { useEffect, useState } from "react";
import { Copy, ExternalLink, Plus, Trash2 } from "lucide-react";
import { apiFetch, ApiError } from "../lib/api";
import { AlertBanner, Badge, Button, Card, PageHeader, Spinner } from "../components/Ui";

interface LinkRow {
  id: string;
  slug: string;
  label: string | null;
  linkType: string;
  destinationUrl: string;
  clickCount: number;
  campaignName: string | null;
}

export function LinksPage() {
  const [links, setLinks] = useState<LinkRow[]>([]);
  const [label, setLabel] = useState("");
  const [url, setUrl] = useState("");
  const [linkType, setLinkType] = useState<"WEBSITE" | "PDF" | "CALENDAR" | "CHECKOUT">("WEBSITE");
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = () => {
    setLoading(true);
    apiFetch<LinkRow[]>("/api/links")
      .then(setLinks)
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, []);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch("/api/links", {
        method: "POST",
        body: JSON.stringify({ label, destinationUrl: url, linkType }),
      });
      setLabel("");
      setUrl("");
      load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Invalid link");
    }
  }

  async function handleDelete(id: string) {
    await apiFetch(`/api/links/${id}`, { method: "DELETE" });
    load();
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Link Tracking"
        subtitle="Create tracked Website & PDF delivery links (/r/:slug) with click analytics"
      />

      {notice && <AlertBanner type="success" message={notice} />}
      {error && <AlertBanner type="error" message={error} />}

      <Card>
        <form onSubmit={handleCreate} className="grid gap-3 md:grid-cols-4">
          <input
            required
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="Label (e.g. Free PDF Guide)"
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
          />
          <input
            required
            type="url"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://your-site.com/guide.pdf"
            className="md:col-span-2 rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
          />
          <div className="flex gap-2">
            <select
              value={linkType}
              onChange={(e) => setLinkType(e.target.value as any)}
              className="rounded-lg border border-slate-300 px-2 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
            >
              <option value="WEBSITE">Website</option>
              <option value="PDF">PDF</option>
              <option value="CALENDAR">Calendar</option>
              <option value="CHECKOUT">Checkout</option>
            </select>
            <Button type="submit" size="sm">
              <Plus className="h-3.5 w-3.5" /> Add
            </Button>
          </div>
        </form>
      </Card>

      {loading ? (
        <Spinner />
      ) : (
        <Card className="overflow-x-auto p-0">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-800/50">
              <tr>
                <th className="px-4 py-3 font-medium">Label</th>
                <th className="px-4 py-3 font-medium">Type</th>
                <th className="px-4 py-3 font-medium">Tracked URL</th>
                <th className="px-4 py-3 font-medium">Clicks</th>
                <th className="px-4 py-3 font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {links.map((l) => {
                const shortUrl = `${window.location.origin}/r/${l.slug}`;
                return (
                  <tr key={l.id}>
                    <td className="px-4 py-3">
                      <p className="font-semibold">{l.label || l.slug}</p>
                      <p className="max-w-xs truncate text-slate-400">{l.destinationUrl}</p>
                    </td>
                    <td className="px-4 py-3">
                      <Badge variant="info">{l.linkType}</Badge>
                    </td>
                    <td className="px-4 py-3 font-mono text-indigo-600 dark:text-indigo-400">
                      /r/{l.slug}
                    </td>
                    <td className="px-4 py-3 font-bold">{l.clickCount}</td>
                    <td className="px-4 py-3">
                      <div className="flex gap-1">
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            navigator.clipboard?.writeText(shortUrl);
                            setNotice(`Copied ${shortUrl}`);
                          }}
                        >
                          <Copy className="h-3.5 w-3.5" />
                        </Button>
                        <a
                          href={shortUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="text-rose-500"
                          onClick={() => handleDelete(l.id)}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}
