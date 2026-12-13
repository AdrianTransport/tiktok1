export interface NavItem {
  path: string;
  label: string;
  phase: number; // implementation phase that makes the section real
  group: "main" | "create" | "insights" | "system";
  icon: string; // SVG path data, 24x24 stroke icon
  description: string;
}

// Order and names follow the dashboard structure in docs/IMPLEMENTATION-PLAN.md.
export const NAV: NavItem[] = [
  { path: "/", label: "Overview", phase: 1, group: "main", icon: "M3 12l9-8 9 8M5 10v10h14V10", description: "Situația generală a conturilor și a activității." },
  { path: "/accounts", label: "TikTok Accounts", phase: 2, group: "main", icon: "M16 7a4 4 0 11-8 0 4 4 0 018 0zM4 21a8 8 0 0116 0", description: "Conectarea conturilor prin OAuth oficial, statusul autorizării și statisticile." },
  { path: "/projects", label: "Projects", phase: 2, group: "main", icon: "M3 7h7l2 2h9v10H3z", description: "Proiectele de marketing: identitate vizuală, conturi asociate, buget." },
  { path: "/live", label: "LIVE Control Center", phase: 5, group: "main", icon: "M12 12m-3 0a3 3 0 106 0 3 3 0 10-6 0M5 5a10 10 0 000 14M19 5a10 10 0 010 14", description: "Linkuri LIVE, deschidere manuală pe fiecare cont, remindere. TikTok nu oferă API oficial pentru intrare automată sau comentarii." },
  { path: "/publishing", label: "Publishing Center", phase: 4, group: "create", icon: "M12 16V4m0 0l-4 4m4-4l4 4M4 20h16", description: "Încarci o dată, alegi conturile, descriere individuală, status confirmat de TikTok." },
  { path: "/campaigns", label: "Campaign Manager", phase: 6, group: "create", icon: "M4 19V9m6 10V5m6 14v-7m4 7H2", description: "Campanii TikTok Ads create pe pauză, pornite doar cu aprobarea ta." },
  { path: "/studio", label: "Content Studio", phase: 7, group: "create", icon: "M9 18V6l10-2v12M9 18a3 3 0 11-6 0 3 3 0 016 0zm10-2a3 3 0 11-6 0 3 3 0 016 0z", description: "Voci și efecte ElevenLabs, montaj cu subtitrări și logo." },
  { path: "/library", label: "Video Library", phase: 4, group: "create", icon: "M4 5h16v14H4zM10 9l5 3-5 3z", description: "Biblioteca media a fiecărui proiect." },
  { path: "/calendar", label: "Calendar", phase: 4, group: "create", icon: "M4 6h16v14H4zM4 10h16M9 3v4m6-4v4", description: "Calendarul editorial cu postările programate." },
  { path: "/analytics", label: "Analytics", phase: 9, group: "insights", icon: "M4 20V10m6 10V4m6 16v-6m4 6H2", description: "Comparații între conturi pe baza datelor reale sincronizate." },
  { path: "/automation", label: "Automation Center", phase: 8, group: "insights", icon: "M12 3v3m0 12v3M3 12h3m12 0h3M6 6l2 2m8 8l2 2M6 18l2-2m8-8l2-2", description: "Recomandări pe reguli și statistici, fără AI extern." },
  { path: "/integrations", label: "API Integrations", phase: 2, group: "system", icon: "M8 7l-5 5 5 5m8-10l5 5-5 5", description: "Statusul conexiunilor TikTok, TikTok Ads și ElevenLabs." },
  { path: "/logs", label: "Activity Logs", phase: 1, group: "system", icon: "M5 5h14M5 10h14M5 15h9M5 20h6", description: "Istoricul tuturor operațiunilor." },
  { path: "/usage", label: "Billing & Usage", phase: 9, group: "system", icon: "M12 3v18m4-14H10a3 3 0 000 6h4a3 3 0 010 6H7", description: "Consumul și costurile fiecărei integrări, cu plafoane." },
  { path: "/settings", label: "Settings", phase: 1, group: "system", icon: "M12 15a3 3 0 100-6 3 3 0 000 6zM19 12l2-1-2-4-2 1-2-2V4h-4v2L9 7 7 6 5 10l2 1v2l-2 1 2 4 2-1 2 2v2h4v-2l2-2 2 1 2-4z", description: "Contul tău, autentificarea în doi pași și preferințele." },
];

export const NAV_GROUPS: Record<NavItem["group"], string> = {
  main: "Command",
  create: "Create",
  insights: "Insights",
  system: "System",
};

export const MOBILE_NAV = ["/", "/accounts", "/publishing", "/live", "/settings"];

export function Icon({ d }: { d: string }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}
