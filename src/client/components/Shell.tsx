import React, { useState } from "react";
import {
  Activity,
  AlertOctagon,
  BarChart3,
  Bot,
  Film,
  GitBranch,
  Info,
  Instagram,
  LayoutDashboard,
  Link2,
  LogOut,
  Menu,
  MessageSquare,
  Moon,
  Settings,
  ShieldCheck,
  Sparkles,
  Sun,
  Users,
  Wand2,
  X,
} from "lucide-react";
import { BRAND } from "../../shared/brand";
import { BrandFooter, BrandLogo } from "./Brand";
import { useRouter } from "../lib/router";
import { useTheme } from "../lib/theme";

export interface AuthSessionState {
  user: { id: string; email: string; name: string | null; isSuperAdmin: boolean };
  workspaces: Array<{ workspaceId: string; name: string; slug: string; role: string }>;
  activeWorkspaceId: string;
}

const NAV_GROUPS = [
  {
    label: "Workspace",
    items: [
      { path: "/dashboard", label: "Overview", icon: LayoutDashboard },
      { path: "/accounts", label: "Instagram Accounts", icon: Instagram },
      { path: "/automations", label: "Automations", icon: Bot },
      { path: "/builder", label: "Campaign Builder", icon: GitBranch },
      { path: "/posts", label: "Posts & Reels", icon: Film },
    ],
  },
  {
    label: "Engagement",
    items: [
      { path: "/inbox", label: "Inbox", icon: MessageSquare },
      { path: "/contacts", label: "Contacts", icon: Users },
      { path: "/templates", label: "Message Templates", icon: Sparkles },
      { path: "/links", label: "Link Tracking", icon: Link2 },
    ],
  },
  {
    label: "Operations",
    items: [
      { path: "/analytics", label: "Analytics", icon: BarChart3 },
      { path: "/logs", label: "Activity Logs", icon: Activity },
      { path: "/failed", label: "Failed Messages", icon: AlertOctagon },
      { path: "/settings", label: "Settings", icon: Settings },
      { path: "/admin", label: "Admin Panel", icon: ShieldCheck },
      { path: "/setup", label: "Setup Wizard", icon: Wand2 },
      { path: "/about", label: "About", icon: Info },
    ],
  },
];

export function AppShell({
  session,
  onSwitchWorkspace,
  onLogout,
  children,
}: {
  session: AuthSessionState;
  onSwitchWorkspace: (id: string) => void;
  onLogout: () => void;
  children: React.ReactNode;
}) {
  const { path, navigate } = useRouter();
  const { theme, toggleTheme } = useTheme();
  const [mobileOpen, setMobileOpen] = useState(false);

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between">
      <div>
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-4 dark:border-slate-800">
          <button
            onClick={() => navigate("/dashboard")}
            className="cursor-pointer text-left"
          >
            <BrandLogo size="md" />
            <p className="mt-1 pl-11 text-[10px] font-medium text-slate-500 dark:text-slate-400">
              Powered by {BRAND.developerBrand}
            </p>
          </button>
          <button
            onClick={() => setMobileOpen(false)}
            className="rounded-lg p-1 text-slate-500 lg:hidden"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {session.workspaces.length > 0 && (
          <div className="border-b border-slate-200 px-4 py-3 dark:border-slate-800">
            <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Workspace
            </label>
            <select
              value={session.activeWorkspaceId}
              onChange={(e) => onSwitchWorkspace(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              {session.workspaces.map((ws) => (
                <option key={ws.workspaceId} value={ws.workspaceId}>
                  {ws.name} ({ws.role})
                </option>
              ))}
            </select>
          </div>
        )}

        <nav className="space-y-5 px-3 py-4">
          {NAV_GROUPS.map((group) => (
            <div key={group.label}>
              <p className="mb-1.5 px-2.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                {group.label}
              </p>
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active =
                    path === item.path ||
                    (item.path === "/builder" && path.startsWith("/builder/"));
                  return (
                    <button
                      key={item.path}
                      onClick={() => {
                        navigate(item.path);
                        setMobileOpen(false);
                      }}
                      className={`flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs font-medium transition ${
                        active
                          ? "bg-indigo-50 text-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-300"
                          : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800/70"
                      }`}
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>
      </div>

      <div className="border-t border-slate-200 p-3 dark:border-slate-800">
        <div className="mb-2 flex items-center justify-between px-2">
          <div className="min-w-0">
            <p className="truncate text-xs font-semibold text-slate-800 dark:text-slate-200">
              {session.user.name || session.user.email}
            </p>
            <p className="truncate text-[11px] text-slate-500">
              {session.user.email}
            </p>
          </div>
          <button
            onClick={toggleTheme}
            title="Toggle light/dark mode"
            className="cursor-pointer rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
          >
            {theme === "dark" ? (
              <Sun className="h-4 w-4" />
            ) : (
              <Moon className="h-4 w-4" />
            )}
          </button>
        </div>
        <button
          onClick={onLogout}
          className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-slate-600 hover:bg-rose-50 hover:text-rose-700 dark:text-slate-300 dark:hover:bg-rose-950/40 dark:hover:text-rose-300"
        >
          <LogOut className="h-4 w-4" />
          <span>Sign Out</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="hidden w-64 shrink-0 border-r border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 lg:block">
        <div className="sticky top-0 h-screen overflow-y-auto">{sidebarContent}</div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-950/60"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-10 h-full w-64 overflow-y-auto bg-white dark:bg-slate-900">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex items-center justify-between border-b border-slate-200 bg-white/90 px-4 py-3 backdrop-blur-sm dark:border-slate-800 dark:bg-slate-900/90 lg:hidden">
          <button
            onClick={() => setMobileOpen(true)}
            className="rounded-lg p-1.5 text-slate-600 dark:text-slate-300"
          >
            <Menu className="h-5 w-5" />
          </button>
          <span className="text-sm font-bold">{BRAND.appName}</span>
          <button
            onClick={toggleTheme}
            className="rounded-lg p-1.5 text-slate-600 dark:text-slate-300"
          >
            {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </header>

        <main className="mx-auto flex w-full max-w-7xl flex-1 flex-col justify-between px-4 py-6 sm:px-6 lg:px-8">
          <div className="flex-1">{children}</div>
          <BrandFooter />
        </main>
      </div>
    </div>
  );
}
