import React, { useEffect, useState } from "react";
import { Film, Image, RefreshCw, Sparkles } from "lucide-react";
import { apiFetch } from "../lib/api";
import { useRouter } from "../lib/router";
import { AlertBanner, Badge, Button, Card, PageHeader, Spinner } from "../components/Ui";

interface MediaItem {
  id: string;
  caption?: string;
  media_type: string;
  media_product_type?: string;
  media_url?: string;
  thumbnail_url?: string;
  timestamp: string;
  permalink?: string;
  comments_count?: number;
}

export function PostsPage() {
  const { navigate } = useRouter();
  const [items, setItems] = useState<MediaItem[]>([]);
  const [account, setAccount] = useState<{ id: string; username: string } | null>(null);
  const [cached, setCached] = useState(false);
  const [filter, setFilter] = useState<"ALL" | "REELS" | "IMAGE">("ALL");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = (refresh = false) => {
    setLoading(true);
    setError(null);
    apiFetch<{ items: MediaItem[]; account: { id: string; username: string } | null; cached?: boolean }>(
      `/api/instagram/media${refresh ? "?refresh=1" : ""}`
    )
      .then((res) => {
        setItems(res.items || []);
        setAccount(res.account);
        setCached(Boolean(res.cached));
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load(false);
  }, []);

  const filtered = items.filter((m) => {
    if (filter === "ALL") return true;
    if (filter === "REELS") return m.media_product_type === "REELS" || m.media_type === "VIDEO";
    return m.media_type === "IMAGE" || m.media_type === "CAROUSEL_ALBUM";
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Posts & Reels"
        subtitle={
          account
            ? `Media discovered from @${account.username} ${cached ? "(KV cached)" : "(live from Meta API)"}`
            : "Connect an Instagram Professional account to browse Posts and Reels"
        }
        actions={
          <div className="flex items-center gap-2">
            {(["ALL", "REELS", "IMAGE"] as const).map((tab) => (
              <Button
                key={tab}
                size="sm"
                variant={filter === tab ? "primary" : "secondary"}
                onClick={() => setFilter(tab)}
              >
                {tab === "ALL" ? "All Media" : tab === "REELS" ? "Reels / Video" : "Posts / Carousel"}
              </Button>
            ))}
            <Button size="sm" variant="secondary" onClick={() => load(true)}>
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh
            </Button>
          </div>
        }
      />

      {error && <AlertBanner type="error" message={error} />}

      {loading ? (
        <Spinner label="Fetching Instagram media..." />
      ) : filtered.length === 0 ? (
        <Card className="py-12 text-center">
          <Film className="mx-auto h-10 w-10 text-slate-400" />
          <p className="mt-3 text-sm font-medium">No posts or reels found</p>
          <p className="mt-1 text-xs text-slate-500">
            Connect an Instagram account in Instagram Accounts to discover media automatically.
          </p>
        </Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((m) => (
            <Card key={m.id} className="flex flex-col justify-between space-y-3 p-4">
              <div>
                <div className="relative mb-3 aspect-video overflow-hidden rounded-lg bg-slate-100 dark:bg-slate-800">
                  {m.thumbnail_url || m.media_url ? (
                    <img
                      src={m.thumbnail_url || m.media_url}
                      alt={m.caption || m.id}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full items-center justify-center text-slate-400">
                      <Image className="h-8 w-8" />
                    </div>
                  )}
                  <div className="absolute top-2 left-2">
                    <Badge variant="info">{m.media_product_type || m.media_type}</Badge>
                  </div>
                </div>
                <p className="line-clamp-2 text-xs text-slate-700 dark:text-slate-300">
                  {m.caption || "(No caption)"}
                </p>
                <p className="mt-1 text-[11px] text-slate-400">
                  ID: {m.id} • {new Date(m.timestamp).toLocaleDateString()}
                </p>
              </div>
              <Button
                size="sm"
                onClick={() =>
                  navigate(
                    `/builder?postId=${encodeURIComponent(m.id)}${
                      account ? `&accountId=${encodeURIComponent(account.id)}` : ""
                    }`
                  )
                }
              >
                <Sparkles className="h-3.5 w-3.5" />
                Create Automation
              </Button>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
