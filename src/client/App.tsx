import React, { useCallback, useEffect, useState } from "react";
import { BRAND } from "../shared/brand";
import { BrandFooter, BrandLogo } from "./components/Brand";
import { AppShell, type AuthSessionState } from "./components/Shell";
import { Spinner } from "./components/Ui";
import { apiFetch, setActiveWorkspaceId } from "./lib/api";
import { RouterProvider, useRouter } from "./lib/router";
import { ThemeProvider } from "./lib/theme";
import { AboutPage } from "./pages/AboutPage";
import { AccountsPage } from "./pages/AccountsPage";
import { AdminPanelPage } from "./pages/AdminPanelPage";
import { AnalyticsPage } from "./pages/AnalyticsPage";
import { AuthPage } from "./pages/AuthPage";
import { AutomationsPage } from "./pages/AutomationsPage";
import { CampaignBuilderPage } from "./pages/CampaignBuilderPage";
import { ContactsPage } from "./pages/ContactsPage";
import { FailedMessagesPage } from "./pages/FailedMessagesPage";
import { InboxPage } from "./pages/InboxPage";
import { LinksPage } from "./pages/LinksPage";
import { LogsPage } from "./pages/LogsPage";
import { OverviewPage } from "./pages/OverviewPage";
import { PostsPage } from "./pages/PostsPage";
import { LegalPage, PublicReportPage } from "./pages/PublicPages";
import { SettingsPage } from "./pages/SettingsPage";
import { SetupWizardPage } from "./pages/SetupWizardPage";
import { TemplatesPage } from "./pages/TemplatesPage";

interface AuthStatusResponse {
  needsBootstrap: boolean;
  authenticated: boolean;
  user: AuthSessionState["user"] | null;
  workspaces: AuthSessionState["workspaces"];
}

function AppContent() {
  const { path, navigate } = useRouter();
  const [status, setStatus] = useState<AuthStatusResponse | null>(null);
  const [activeWsId, setActiveWsId] = useState<string>("");
  const [loading, setLoading] = useState(true);

  const loadAuth = useCallback(() => {
    setLoading(true);
    apiFetch<AuthStatusResponse>("/api/auth/status")
      .then((res) => {
        setStatus(res);
        if (res.workspaces?.[0]) {
          const saved = localStorage.getItem("crsie-ws");
          const match = res.workspaces.find((w) => w.workspaceId === saved);
          const id = match ? match.workspaceId : res.workspaces[0].workspaceId;
          setActiveWsId(id);
          setActiveWorkspaceId(id);
        }
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    loadAuth();
  }, [loadAuth]);

  // Public unauthenticated routes
  if (path.startsWith("/reports/")) {
    const slug = path.replace("/reports/", "").split("/")[0];
    return <PublicReportPage shareSlug={slug} />;
  }
  if (path === "/privacy") return <LegalPage kind="privacy" />;
  if (path === "/terms") return <LegalPage kind="terms" />;
  if (path === "/data-deletion") return <LegalPage kind="data-deletion" />;

  if (loading || !status) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-slate-50 px-4 dark:bg-slate-950">
        <BrandLogo size="lg" showTagline />
        <Spinner label={`Starting ${BRAND.appName}...`} />
        <p className="text-[11px] text-slate-400">
          Developed by {BRAND.developerName} • Powered by {BRAND.developerBrand}
        </p>
      </div>
    );
  }

  if (status.needsBootstrap || !status.authenticated || !status.user) {
    if (path === "/about") {
      return (
        <div className="mx-auto max-w-4xl px-4 py-10">
          <div className="mb-4">
            <button
              onClick={() => navigate("/")}
              className="cursor-pointer text-xs font-medium text-indigo-600 hover:underline dark:text-indigo-400"
            >
              ← Back to Sign In
            </button>
          </div>
          <AboutPage />
          <BrandFooter compact />
        </div>
      );
    }
    return (
      <AuthPage
        needsBootstrap={status.needsBootstrap}
        onAuthenticated={() => {
          loadAuth();
          navigate(status.needsBootstrap ? "/setup" : "/dashboard");
        }}
      />
    );
  }

  const session: AuthSessionState = {
    user: status.user,
    workspaces: status.workspaces,
    activeWorkspaceId: activeWsId,
  };

  function handleSwitchWorkspace(id: string) {
    setActiveWsId(id);
    setActiveWorkspaceId(id);
    localStorage.setItem("crsie-ws", id);
    window.location.reload();
  }

  async function handleLogout() {
    await apiFetch("/api/auth/logout", { method: "POST" });
    setActiveWorkspaceId(null);
    loadAuth();
  }

  const renderPage = () => {
    if (path === "/" || path === "/dashboard") return <OverviewPage />;
    if (path === "/accounts") return <AccountsPage />;
    if (path === "/automations") return <AutomationsPage />;
    if (path === "/builder") return <CampaignBuilderPage />;
    if (path.startsWith("/builder/")) {
      const id = path.replace("/builder/", "").split("/")[0];
      return <CampaignBuilderPage campaignId={id} />;
    }
    if (path === "/posts") return <PostsPage />;
    if (path === "/inbox") return <InboxPage />;
    if (path === "/contacts") return <ContactsPage />;
    if (path === "/templates") return <TemplatesPage />;
    if (path === "/links") return <LinksPage />;
    if (path === "/analytics") return <AnalyticsPage />;
    if (path === "/logs") return <LogsPage />;
    if (path === "/failed") return <FailedMessagesPage />;
    if (path === "/settings") return <SettingsPage />;
    if (path === "/admin") return <AdminPanelPage />;
    if (path === "/setup") return <SetupWizardPage />;
    if (path === "/about") return <AboutPage />;
    return <OverviewPage />;
  };

  return (
    <AppShell
      session={session}
      onSwitchWorkspace={handleSwitchWorkspace}
      onLogout={handleLogout}
    >
      {renderPage()}
    </AppShell>
  );
}

export function App() {
  return (
    <ThemeProvider>
      <RouterProvider>
        <AppContent />
      </RouterProvider>
    </ThemeProvider>
  );
}
