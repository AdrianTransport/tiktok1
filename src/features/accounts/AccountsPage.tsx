import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api, supabase } from "../../lib/supabase";
import { ProjectPicker, useProjects } from "../../lib/projects";
import { Badge, Button, Card, EmptyState } from "../../design-system/components";

export interface Account {
  id: string;
  project_id: string;
  open_id: string;
  username: string | null;
  display_name: string | null;
  avatar_url: string | null;
  profile_deep_link: string | null;
  is_verified: boolean | null;
  granted_scopes: string[];
  status: "active" | "needs_reauth" | "revoked";
  status_reason: string | null;
  follower_count: number | null;
  likes_count: number | null;
  video_count: number | null;
  stats_synced_at: string | null;
  created_at: string;
}
interface Group {
  id: string;
  name: string;
}
interface LogRow {
  id: number;
  action: string;
  created_at: string;
}

const ERRORS: Record<string, string> = {
  denied: "Autorizarea a fost refuzată în TikTok.",
  state_invalid: "Cererea de conectare nu mai este validă. Pornește conectarea din nou.",
  state_expired: "Cererea de conectare a expirat (10 minute). Pornește din nou.",
  wrong_account: "Te-ai autentificat în TikTok cu alt cont decât cel pe care voiai să-l reconectezi.",
  tiktok: "TikTok nu a acceptat autorizarea. Verifică Redirect URI și statusul aplicației în TikTok for Developers.",
  server: "Eroare pe server la conectare. Încearcă din nou.",
  not_found: "Contul de reconectat nu mai există.",
};

const STATUS: Record<Account["status"], { label: string; tone: "success" | "warning" | "danger" }> = {
  active: { label: "Activ", tone: "success" },
  needs_reauth: { label: "Necesită reconectare", tone: "warning" },
  revoked: { label: "Deconectat", tone: "danger" },
};

const nf = new Intl.NumberFormat("ro-RO");
const fmt = (n: number | null) => (n === null ? "—" : nf.format(n));

export function AccountsPage() {
  const { selectedId, projects, loading: projectsLoading } = useProjects();
  const [params, setParams] = useSearchParams();
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [groups, setGroups] = useState<Group[]>([]);
  const [memberships, setMemberships] = useState<Array<{ group_id: string; account_id: string }>>([]);
  const [groupFilter, setGroupFilter] = useState<string>("all");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: "success" | "danger"; text: string } | null>(null);
  const [newGroup, setNewGroup] = useState("");
  const [confirm, setConfirm] = useState<{ id: string; action: "disconnect" | "remove" } | null>(null);
  const [historyFor, setHistoryFor] = useState<string | null>(null);
  const [history, setHistory] = useState<LogRow[]>([]);

  const load = useCallback(async () => {
    if (!supabase || !selectedId) return;
    const [a, g] = await Promise.all([
      supabase.from("tiktok_accounts").select("*").eq("project_id", selectedId).order("created_at"),
      supabase.from("account_groups").select("id, name").eq("project_id", selectedId).order("name"),
    ]);
    const accs = (a.data ?? []) as Account[];
    setAccounts(accs);
    setGroups((g.data ?? []) as Group[]);
    if (accs.length) {
      const m = await supabase.from("account_group_members").select("group_id, account_id").in("account_id", accs.map((x) => x.id));
      setMemberships(m.data ?? []);
    } else setMemberships([]);
  }, [selectedId]);

  useEffect(() => {
    setSelected(new Set());
    setGroupFilter("all");
    void load();
  }, [load]);

  // Result of the OAuth round-trip.
  useEffect(() => {
    const err = params.get("error");
    const ok = params.get("connected");
    if (err) setNotice({ tone: "danger", text: ERRORS[err] ?? "Conectarea a eșuat." });
    else if (ok) setNotice({ tone: "success", text: "Contul TikTok a fost conectat." });
    if (err || ok) setParams({}, { replace: true });
  }, [params, setParams]);

  const visible = useMemo(() => {
    if (groupFilter === "all") return accounts;
    const ids = new Set(memberships.filter((m) => m.group_id === groupFilter).map((m) => m.account_id));
    return accounts.filter((a) => ids.has(a.id));
  }, [accounts, memberships, groupFilter]);

  const totals = useMemo(
    () => ({
      active: accounts.filter((a) => a.status === "active").length,
      followers: accounts.reduce((s, a) => s + (a.follower_count ?? 0), 0),
      attention: accounts.filter((a) => a.status !== "active").length,
    }),
    [accounts],
  );

  async function connect(reconnectAccountId?: string) {
    if (!selectedId) return;
    setBusy(reconnectAccountId ?? "connect");
    try {
      const { url } = await api<{ url: string }>("tiktok/connect", {
        method: "POST",
        body: JSON.stringify({ projectId: selectedId, ...(reconnectAccountId ? { reconnectAccountId } : {}) }),
      });
      window.location.assign(url);
    } catch (e) {
      setNotice({ tone: "danger", text: (e as Error).message });
      setBusy(null);
    }
  }

  async function act(accountId: string, action: "sync" | "disconnect" | "remove") {
    setBusy(accountId);
    setConfirm(null);
    try {
      await api("tiktok/account", { method: "POST", body: JSON.stringify({ accountId, action }) });
      setNotice({ tone: "success", text: action === "sync" ? "Statisticile au fost actualizate." : action === "disconnect" ? "Contul a fost deconectat și tokenurile șterse." : "Contul a fost eliminat." });
      await load();
    } catch (e) {
      setNotice({ tone: "danger", text: (e as Error).message });
    } finally {
      setBusy(null);
    }
  }

  async function syncSelected() {
    for (const id of selected) await act(id, "sync");
  }

  async function createGroup() {
    if (!supabase || !selectedId || !newGroup.trim()) return;
    const { error } = await supabase.from("account_groups").insert({ project_id: selectedId, name: newGroup.trim() });
    if (error) setNotice({ tone: "danger", text: error.code === "23505" ? "Grupul există deja." : "Grupul nu a putut fi creat." });
    setNewGroup("");
    await load();
  }

  async function addSelectedTo(groupId: string) {
    if (!supabase || !groupId) return;
    const rows = [...selected]
      .filter((id) => !memberships.some((m) => m.group_id === groupId && m.account_id === id))
      .map((account_id) => ({ group_id: groupId, account_id }));
    if (rows.length) {
      const { error } = await supabase.from("account_group_members").insert(rows);
      if (error) setNotice({ tone: "danger", text: "Conturile nu au putut fi adăugate în grup." });
    }
    await load();
  }

  async function removeFromGroup(groupId: string, accountId: string) {
    if (!supabase) return;
    await supabase.from("account_group_members").delete().eq("group_id", groupId).eq("account_id", accountId);
    await load();
  }

  async function toggleHistory(accountId: string) {
    if (historyFor === accountId) {
      setHistoryFor(null);
      return;
    }
    setHistoryFor(accountId);
    setHistory([]);
    if (!supabase) return;
    const { data } = await supabase.from("activity_logs").select("id, action, created_at").eq("account_id", accountId).order("created_at", { ascending: false }).limit(20);
    setHistory((data ?? []) as LogRow[]);
  }

  function toggle(id: string) {
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }

  if (!projectsLoading && projects.length === 0) {
    return (
      <>
        <header className="page-head">
          <h1>TikTok Accounts</h1>
        </header>
        <Card>
          <EmptyState title="Creează întâi un proiect" action={<Link to="/projects">Mergi la Projects</Link>}>
            Conturile TikTok se conectează într-un proiect (de exemplu ChristianBetreuung.at).
          </EmptyState>
        </Card>
      </>
    );
  }

  return (
    <>
      <header className="page-head">
        <div>
          <h1>TikTok Accounts</h1>
          <p className="muted">Fiecare cont se conectează separat, prin autorizarea oficială TikTok. VYRALIO nu cere niciodată parola contului.</p>
        </div>
        <div className="head-actions">
          <ProjectPicker />
          <Button onClick={() => void connect()} disabled={!selectedId || busy === "connect"}>
            {busy === "connect" ? "Se deschide TikTok…" : "+ Conectează cont"}
          </Button>
        </div>
      </header>

      {notice && (
        <div className={`notice notice-${notice.tone}`} role="status">
          {notice.text}
          <button className="notice-close" onClick={() => setNotice(null)} aria-label="Închide">
            ×
          </button>
        </div>
      )}

      <div className="grid-stats">
        <Card><div className="stat"><span className="stat-label">Conturi active</span><strong className="stat-value">{totals.active}</strong></div></Card>
        <Card><div className="stat"><span className="stat-label">Total urmăritori</span><strong className="stat-value">{nf.format(totals.followers)}</strong><span className="stat-hint">din conturile cu acces la statistici</span></div></Card>
        <Card><div className="stat"><span className="stat-label">Necesită atenție</span><strong className="stat-value">{totals.attention}</strong></div></Card>
      </div>

      <Card
        title={`Conturi (${visible.length})`}
        action={
          <div className="toolbar">
            <select aria-label="Filtru grup" value={groupFilter} onChange={(e) => setGroupFilter(e.target.value)}>
              <option value="all">Toate grupurile</option>
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
            {selected.size > 0 && (
              <>
                <select aria-label="Adaugă în grup" value="" onChange={(e) => void addSelectedTo(e.target.value)}>
                  <option value="">Adaugă {selected.size} în grup…</option>
                  {groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
                <Button variant="secondary" onClick={() => void syncSelected()} disabled={busy !== null}>
                  Sincronizează selectate
                </Button>
              </>
            )}
          </div>
        }
      >
        {visible.length === 0 ? (
          <EmptyState title={accounts.length ? "Niciun cont în acest grup" : "Niciun cont conectat"}>
            {accounts.length ? "Alege alt grup sau adaugă conturi în grup." : "Apasă „Conectează cont” și autorizează accesul din TikTok. Repetă pentru fiecare cont."}
          </EmptyState>
        ) : (
          <ul className="accounts">
            {visible.map((a) => {
              const st = STATUS[a.status];
              const accGroups = groups.filter((g) => memberships.some((m) => m.group_id === g.id && m.account_id === a.id));
              return (
                <li key={a.id} className="account">
                  <input type="checkbox" aria-label={`Selectează ${a.display_name ?? a.username ?? "cont"}`} checked={selected.has(a.id)} onChange={() => toggle(a.id)} />
                  {a.avatar_url ? <img className="avatar" src={a.avatar_url} alt="" referrerPolicy="no-referrer" /> : <span className="avatar avatar-empty" />}
                  <div className="grow">
                    <div className="account-name">
                      <strong>{a.display_name ?? "Cont TikTok"}</strong>
                      {a.username && <span className="muted">@{a.username}</span>}
                      <Badge tone={st.tone}>{st.label}</Badge>
                    </div>
                    <div className="muted small">
                      {fmt(a.follower_count)} urmăritori · {fmt(a.likes_count)} aprecieri · {fmt(a.video_count)} videoclipuri
                      {a.stats_synced_at ? ` · actualizat ${new Date(a.stats_synced_at).toLocaleString("ro-RO")}` : " · statistici indisponibile"}
                    </div>
                    <div className="chips">
                      {a.granted_scopes.map((s) => (
                        <span key={s} className="chip">{s}</span>
                      ))}
                      {accGroups.map((g) => (
                        <span key={g.id} className="chip chip-group">
                          {g.name}
                          <button aria-label={`Scoate din ${g.name}`} onClick={() => void removeFromGroup(g.id, a.id)}>×</button>
                        </span>
                      ))}
                    </div>
                    {historyFor === a.id && (
                      <ul className="history">
                        {history.length === 0 ? <li className="muted small">Nicio activitate înregistrată.</li> : history.map((h) => (
                          <li key={h.id} className="small"><span className="muted">{new Date(h.created_at).toLocaleString("ro-RO")}</span> {h.action}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                  <div className="account-actions">
                    {confirm?.id === a.id ? (
                      <>
                        <span className="small muted">{confirm.action === "remove" ? "Elimini contul și datele lui?" : "Deconectezi și ștergi tokenurile?"}</span>
                        <Button variant="danger" onClick={() => void act(a.id, confirm.action)}>Da</Button>
                        <Button variant="ghost" onClick={() => setConfirm(null)}>Nu</Button>
                      </>
                    ) : (
                      <>
                        {a.status === "active" ? (
                          <Button variant="secondary" onClick={() => void act(a.id, "sync")} disabled={busy === a.id}>{busy === a.id ? "…" : "Sincronizează"}</Button>
                        ) : (
                          <Button onClick={() => void connect(a.id)} disabled={busy === a.id}>Reconectează</Button>
                        )}
                        <Button variant="ghost" onClick={() => void toggleHistory(a.id)}>Istoric</Button>
                        {a.status !== "revoked" && <Button variant="ghost" onClick={() => setConfirm({ id: a.id, action: "disconnect" })}>Deconectează</Button>}
                        <Button variant="ghost" onClick={() => setConfirm({ id: a.id, action: "remove" })}>Elimină</Button>
                      </>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <Card title="Grupuri">
        <div className="toolbar">
          <input className="input" placeholder="Nume grup nou, ex. Betreuung DE" value={newGroup} maxLength={60} onChange={(e) => setNewGroup(e.target.value)} />
          <Button variant="secondary" onClick={() => void createGroup()} disabled={!newGroup.trim()}>Creează grup</Button>
        </div>
        <p className="muted small">Selectează conturi din listă, apoi alege „Adaugă în grup”.</p>
      </Card>
    </>
  );
}
