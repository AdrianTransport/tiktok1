import { useState, type FormEvent } from "react";
import { supabase } from "../lib/supabase";
import { Button } from "../design-system/components";
import { AuthShell } from "./AuthShell";

export function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!supabase) return;
    setBusy(true);
    setError(null);
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    setBusy(false);
    if (error) setError("Email sau parolă greșită.");
  }

  return (
    <AuthShell title="Autentificare" subtitle="Intră în centrul de comandă VYRALIO.">
      <form className="stack" onSubmit={onSubmit}>
        <label className="field">
          <span>Email</span>
          <input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label className="field">
          <span>Parolă</span>
          <input
            type="password"
            autoComplete="current-password"
            required
            minLength={12}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <Button type="submit" disabled={busy}>
          {busy ? "Se verifică…" : "Intră"}
        </Button>
      </form>
      <p className="muted small">Accesul este doar pe invitație. Conturile se creează din Supabase de către administrator.</p>
    </AuthShell>
  );
}
