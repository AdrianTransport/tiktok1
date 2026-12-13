import { useEffect, useState, type FormEvent } from "react";
import { supabase } from "../lib/supabase";
import { Button } from "../design-system/components";
import { AuthShell } from "./AuthShell";
import { useAuth } from "./AuthProvider";

interface Enrollment {
  factorId: string;
  qr: string;
  secret: string;
}

/** Enrolls a TOTP factor (first login) or verifies an existing one (every login). */
export function MfaPage({ mode }: { mode: "enroll" | "verify" }) {
  const { refresh, signOut } = useAuth();
  const [enrollment, setEnrollment] = useState<Enrollment | null>(null);
  const [factorId, setFactorId] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!supabase) return;
    let cancelled = false;
    (async () => {
      const { data: factors } = await supabase.auth.mfa.listFactors();
      // Drop half-finished enrollments so a fresh QR code can be issued.
      for (const f of factors?.all ?? []) {
        if (f.factor_type === "totp" && f.status === "unverified") await supabase.auth.mfa.unenroll({ factorId: f.id });
      }
      if (mode === "verify") {
        const verified = factors?.totp?.[0];
        if (!cancelled && verified) setFactorId(verified.id);
        return;
      }
      const { data, error } = await supabase.auth.mfa.enroll({ factorType: "totp", friendlyName: "VYRALIO" });
      if (cancelled) return;
      if (error || !data) {
        setError("Nu am putut porni configurarea MFA. Reîncarcă pagina.");
        return;
      }
      setEnrollment({ factorId: data.id, qr: data.totp.qr_code, secret: data.totp.secret });
      setFactorId(data.id);
    })();
    return () => {
      cancelled = true;
    };
  }, [mode]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!supabase || !factorId) return;
    setBusy(true);
    setError(null);
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code: code.trim() });
    setBusy(false);
    if (error) {
      setError("Cod invalid sau expirat. Încearcă din nou.");
      return;
    }
    await refresh();
  }

  return (
    <AuthShell
      title={mode === "enroll" ? "Activează autentificarea în doi pași" : "Cod de verificare"}
      subtitle={
        mode === "enroll"
          ? "Scanează codul QR cu Google Authenticator, Microsoft Authenticator sau 1Password, apoi introdu codul de 6 cifre."
          : "Introdu codul de 6 cifre din aplicația de autentificare."
      }
    >
      {enrollment && (
        <div className="qr-box">
          <img src={enrollment.qr} alt="Cod QR pentru aplicația de autentificare" width={180} height={180} />
          <code className="secret">{enrollment.secret}</code>
        </div>
      )}
      <form className="stack" onSubmit={onSubmit}>
        <label className="field">
          <span>Cod</span>
          <input
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9]{6}"
            maxLength={6}
            required
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
          />
        </label>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <Button type="submit" disabled={busy || !factorId}>
          {busy ? "Se verifică…" : "Confirmă"}
        </Button>
        <Button type="button" variant="ghost" onClick={() => void signOut()}>
          Ieși din cont
        </Button>
      </form>
    </AuthShell>
  );
}
