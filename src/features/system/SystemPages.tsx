import { useEffect, useState } from "react";
import { api, supabase } from "../../lib/supabase";
import { Badge, Card, EmptyState } from "../../design-system/components";

interface Health {
  config: { supabase: boolean; tokenEncryptionKey: boolean; adminAllowlist: boolean; tiktok: boolean };
  context: string;
}

const ROWS: Array<{ key: keyof Health["config"]; label: string; hint: string }> = [
  { key: "supabase", label: "Supabase (server)", hint: "SUPABASE_URL și SUPABASE_SERVICE_ROLE_KEY" },
  { key: "tokenEncryptionKey", label: "Criptarea tokenurilor", hint: "TOKEN_ENC_KEY (32 bytes, base64)" },
  { key: "adminAllowlist", label: "Lista de administratori", hint: "ADMIN_EMAILS" },
  { key: "tiktok", label: "TikTok Login Kit", hint: "TIKTOK_CLIENT_KEY, TIKTOK_CLIENT_SECRET, TIKTOK_REDIRECT_URI" },
];

export function IntegrationsPage() {
  const [health, setHealth] = useState<Health | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<Health>("health").then(setHealth, (e: Error) => setError(e.message));
  }, []);

  return (
    <>
      <header className="page-head">
        <div>
          <h1>API Integrations</h1>
          <p className="muted">Ce este configurat pe server. Valorile secrete nu sunt afișate niciodată.</p>
        </div>
        {health && <Badge tone="info">Mediu: {health.context}</Badge>}
      </header>
      <Card title="Server">
        {error ? (
          <p className="form-error">{error}</p>
        ) : !health ? (
          <p className="muted">Se verifică…</p>
        ) : (
          <ul className="list">
            {ROWS.map((r) => (
              <li key={r.key} className="list-row">
                <div className="grow">
                  <strong>{r.label}</strong>
                  <div className="muted small">{r.hint}</div>
                </div>
                <Badge tone={health.config[r.key] ? "success" : "warning"}>{health.config[r.key] ? "Configurat" : "Lipsește"}</Badge>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card title="Aprobări TikTok">
        <ul className="list">
          <li className="list-row"><div className="grow"><strong>Login Kit + scope-uri profil/statistici/video</strong><div className="muted small">Necesar pentru conturi reale (în afara Sandbox).</div></div><Badge>Se verifică în TikTok for Developers</Badge></li>
          <li className="list-row"><div className="grow"><strong>Content Posting API + audit</strong><div className="muted small">Etapa 4. Fără audit, postările rămân private.</div></div><Badge>Etapa 4</Badge></li>
          <li className="list-row"><div className="grow"><strong>TikTok API for Business</strong><div className="muted small">Etapa 6, pentru campanii.</div></div><Badge>Etapa 6</Badge></li>
        </ul>
      </Card>
    </>
  );
}

interface Log {
  id: number;
  action: string;
  target: string | null;
  created_at: string;
  account_id: string | null;
}

export function LogsPage() {
  const [logs, setLogs] = useState<Log[] | null>(null);
  useEffect(() => {
    if (!supabase) return;
    supabase
      .from("activity_logs")
      .select("id, action, target, created_at, account_id")
      .order("created_at", { ascending: false })
      .limit(100)
      .then(({ data }) => setLogs((data ?? []) as Log[]));
  }, []);
  return (
    <>
      <header className="page-head">
        <div>
          <h1>Activity Logs</h1>
          <p className="muted">Ultimele 100 de operațiuni înregistrate de server.</p>
        </div>
      </header>
      <Card>
        {logs === null ? (
          <p className="muted">Se încarcă…</p>
        ) : logs.length === 0 ? (
          <EmptyState title="Nicio activitate încă" />
        ) : (
          <table className="table">
            <thead><tr><th>Data</th><th>Acțiune</th><th>Țintă</th></tr></thead>
            <tbody>
              {logs.map((l) => (
                <tr key={l.id}><td className="muted">{new Date(l.created_at).toLocaleString("ro-RO")}</td><td>{l.action}</td><td className="muted">{l.target ?? (l.account_id ? "cont TikTok" : "—")}</td></tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </>
  );
}
