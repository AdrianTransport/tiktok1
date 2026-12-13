import { Navigate, Route, Routes } from "react-router-dom";
import { useAuth } from "../auth/AuthProvider";
import { LoginPage } from "../auth/LoginPage";
import { MfaPage } from "../auth/MfaPage";
import { AuthShell } from "../auth/AuthShell";
import { Layout } from "./Layout";
import { NAV } from "./nav";
import { OverviewPage } from "../features/overview/OverviewPage";
import { PhasePage } from "../features/phase/PhasePage";
import { AccountsPage } from "../features/accounts/AccountsPage";
import { ProjectsPage } from "../features/projects/ProjectsPage";
import { IntegrationsPage, LogsPage } from "../features/system/SystemPages";
import { ProjectsProvider } from "../lib/projects";
import type { ReactElement } from "react";

const PAGES: Record<string, ReactElement> = {
  "/accounts": <AccountsPage />,
  "/projects": <ProjectsPage />,
  "/integrations": <IntegrationsPage />,
  "/logs": <LogsPage />,
};

export function App() {
  const { stage } = useAuth();

  switch (stage) {
    case "unconfigured":
      return (
        <AuthShell title="Configurare necesară" subtitle="Această versiune nu are conexiunea Supabase setată.">
          <p className="muted small">
            Adaugă <code>VITE_SUPABASE_URL</code> și <code>VITE_SUPABASE_ANON_KEY</code> în variabilele de mediu Netlify și refă deploy-ul. Pagina veche rămâne disponibilă la <a href="/legacy/">/legacy/</a>.
          </p>
        </AuthShell>
      );
    case "loading":
      return <div className="auth" aria-busy="true" />;
    case "signed_out":
      return <LoginPage />;
    case "mfa_enroll":
      return <MfaPage mode="enroll" />;
    case "mfa_verify":
      return <MfaPage mode="verify" />;
    case "ready":
      return (
        <ProjectsProvider>
          <Routes>
            <Route element={<Layout />}>
              <Route index element={<OverviewPage />} />
              {NAV.filter((n) => n.path !== "/").map((n) => (
                <Route key={n.path} path={n.path.slice(1)} element={PAGES[n.path] ?? <PhasePage item={n} />} />
              ))}
              <Route path="*" element={<Navigate to="/" replace />} />
            </Route>
          </Routes>
        </ProjectsProvider>
      );
  }
}
