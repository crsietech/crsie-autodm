import React, { useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  Clock,
  GitBranch,
  Link2,
  MessageCircle,
  MessageSquarePlus,
  MousePointer,
  Play,
  Plus,
  Save,
  ShieldCheck,
  Sparkles,
  Trash2,
} from "lucide-react";
import { SYSTEM_TEMPLATES, buildDefaultWorkflowGraph } from "../../shared/templates";
import type {
  MatchMode,
  WorkflowEdgeDTO,
  WorkflowNodeDTO,
  WorkflowNodeType,
} from "../../shared/types";
import { apiFetch, ApiError } from "../lib/api";
import { useRouter } from "../lib/router";
import { AlertBanner, Badge, Button, Card, PageHeader, Spinner } from "../components/Ui";

interface AccountOption {
  id: string;
  username: string;
  followVerificationSupported: boolean;
}

const NODE_PALETTE: Array<{
  type: WorkflowNodeType;
  label: string;
  color: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { type: "TRIGGER", label: "Comment Trigger", color: "border-indigo-500 bg-indigo-50 dark:bg-indigo-950/60", icon: Play },
  { type: "PUBLIC_REPLY", label: "Public Reply", color: "border-sky-500 bg-sky-50 dark:bg-sky-950/60", icon: MessageSquarePlus },
  { type: "CONDITION", label: "Condition", color: "border-amber-500 bg-amber-50 dark:bg-amber-950/60", icon: GitBranch },
  { type: "FOLLOW_CHECK", label: "Follow Check", color: "border-violet-500 bg-violet-50 dark:bg-violet-950/60", icon: ShieldCheck },
  { type: "DELAY", label: "Delay", color: "border-slate-500 bg-slate-100 dark:bg-slate-800", icon: Clock },
  { type: "MESSAGE", label: "DM Message", color: "border-emerald-500 bg-emerald-50 dark:bg-emerald-950/60", icon: MessageCircle },
  { type: "BUTTONS", label: "Buttons & Quick Replies", color: "border-fuchsia-500 bg-fuchsia-50 dark:bg-fuchsia-950/60", icon: MousePointer },
  { type: "LINK_DELIVERY", label: "Link / PDF Delivery", color: "border-teal-500 bg-teal-50 dark:bg-teal-950/60", icon: Link2 },
  { type: "END", label: "Workflow Complete", color: "border-rose-500 bg-rose-50 dark:bg-rose-950/60", icon: CheckCircle2 },
];

export function CampaignBuilderPage({ campaignId }: { campaignId?: string }) {
  const { search, navigate } = useRouter();
  const [accounts, setAccounts] = useState<AccountOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Campaign Metadata
  const [instagramAccountId, setInstagramAccountId] = useState("");
  const [name, setName] = useState("New Comment-to-DM Flow");
  const [status, setStatus] = useState<"ACTIVE" | "PAUSED" | "DRAFT">("ACTIVE");
  const [triggerType, setTriggerType] = useState<"SPECIFIC_POST" | "ALL_POSTS">("SPECIFIC_POST");
  const [postId, setPostId] = useState("");
  const [matchMode, setMatchMode] = useState<MatchMode>("EXACT");
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [keywordsText, setKeywordsText] = useState("LINK, GUIDE");
  const [publicReplyEnabled, setPublicReplyEnabled] = useState(true);
  const [publicReplyText, setPublicReplyText] = useState("Sent you the link in your DMs, @{username}!");
  const [dmMessage, setDmMessage] = useState("Hey {username}, here is the link you asked for: {link}");
  const [trackedUrl, setTrackedUrl] = useState("https://example.com/guide");
  const [trackedLinkType, setTrackedLinkType] = useState<"WEBSITE" | "PDF" | "CALENDAR" | "CHECKOUT">("WEBSITE");
  const [followVerificationEnabled, setFollowVerificationEnabled] = useState(false);

  // Visual Graph State
  const [nodes, setNodes] = useState<WorkflowNodeDTO[]>([]);
  const [edges, setEdges] = useState<WorkflowEdgeDTO[]>([]);
  const [selectedNodeKey, setSelectedNodeKey] = useState<string | null>(null);
  const [connectingFrom, setConnectingFrom] = useState<string | null>(null);
  const draggingRef = useRef<{ nodeKey: string; offsetX: number; offsetY: number } | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(search);
    const tplSlug = params.get("template");
    const prePostId = params.get("postId");
    const preAccId = params.get("accountId");

    Promise.all([
      apiFetch<AccountOption[]>("/api/instagram/accounts"),
      campaignId ? apiFetch<any>(`/api/campaigns/${campaignId}`) : Promise.resolve(null),
    ])
      .then(([accList, existing]) => {
        setAccounts(accList);
        if (existing) {
          setInstagramAccountId(existing.instagramAccountId);
          setName(existing.name);
          setStatus(existing.status);
          setTriggerType(existing.triggerType);
          setPostId(existing.postId);
          setMatchMode(existing.matchMode);
          setCaseSensitive(Boolean(existing.caseSensitive));
          setKeywordsText((existing.keywords || []).join(", "));
          setPublicReplyEnabled(Boolean(existing.publicReplyEnabled));
          setPublicReplyText(existing.publicReplyTemplates?.[0] || "");
          setDmMessage(existing.dmMessage);
          setFollowVerificationEnabled(Boolean(existing.followVerificationEnabled));
          if (existing.trackedLinks?.[0]) {
            setTrackedUrl(existing.trackedLinks[0].destinationUrl);
            setTrackedLinkType(existing.trackedLinks[0].linkType);
          }
          setNodes(existing.nodes || []);
          setEdges(existing.edges || []);
          setSelectedNodeKey(existing.nodes?.[0]?.nodeKey ?? null);
        } else {
          if (preAccId) setInstagramAccountId(preAccId);
          else if (accList[0]) setInstagramAccountId(accList[0].id);
          if (prePostId) setPostId(prePostId);

          const tpl = tplSlug
            ? SYSTEM_TEMPLATES.find((t) => t.slug === tplSlug)
            : undefined;
          if (tpl) {
            setName(tpl.name);
            setKeywordsText(tpl.keywords.join(", "));
            setMatchMode(tpl.matchMode);
            setPublicReplyText(tpl.publicReplyText);
            setDmMessage(tpl.dmMessage);
            if (tpl.linkUrl) setTrackedUrl(tpl.linkUrl);
            if (tpl.linkType) setTrackedLinkType(tpl.linkType);
          }

          const initial = buildDefaultWorkflowGraph({
            postId: prePostId || "ALL_POSTS",
            keywords: tpl ? tpl.keywords : ["LINK", "GUIDE"],
            matchMode: tpl ? tpl.matchMode : "EXACT",
            publicReplyEnabled: true,
            publicReplyText: tpl?.publicReplyText || "Sent you the link in your DMs, @{username}!",
            dmMessage: tpl?.dmMessage || "Hey {username}, here is the link you asked for: {link}",
            linkUrl: tpl?.linkUrl || "https://example.com/guide",
            linkType: tpl?.linkType || "WEBSITE",
            buttons: tpl?.buttons,
            quickReplies: tpl?.quickReplies,
          });
          setNodes(initial.nodes);
          setEdges(initial.edges);
          setSelectedNodeKey(initial.nodes[0]?.nodeKey ?? null);
        }
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [campaignId, search]);

  const selectedAccount = accounts.find((a) => a.id === instagramAccountId);
  const selectedNode = nodes.find((n) => n.nodeKey === selectedNodeKey) ?? null;

  function addNode(type: WorkflowNodeType) {
    const key = `${type.toLowerCase()}_${Date.now().toString(36).slice(-4)}`;
    const meta = NODE_PALETTE.find((p) => p.type === type)!;
    const newNode: WorkflowNodeDTO = {
      nodeKey: key,
      nodeType: type,
      label: meta.label,
      positionX: 120 + (nodes.length % 4) * 240,
      positionY: 80 + Math.floor(nodes.length / 4) * 150,
      config:
        type === "DELAY"
          ? { delaySeconds: 60 }
          : type === "MESSAGE"
            ? { text: dmMessage }
            : type === "LINK_DELIVERY"
              ? { text: dmMessage, linkUrl: trackedUrl, linkType: trackedLinkType }
              : {},
    };
    setNodes((prev) => [...prev, newNode]);
    setSelectedNodeKey(key);
  }

  function removeNode(key: string) {
    setNodes((prev) => prev.filter((n) => n.nodeKey !== key));
    setEdges((prev) =>
      prev.filter((e) => e.sourceNodeKey !== key && e.targetNodeKey !== key)
    );
    if (selectedNodeKey === key) setSelectedNodeKey(null);
  }

  function handleCanvasMouseMove(e: React.MouseEvent<HTMLDivElement>) {
    if (!draggingRef.current) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.max(16, e.clientX - rect.left - draggingRef.current.offsetX);
    const y = Math.max(16, e.clientY - rect.top - draggingRef.current.offsetY);
    const dragKey = draggingRef.current.nodeKey;
    setNodes((prev) =>
      prev.map((n) =>
        n.nodeKey === dragKey ? { ...n, positionX: Math.round(x), positionY: Math.round(y) } : n
      )
    );
  }

  function handleCanvasMouseUp() {
    draggingRef.current = null;
  }

  function completeConnection(targetKey: string) {
    if (!connectingFrom || connectingFrom === targetKey) {
      setConnectingFrom(null);
      return;
    }
    setEdges((prev) => {
      const exists = prev.some(
        (e) => e.sourceNodeKey === connectingFrom && e.targetNodeKey === targetKey
      );
      if (exists) return prev;
      return [
        ...prev,
        {
          sourceNodeKey: connectingFrom,
          targetNodeKey: targetKey,
          sourceHandle: "default",
          label: "Next",
        },
      ];
    });
    setConnectingFrom(null);
  }

  function updateSelectedConfig(patch: Record<string, unknown>) {
    if (!selectedNodeKey) return;
    setNodes((prev) =>
      prev.map((n) =>
        n.nodeKey === selectedNodeKey
          ? { ...n, config: { ...n.config, ...patch } }
          : n
      )
    );
  }

  async function handleSave() {
    setError(null);
    setNotice(null);
    if (!instagramAccountId) {
      setError("Connect and select an Instagram account before saving.");
      return;
    }
    const keywords = keywordsText
      .split(",")
      .map((k) => k.trim())
      .filter(Boolean);

    setSaving(true);
    try {
      const body = {
        instagramAccountId,
        name,
        status,
        triggerType,
        postId: triggerType === "ALL_POSTS" ? "ALL_POSTS" : postId || "ALL_POSTS",
        matchMode,
        caseSensitive,
        keywords,
        publicReplyEnabled,
        publicReplyTemplates: publicReplyText ? [publicReplyText] : [],
        dmMessage,
        followVerificationEnabled,
        trackedDestinationUrl: trackedUrl || null,
        trackedLinkType,
        nodes,
        edges,
      };

      if (campaignId) {
        await apiFetch(`/api/campaigns/${campaignId}`, {
          method: "PATCH",
          body: JSON.stringify(body),
        });
        setNotice("Campaign workflow saved to Cloudflare D1.");
      } else {
        const res = await apiFetch<{ id: string }>("/api/campaigns", {
          method: "POST",
          body: JSON.stringify(body),
        });
        setNotice("Campaign created!");
        navigate(`/builder/${res.id}`);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to save campaign");
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <Spinner label="Loading Campaign Builder..." />;

  return (
    <div className="space-y-4">
      <PageHeader
        title={campaignId ? `Flow Builder: ${name}` : "Visual Campaign Builder"}
        subtitle="Drag nodes, connect workflow branches, and configure Instagram Comment-to-DM automation"
        actions={
          <>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as any)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium dark:border-slate-700 dark:bg-slate-800"
            >
              <option value="ACTIVE">Active</option>
              <option value="PAUSED">Paused</option>
              <option value="DRAFT">Draft</option>
            </select>
            <Button onClick={handleSave} disabled={saving}>
              <Save className="h-4 w-4" />
              {saving ? "Saving..." : "Save Flow"}
            </Button>
          </>
        }
      />

      {notice && <AlertBanner type="success" message={notice} />}
      {error && <AlertBanner type="error" message={error} />}

      {/* Top Campaign Bar */}
      <Card className="grid gap-3 md:grid-cols-4">
        <div>
          <label className="mb-1 block text-[11px] font-medium text-slate-500">Campaign Name</label>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
          />
        </div>
        <div>
          <label className="mb-1 block text-[11px] font-medium text-slate-500">Instagram Account</label>
          <select
            value={instagramAccountId}
            onChange={(e) => setInstagramAccountId(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
          >
            {accounts.length === 0 && <option value="">No accounts connected</option>}
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                @{a.username}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="mb-1 block text-[11px] font-medium text-slate-500">Trigger Scope</label>
          <select
            value={triggerType}
            onChange={(e) => setTriggerType(e.target.value as any)}
            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
          >
            <option value="SPECIFIC_POST">Specific Post / Reel ID</option>
            <option value="ALL_POSTS">All Posts & Reels</option>
          </select>
        </div>
        <div>
          <label className="mb-1 block text-[11px] font-medium text-slate-500">
            Post / Reel Media ID
          </label>
          <input
            disabled={triggerType === "ALL_POSTS"}
            value={triggerType === "ALL_POSTS" ? "ALL_POSTS" : postId}
            onChange={(e) => setPostId(e.target.value)}
            placeholder="Pick from Posts & Reels or paste ID"
            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800"
          />
        </div>
      </Card>

      <div className="grid gap-4 lg:grid-cols-12">
        {/* Node Palette */}
        <Card className="space-y-2 lg:col-span-2">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Add Node
          </p>
          <div className="space-y-1.5">
            {NODE_PALETTE.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.type}
                  onClick={() => addNode(item.type)}
                  className="flex w-full cursor-pointer items-center gap-2 rounded-lg border border-slate-200 px-2.5 py-2 text-left text-xs font-medium transition hover:border-indigo-400 hover:bg-indigo-50/50 dark:border-slate-700 dark:hover:bg-slate-800"
                >
                  <Icon className="h-3.5 w-3.5 shrink-0 text-indigo-500" />
                  <span className="truncate">{item.label}</span>
                  <Plus className="ml-auto h-3 w-3 text-slate-400" />
                </button>
              );
            })}
          </div>
          {connectingFrom && (
            <div className="rounded-lg bg-indigo-50 p-2 text-[11px] text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300">
              Click any target node to connect from <strong>{connectingFrom}</strong>, or{" "}
              <button className="underline" onClick={() => setConnectingFrom(null)}>
                cancel
              </button>
              .
            </div>
          )}
        </Card>

        {/* Interactive Drag-and-Drop Canvas */}
        <div
          onMouseMove={handleCanvasMouseMove}
          onMouseUp={handleCanvasMouseUp}
          onMouseLeave={handleCanvasMouseUp}
          className="flow-canvas-grid relative min-h-[540px] overflow-auto rounded-xl border border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-950 lg:col-span-6"
        >
          <svg className="pointer-events-none absolute inset-0 h-full w-full min-w-[1100px] min-h-[540px]">
            {edges.map((edge, idx) => {
              const src = nodes.find((n) => n.nodeKey === edge.sourceNodeKey);
              const tgt = nodes.find((n) => n.nodeKey === edge.targetNodeKey);
              if (!src || !tgt) return null;
              const x1 = src.positionX + 200;
              const y1 = src.positionY + 38;
              const x2 = tgt.positionX;
              const y2 = tgt.positionY + 38;
              const dx = Math.abs(x2 - x1) * 0.5;
              const d = `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
              return (
                <g key={`${edge.sourceNodeKey}-${edge.targetNodeKey}-${idx}`}>
                  <path
                    d={d}
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={2}
                    className="text-indigo-400 dark:text-indigo-500"
                  />
                </g>
              );
            })}
          </svg>

          {nodes.map((node) => {
            const meta = NODE_PALETTE.find((p) => p.type === node.nodeType);
            const Icon = meta?.icon ?? Sparkles;
            const isSelected = selectedNodeKey === node.nodeKey;
            return (
              <div
                key={node.nodeKey}
                style={{ left: node.positionX, top: node.positionY, width: 200 }}
                onMouseDown={(e) => {
                  const rect = (e.currentTarget.parentElement as HTMLElement).getBoundingClientRect();
                  draggingRef.current = {
                    nodeKey: node.nodeKey,
                    offsetX: e.clientX - rect.left - node.positionX,
                    offsetY: e.clientY - rect.top - node.positionY,
                  };
                  if (connectingFrom) {
                    completeConnection(node.nodeKey);
                  } else {
                    setSelectedNodeKey(node.nodeKey);
                  }
                }}
                className={`absolute cursor-grab select-none rounded-xl border-2 bg-white p-3 shadow-sm transition active:cursor-grabbing dark:bg-slate-900 ${
                  isSelected
                    ? "border-indigo-500 ring-2 ring-indigo-500/20"
                    : "border-slate-200 dark:border-slate-700"
                }`}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <Icon className="h-3.5 w-3.5 shrink-0 text-indigo-500" />
                    <span className="truncate text-xs font-semibold">{node.label}</span>
                  </div>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      removeNode(node.nodeKey);
                    }}
                    className="text-slate-400 hover:text-rose-500"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
                <p className="mt-1 truncate text-[11px] text-slate-500">
                  {node.nodeType === "TRIGGER" && `Keywords: ${keywordsText}`}
                  {node.nodeType === "DELAY" && `Wait ${node.config.delaySeconds ?? 60}s`}
                  {(node.nodeType === "MESSAGE" ||
                    node.nodeType === "BUTTONS" ||
                    node.nodeType === "LINK_DELIVERY") &&
                    (node.config.text || dmMessage)}
                  {node.nodeType === "PUBLIC_REPLY" && (node.config.replyTemplates?.[0] || publicReplyText)}
                  {node.nodeType === "FOLLOW_CHECK" && "Verify follower status"}
                  {node.nodeType === "END" && "Done"}
                </p>
                <div className="mt-2 flex justify-end">
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      setConnectingFrom(node.nodeKey);
                    }}
                    className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 hover:bg-indigo-100 hover:text-indigo-700 dark:bg-slate-800 dark:text-slate-300"
                  >
                    Connect →
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {/* Right Inspector & Phone Preview */}
        <Card className="space-y-4 lg:col-span-4">
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              {selectedNode ? `Inspector: ${selectedNode.label}` : "Campaign Rules"}
            </h3>
          </div>

          <div className="space-y-3 text-xs">
            <div>
              <label className="mb-1 block font-medium">Match Mode</label>
              <select
                value={matchMode}
                onChange={(e) => setMatchMode(e.target.value as MatchMode)}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="EXACT">Exact Whole-Word Match</option>
                <option value="CONTAINS">Contains Substring</option>
                <option value="ANY">Any Comment</option>
              </select>
            </div>

            {matchMode !== "ANY" && (
              <div>
                <label className="mb-1 block font-medium">
                  Keywords (comma-separated, case-insensitive)
                </label>
                <input
                  value={keywordsText}
                  onChange={(e) => setKeywordsText(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
            )}

            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={caseSensitive}
                onChange={(e) => setCaseSensitive(e.target.checked)}
              />
              <span>Case-sensitive matching</span>
            </label>

            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={publicReplyEnabled}
                onChange={(e) => setPublicReplyEnabled(e.target.checked)}
              />
              <span>Send public comment reply</span>
            </label>

            {publicReplyEnabled && (
              <div>
                <label className="mb-1 block font-medium">Public Comment Reply</label>
                <input
                  value={publicReplyText}
                  onChange={(e) => setPublicReplyText(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
            )}

            <div>
              <label className="mb-1 block font-medium">
                Private Reply DM Text ({"{username}"}, {"{link}"})
              </label>
              <textarea
                rows={3}
                value={dmMessage}
                onChange={(e) => {
                  setDmMessage(e.target.value);
                  if (
                    selectedNode &&
                    (selectedNode.nodeType === "MESSAGE" ||
                      selectedNode.nodeType === "BUTTONS" ||
                      selectedNode.nodeType === "LINK_DELIVERY")
                  ) {
                    updateSelectedConfig({ text: e.target.value });
                  }
                }}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-800"
              />
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div className="col-span-2">
                <label className="mb-1 block font-medium">Tracked Link / PDF URL</label>
                <input
                  value={trackedUrl}
                  onChange={(e) => setTrackedUrl(e.target.value)}
                  placeholder="https://..."
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="mb-1 block font-medium">Type</label>
                <select
                  value={trackedLinkType}
                  onChange={(e) => setTrackedLinkType(e.target.value as any)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 dark:border-slate-700 dark:bg-slate-800"
                >
                  <option value="WEBSITE">Website</option>
                  <option value="PDF">PDF</option>
                  <option value="CALENDAR">Calendar</option>
                  <option value="CHECKOUT">Checkout</option>
                </select>
              </div>
            </div>

            {selectedNode?.nodeType === "DELAY" && (
              <div>
                <label className="mb-1 block font-medium">Delay (seconds)</label>
                <input
                  type="number"
                  min={5}
                  max={43200}
                  value={selectedNode.config.delaySeconds ?? 60}
                  onChange={(e) =>
                    updateSelectedConfig({ delaySeconds: Number(e.target.value) })
                  }
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
            )}

            <div className="rounded-lg border border-slate-200 p-2.5 dark:border-slate-800">
              <label className="flex items-center justify-between gap-2">
                <span>Follow Verification Gate</span>
                <input
                  type="checkbox"
                  disabled={selectedAccount && !selectedAccount.followVerificationSupported}
                  checked={followVerificationEnabled}
                  onChange={(e) => setFollowVerificationEnabled(e.target.checked)}
                />
              </label>
              {selectedAccount && !selectedAccount.followVerificationSupported && (
                <p className="mt-1 text-[11px] text-amber-500">
                  Auto-disabled for @{selectedAccount.username} because Meta did not grant follow-check eligibility.
                </p>
              )}
            </div>
          </div>

          {/* Instagram DM Preview */}
          <div className="rounded-xl border border-slate-200 bg-slate-100 p-3 dark:border-slate-800 dark:bg-slate-950">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Instagram DM Preview
              </span>
              <Badge variant="neutral">7-day Private Reply</Badge>
            </div>
            <div className="rounded-2xl bg-indigo-600 px-3 py-2 text-xs text-white">
              {dmMessage
                .replace(/\{username\}/gi, "maya")
                .replace(/\{link\}/gi, trackedUrl || "https://crsie.app/r/demo")}
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}
