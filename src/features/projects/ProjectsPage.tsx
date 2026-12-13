import { useState, type FormEvent } from "react";
import { supabase } from "../../lib/supabase";
import { useProjects } from "../../lib/projects";
import { useAuth } from "../../auth/AuthProvider";
import { Badge, Button, Card, EmptyState } from "../../design-system/components";

function slugify(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

export function ProjectsPage() {
  const { projects, loading, error, reload, select, selectedId } = useProjects();
  const { session } = useAuth();
  const [name, setName] = useState("");
  const [primary, setPrimary] = useState("#8b5cf6");
  const [accent, setAccent] = useState("#22d3ee");
  const [budget, setBudget] = useState("0");
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function create(e: FormEvent) {
    e.preventDefault();
    if (!supabase || !session) return;
    const slug = slugify(name);
    if (slug.length < 2) {
      setFormError("Numele trebuie să aibă cel puțin 2 litere sau cifre.");
      return;
    }
    setBusy(true);
    setFormError(null);
    const { data, error } = await supabase
      .from("projects")
      .insert({
        owner_id: session.user.id,
        name: name.trim(),
        slug,
        color_primary: primary,
        color_accent: accent,
        monthly_budget_cents: Math.max(0, Math.round(Number(budget || 0) * 100)),
      })
      .select("id")
      .single();
    setBusy(false);
    if (error) {
      setFormError(error.code === "23505" ? "Există deja un proiect cu acest nume." : "Proiectul nu a putut fi creat.");
      return;
    }
    setName("");
    await reload();
    if (data) select(data.id as string);
  }

  return (
    <>
      <header className="page-head">
        <div>
          <h1>Projects</h1>
          <p className="muted">Fiecare proiect are conturile, bugetul și identitatea lui vizuală.</p>
        </div>
      </header>

      <div className="grid-2">
        <Card title="Proiectele tale">
          {loading ? (
            <p className="muted">Se încarcă…</p>
          ) : error ? (
            <p className="form-error">{error}</p>
          ) : projects.length === 0 ? (
            <EmptyState title="Niciun proiect încă">Creează primul proiect, de exemplu „ChristianBetreuung.at”.</EmptyState>
          ) : (
            <ul className="list">
              {projects.map((p) => (
                <li key={p.id} className="list-row">
                  <span className="swatch" style={{ background: `linear-gradient(135deg, ${p.color_primary ?? "#8b5cf6"}, ${p.color_accent ?? "#22d3ee"})` }} />
                  <div className="grow">
                    <strong>{p.name}</strong>
                    <div className="muted small">
                      /{p.slug} · buget lunar {(p.monthly_budget_cents / 100).toLocaleString("ro-RO", { style: "currency", currency: "EUR" })}
                    </div>
                  </div>
                  {p.id === selectedId ? (
                    <Badge tone="info">Activ</Badge>
                  ) : (
                    <Button variant="secondary" onClick={() => select(p.id)}>
                      Alege
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="Proiect nou">
          <form className="stack" onSubmit={create}>
            <label className="field">
              <span>Nume</span>
              <input required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} placeholder="ChristianBetreuung.at" />
            </label>
            <div className="row-2">
              <label className="field">
                <span>Culoare principală</span>
                <input type="color" value={primary} onChange={(e) => setPrimary(e.target.value)} />
              </label>
              <label className="field">
                <span>Culoare accent</span>
                <input type="color" value={accent} onChange={(e) => setAccent(e.target.value)} />
              </label>
            </div>
            <label className="field">
              <span>Buget lunar (EUR)</span>
              <input type="number" min={0} step={1} value={budget} onChange={(e) => setBudget(e.target.value)} />
            </label>
            {formError && <p className="form-error">{formError}</p>}
            <Button type="submit" disabled={busy}>
              {busy ? "Se creează…" : "Creează proiectul"}
            </Button>
          </form>
        </Card>
      </div>
    </>
  );
}
