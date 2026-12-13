import { NavLink, Outlet } from "react-router-dom";
import { Button, Logo } from "../design-system/components";
import { useAuth } from "../auth/AuthProvider";
import { Icon, MOBILE_NAV, NAV, NAV_GROUPS, type NavItem } from "./nav";

export const CURRENT_PHASE = 1;

export function Layout() {
  const { session, signOut } = useAuth();
  const groups = Object.entries(NAV_GROUPS) as [NavItem["group"], string][];

  return (
    <div className="shell">
      <aside className="sidebar">
        <Logo />
        {groups.map(([group, label]) => (
          <nav className="nav" key={group} aria-label={label}>
            <div className="nav-group">{label}</div>
            {NAV.filter((n) => n.group === group).map((n) => (
              <NavLink key={n.path} to={n.path} end={n.path === "/"}>
                <Icon d={n.icon} />
                {n.label}
                {n.phase > CURRENT_PHASE && <span className="phase">E{n.phase}</span>}
              </NavLink>
            ))}
          </nav>
        ))}
        <div className="sidebar-foot">
          <span className="who">{session?.user.email}</span>
          <Button variant="ghost" onClick={() => void signOut()}>
            Ieși din cont
          </Button>
        </div>
      </aside>

      <main className="main">
        <div className="mobile-top">
          <Logo />
          <Button variant="ghost" onClick={() => void signOut()}>
            Ieși
          </Button>
        </div>
        <Outlet />
      </main>

      <nav className="bottom-nav" aria-label="Navigare">
        {MOBILE_NAV.map((path) => {
          const n = NAV.find((x) => x.path === path)!;
          return (
            <NavLink key={path} to={path} end={path === "/"}>
              <Icon d={n.icon} />
              {n.label.split(" ")[0]}
            </NavLink>
          );
        })}
      </nav>
    </div>
  );
}
