import type { ReactNode } from "react";
import { Logo } from "../design-system/components";

export function AuthShell({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) {
  return (
    <main className="auth">
      <div className="auth-glow" aria-hidden="true" />
      <section className="auth-card">
        <Logo />
        <h1>{title}</h1>
        <p className="muted">{subtitle}</p>
        {children}
      </section>
      <footer className="auth-footer">
        <a href="/privacy.html">Privacy Policy</a>
        <span aria-hidden="true">·</span>
        <a href="/terms.html">Terms of Service</a>
      </footer>
    </main>
  );
}
