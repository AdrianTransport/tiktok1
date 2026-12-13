import { Badge, Card, EmptyState } from "../../design-system/components";
import type { NavItem } from "../../app/nav";

/** Honest placeholder: the section exists in the navigation but its real implementation comes in a later phase. */
export function PhasePage({ item }: { item: NavItem }) {
  return (
    <>
      <header className="page-head">
        <div>
          <h1>{item.label}</h1>
          <p className="muted">{item.description}</p>
        </div>
        <Badge tone="info">Etapa {item.phase}</Badge>
      </header>
      <Card>
        <EmptyState title="Modulul nu este încă activ">
          Această secțiune se construiește în Etapa {item.phase}. Nu afișăm date demonstrative și nu există butoane care să simuleze operațiuni.
        </EmptyState>
      </Card>
    </>
  );
}
