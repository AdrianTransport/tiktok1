import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "../lib/supabase";

export type AuthStage =
  | "unconfigured" // build has no Supabase env
  | "loading"
  | "signed_out"
  | "mfa_enroll" // signed in, no TOTP factor yet: owner must enroll
  | "mfa_verify" // signed in with password only (aal1), factor exists
  | "ready"; // aal2

interface AuthState {
  stage: AuthStage;
  session: Session | null;
  refresh: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [stage, setStage] = useState<AuthStage>(supabase ? "loading" : "unconfigured");
  const [session, setSession] = useState<Session | null>(null);

  const refresh = useCallback(async () => {
    if (!supabase) return;
    const { data } = await supabase.auth.getSession();
    setSession(data.session);
    if (!data.session) {
      setStage("signed_out");
      return;
    }
    const { data: aal, error } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (error || !aal) {
      setStage("signed_out");
      return;
    }
    if (aal.currentLevel === "aal2") setStage("ready");
    else if (aal.nextLevel === "aal2") setStage("mfa_verify");
    else setStage("mfa_enroll");
  }, []);

  useEffect(() => {
    if (!supabase) return;
    void refresh();
    const { data } = supabase.auth.onAuthStateChange(() => void refresh());
    return () => data.subscription.unsubscribe();
  }, [refresh]);

  const signOut = useCallback(async () => {
    await supabase?.auth.signOut();
    await refresh();
  }, [refresh]);

  return <AuthContext.Provider value={{ stage, session, refresh, signOut }}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
