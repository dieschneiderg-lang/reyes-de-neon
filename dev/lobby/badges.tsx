// Página de pruebas: los seis escudos de liga a 32, 48 y 96 px, y las siluetas de pieza.
import "@fontsource/russo-one/latin-400.css";
import "@fontsource-variable/exo-2/index.css";
import "../../src/ui/styles/base.css";
import { render } from "preact";
import { LeagueBadge, PieceGlyph } from "../../src/ui/components/league";
import { LEAGUES } from "../../src/meta";

function Page() {
  return (
    <div
      style={{
        padding: "var(--sp-4)",
        display: "flex",
        flexDirection: "column",
        gap: "var(--sp-4)",
        overflow: "auto",
        width: "100%",
      }}
    >
      {LEAGUES.map((l) => (
        <div
          key={l.id}
          style={{ display: "flex", alignItems: "center", gap: "var(--sp-4)" }}
        >
          <LeagueBadge league={l} size={32} />
          <LeagueBadge league={l} size={48} />
          <LeagueBadge league={l} size={96} />
          <span style={{ color: `var(--${l.accent})`, fontWeight: 700 }}>
            {l.name}
          </span>
        </div>
      ))}
      <div
        style={{ display: "flex", gap: "var(--sp-3)", color: "var(--cyan)" }}
      >
        {(["p", "n", "b", "r", "q", "k"] as const).map((p) => (
          <PieceGlyph key={p} piece={p} size={48} />
        ))}
      </div>
    </div>
  );
}

const root = document.getElementById("app");
if (root) render(<Page />, root);
