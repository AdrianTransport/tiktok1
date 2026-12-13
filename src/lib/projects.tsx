import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { supabase } from "./supabase";

export interface Project {
  id: string;
  name: string;
  slug: string;
  color_primary: string | null;
  color_accent: string | null;
  monthly_budget_cents: number;
  created_at: string;
}

interface ProjectsState {
  projects: Project[];
  loading: boolean;
  error: string | null;
  selectedId: string | null;
  select: (id: string) => void;
  reload: () => Promise<void>;
}

const Ctx = createContext<ProjectsState | null>(null);
const KEY = "vyralio:selected-project";

function readSelected(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export function ProjectsProvider({ children }: { children: ReactNode }) {
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(readSelected);

  const reload = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    const { data, error } = await supabase
      .from("projects")
      .select("id, name, slug, color_primary, color_accent, monthly_budget_cents, created_at")
      .order("created_at");
    setLoading(false);
    if (error) {
      setError("Nu am putut încărca proiectele.");
      return;
    }
    setError(null);
    const list = (data ?? []) as Project[];
    setProjects(list);
    setSelectedId((cur) => (cur && list.some((p) => p.id === cur) ? cur : (list[0]?.id ?? null)));
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const select = useCallback((id: string) => {
    setSelectedId(id);
    try {
      localStorage.setItem(KEY, id);
    } catch {
      /* storage unavailable: selection lasts for this visit */
    }
  }, []);

  return <Ctx.Provider value={{ projects, loading, error, selectedId, select, reload }}>{children}</Ctx.Provider>;
}

export function useProjects(): ProjectsState {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useProjects must be used inside ProjectsProvider");
  return ctx;
}

export function ProjectPicker() {
  const { projects, selectedId, select } = useProjects();
  if (projects.length === 0) return null;
  return (
    <label className="field inline">
      <span>Proiect</span>
      <select value={selectedId ?? ""} onChange={(e) => select(e.target.value)}>
        {projects.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>
    </label>
  );
}
