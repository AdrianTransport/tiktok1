import { Navigate, Route, Routes } from "react-router-dom";
import { useAuth } from "../auth/AuthProvider";
import { LoginPage } from "../auth/LoginPage";
import { MfaPage } from "../auth/MfaPage";
import { AuthShell } from "../auth/AuthShell";
import { Layout } from "./Layout";
import { NAV } from "./nav";
import { OverviewPage } from "../features/overview/OverviewPage";
import { PhasePage } from "../features/phase/PhasePage";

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
        <Routes>
          <Route element={<Layout />}>
            <Route index element={<OverviewPage />} />
            {NAV.filter((n) => n.path !== "/").map((n) => (
              <Route key={n.path} path={n.path.slice(1)} element={<PhasePage item={n} />} />
            ))}
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      );
  }
}
