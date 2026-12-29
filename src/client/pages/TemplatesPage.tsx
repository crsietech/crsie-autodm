import React, { useEffect, useState } from "react";
import { Plus, Sparkles } from "lucide-react";
import type { BuiltInTemplate } from "../../shared/templates";
import { apiFetch, ApiError } from "../lib/api";
import { useRouter } from "../lib/router";
import { AlertBanner, Badge, Button, Card, PageHeader, Spinner } from "../components/Ui";

export function TemplatesPage() {
  const { navigate } = useRouter();
  const [system, setSystem] = useState<BuiltInTemplate[]>([]);
  const [custom, setCustom] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);

  const [name, setName] = useState("");
  const [keywords, setKeywords] = useState("LINK");
  const [dmMessage, setDmMessage] = useState("Hey {username}, here is your link: {link}");

  const load = () => {
    setLoading(true);
    apiFetch<{ system: BuiltInTemplate[]; custom: any[] }>("/api/templates")
      .then((res) => {
        setSystem(res.system);
        setCustom(res.custom);
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, []);

  async function createTemplate(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch("/api/templates", {
        method: "POST",
        body: JSON.stringify({
          name,
          keywords: keywords.split(",").map((k) => k.trim()).filter(Boolean),
          dmMessage,
        }),
      });
      setName("");
      setShowForm(false);
      load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to save template");
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Message Templates"
        subtitle="Battle-tested Comment-to-DM playbooks migrated from CampaignCue + custom reusable templates"
        actions={
          <Button onClick={() => setShowForm((s) => !s)}>
            <Plus className="h-4 w-4" />
            Save Custom Template
          </Button>
        }
      />

      {error && <AlertBanner type="error" message={error} />}

      {showForm && (
        <Card>
          <form onSubmit={createTemplate} className="grid gap-3 md:grid-cols-3">
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Template Name"
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
            />
            <input
              required
              value={keywords}
              onChange={(e) => setKeywords(e.target.value)}
              placeholder="Keywords (comma-separated)"
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
            />
            <div className="flex gap-2">
              <input
                required
                value={dmMessage}
                onChange={(e) => setDmMessage(e.target.value)}
                placeholder="DM body"
                className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              />
              <Button type="submit" size="sm">Save</Button>
            </div>
          </form>
        </Card>
      )}

      {loading ? (
        <Spinner />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {custom.map((tpl) => (
            <Card key={tpl.id} className="flex flex-col justify-between space-y-3">
              <div>
                <div className="flex items-center justify-between">
                  <Badge variant="info">Custom</Badge>
                </div>
                <h3 className="mt-2 font-semibold">{tpl.name}</h3>
                <p className="mt-1 text-xs text-slate-500">{tpl.dmMessage}</p>
              </div>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => navigate("/builder")}
              >
                Use in Builder
              </Button>
            </Card>
          ))}

          {system.map((tpl) => (
            <Card key={tpl.slug} className="flex flex-col justify-between space-y-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Badge variant="info">{tpl.category}</Badge>
                  {tpl.linkType && <Badge variant="neutral">{tpl.linkType}</Badge>}
                </div>
                <h3 className="font-semibold text-slate-900 dark:text-white">
                  {tpl.name}
                </h3>
                <p className="text-xs text-slate-500">{tpl.description}</p>
                <div className="flex flex-wrap gap-1 pt-1">
                  {tpl.keywords.map((kw) => (
                    <span
                      key={kw}
                      className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] dark:bg-slate-800"
                    >
                      {kw}
                    </span>
                  ))}
                </div>
              </div>
              <Button
                size="sm"
                onClick={() => navigate(`/builder?template=${encodeURIComponent(tpl.slug)}`)}
              >
                <Sparkles className="h-3.5 w-3.5" />
                Launch Template
              </Button>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
