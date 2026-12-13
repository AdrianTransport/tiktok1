import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "../../lib/supabase";
import { Badge, Card, EmptyState, Stat } from "../../design-system/components";

interface Counts {
  projects: number | null;
  logs: Array<{ id: number; action: string; created_at: string }>;
}

/** Every number here comes from the database; nothing is hard-coded. */
export function OverviewPage() {
  const [counts, setCounts] = useState<Counts>({ projects: null, logs: [] });
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!supabase) return;
    (async () => {
      const [projects, logs] = await Promise.all([
        supabase.from("projects").select("id", { count: "exact", head: true }),
        supabase.from("activity_logs").select("id, action, created_at").order("created_at", { ascending: false }).limit(8),
      ]);
      if (projects.error || logs.error) setError("Nu am putut citi datele. Verifică dacă migrațiile Supabase au rulat.");
      setCounts({ projects: projects.count ?? 0, logs: logs.data ?? [] });
    })();
  }, []);

  const dash = <span className="muted">—</span>;

  return (
    <>
      <header className="page-head">
        <div>
          <h1>Overview</h1>
          <p className="muted">Situația reală a platformei. Valorile apar pe măsură ce conectezi conturi și pornești module.</p>
        </div>
        <Badge tone="success">Etapa 1 · Fundație</Badge>
      </header>

      {error && (
        <Card>
          <p className="form-error">{error}</p>
        </Card>
      )}

      <div className="grid-stats">
        <Card><Stat label="Proiecte" value={counts.projects ?? dash} /></Card>
        <Card><Stat label="Conturi conectate" value={dash} hint="Etapa 2" /></Card>
        <Card><Stat label="Total urmăritori" value={dash} hint="Etapa 2" /></Card>
        <Card><Stat label="Postări programate" value={dash} hint="Etapa 4" /></Card>
        <Card><Stat label="Campanii active" value={dash} hint="Etapa 6" /></Card>
      </div>

      <div className="grid-2">
        <Card title="Următorii pași">
          <ul className="checklist">
            <li><Badge tone="success">✓</Badge> Autentificare cu email și cod în doi pași</li>
            <li><Badge tone="warning">!</Badge> Trimite aplicația TikTok la review (Login Kit + scope-uri statistici)</li>
            <li><Badge>2</Badge> <span>Conectează primul cont TikTok din <Link to="/accounts">TikTok Accounts</Link></span></li>
          </ul>
        </Card>
        <Card title="Activitate recentă">
          {counts.logs.length === 0 ? (
            <EmptyState title="Nicio activitate încă">Operațiunile apar aici după ce sunt înregistrate de server.</EmptyState>
          ) : (
            <ul className="checklist">
              {counts.logs.map((l) => (
                <li key={l.id}>
                  <span className="muted small">{new Date(l.created_at).toLocaleString("ro-RO")}</span> {l.action}
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}
