// Escudos de liga y siluetas de pieza en SVG inline.
// Contrato fijo: <LeagueBadge league size? /> dibuja el escudo de una liga.
// Extra: <PieceGlyph piece /> para reutilizar las siluetas (selector del bot, etc.).
import { useId } from "preact/hooks";
import { LEAGUES, type League } from "../../meta";
import type { PieceType } from "../../shared/types";

/** Siluetas de pieza en una caja de 100×100, centradas, de y≈20 a y≈84. */
const PIECE_PATHS: Record<PieceType, string> = {
  p: "M50 26a10 10 0 1 1 0 20a10 10 0 1 1 0-20Z M40 50h20l-3 6c5 6 8 13 9 20H34c1-7 4-14 9-20Z M32 76h36v8H32Z",
  n: "M36 84h34c0-16-1-29-6-39c-4-8-10-14-19-16l-3-7l-5 8c-7 5-11 12-13 20l-2 7c2 4 6 5 9 3l7-6c4 1 7 0 9-2c-2 9-8 15-11 22Z",
  b: "M50 17a5 5 0 1 1 0 10a5 5 0 1 1 0-10Z M50 28c9 8 14 16 14 24c0 7-5 11-9 12l3 8H42l3-8c-4-1-9-5-9-12c0-8 5-16 14-24Z M33 74h34v10H33Z",
  r: "M34 24h7v6h6v-6h6v6h6v-6h7v14l-5 5v24l5 5v12H34V72l5-5V43l-5-5Z",
  q: "M30 40l8 30h24l8-30l-11 10l-9-20l-9 20Z M32 74h36v10H32Z",
  k: "M46 16h8v7h7v8h-7v7h-8v-7h-7v-8h7Z M30 46l8 24h24l8-24l-12 7l-8-13l-8 13Z M32 74h36v10H32Z",
};

/** Detalles en negativo (ranuras, puntas) que dan carácter a cada silueta. */
const PIECE_CUTS: Partial<Record<PieceType, string>> = {
  b: "M56 40l-9 11",
  n: "M45 40h0.1",
  r: "M40 50h20",
};

/** Puntas con bola de la dama. */
const QUEEN_ORBS: ReadonlyArray<readonly [number, number]> = [
  [30, 38],
  [41, 48],
  [50, 27],
  [59, 48],
  [70, 38],
];

/** Pieza que da motivo a cada liga, en orden. */
const LEAGUE_PIECE: Record<string, PieceType> = {
  callejon: "p",
  patio: "n",
  galeria: "b",
  muralla: "r",
  corte: "q",
  trono: "k",
};

/** Variable de color de tokens.css para el acento de una liga. */
export function leagueColorVar(league: League): string {
  return `var(--${league.accent})`;
}

/** Silueta de una pieza (hereda `color`). Para usar dentro de un <svg viewBox="0 0 100 100">. */
function PieceShape(props: { piece: PieceType; cutColor: string }) {
  const cut = PIECE_CUTS[props.piece];
  return (
    <g>
      <path d={PIECE_PATHS[props.piece]} fill="currentColor" />
      {props.piece === "q"
        ? QUEEN_ORBS.map(([x, y]) => (
            <circle key={`${x}-${y}`} cx={x} cy={y} r="4" fill="currentColor" />
          ))
        : null}
      {cut ? (
        <path
          d={cut}
          fill="none"
          stroke={props.cutColor}
          stroke-width={props.piece === "n" ? 7 : 4}
          stroke-linecap="round"
        />
      ) : null}
    </g>
  );
}

/** Silueta de pieza suelta, del tamaño pedido. Hereda `color` del contenedor. */
export function PieceGlyph(props: {
  piece: PieceType;
  size?: number;
  class?: string;
}) {
  const s = props.size ?? 28;
  return (
    <svg
      viewBox="12 12 76 76"
      width={s}
      height={s}
      aria-hidden="true"
      class={props.class}
    >
      <PieceShape piece={props.piece} cutColor="var(--bg-1)" />
    </svg>
  );
}

const SHIELD = "M50 5 L88 17 V47 C88 71 72 87 50 96 C28 87 12 71 12 47 V17 Z";
const SHIELD_INNER =
  "M50 13 L80 22.5 V47 C80 66 67.5 79 50 86.5 C32.5 79 20 66 20 47 V22.5 Z";

export function LeagueBadge(props: { league: League; size?: number }) {
  const s = props.size ?? 48;
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const tier = Math.max(
    0,
    LEAGUES.findIndex((l) => l.id === props.league.id),
  );
  const piece = LEAGUE_PIECE[props.league.id] ?? "p";
  const accent = leagueColorVar(props.league);
  const gradId = `lb-g-${uid}`;
  const glowId = `lb-f-${uid}`;
  // Las ligas altas ganan alas laterales; la última, además, rayos de corona.
  const winged = tier >= 3;
  const crowned = tier >= 5;
  return (
    <svg
      viewBox="0 0 100 100"
      width={s}
      height={s}
      role="img"
      aria-label={`Liga ${props.league.name}`}
      class="league-badge"
      style={{
        color: accent,
        display: "inline-block",
        flex: "0 0 auto",
        overflow: "visible",
      }}
    >
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="var(--bg-3)" />
          <stop offset="1" stop-color="var(--bg-0)" />
        </linearGradient>
        <filter id={glowId} x="-30%" y="-30%" width="160%" height="160%">
          <feGaussianBlur stdDeviation="3.2" />
        </filter>
      </defs>
      {winged ? (
        <g fill="currentColor" opacity="0.85">
          <path d="M12 30 L1 26 L5 38 L0 42 L8 50 L4 56 L14 60 Z" />
          <path d="M88 30 L99 26 L95 38 L100 42 L92 50 L96 56 L86 60 Z" />
        </g>
      ) : null}
      {crowned ? (
        <g fill="currentColor">
          <path d="M34 10 L38 1 L44 7 L50 -2 L56 7 L62 1 L66 10 Z" />
        </g>
      ) : null}
      {/* Halo: el contorno desenfocado hace de neón. */}
      <path
        d={SHIELD}
        fill="none"
        stroke="currentColor"
        stroke-width="7"
        filter={`url(#${glowId})`}
        opacity="0.75"
      />
      <path
        d={SHIELD}
        fill={`url(#${gradId})`}
        stroke="currentColor"
        stroke-width="5"
        stroke-linejoin="round"
      />
      <path
        d={SHIELD_INNER}
        fill="none"
        stroke="currentColor"
        stroke-width="1.6"
        opacity="0.45"
      />
      <g
        transform="translate(50 47) scale(0.7) translate(-50 -50)"
        filter={`url(#${glowId})`}
        opacity="0.7"
      >
        <PieceShape piece={piece} cutColor="none" />
      </g>
      <g
        transform="translate(50 47) scale(0.7) translate(-50 -50)"
        style={{ color: "var(--text)" }}
      >
        <PieceShape piece={piece} cutColor="var(--bg-1)" />
      </g>
      {/* Marcas de rango: una por liga alcanzada. */}
      <g fill="currentColor">
        {Array.from({ length: tier + 1 }, (_, i) => {
          const x = 50 + (i - tier / 2) * 7;
          return (
            <rect
              key={i}
              x={x - 2.2}
              y="79"
              width="4.4"
              height="4.4"
              transform={`rotate(45 ${x} 81.2)`}
            />
          );
        })}
      </g>
    </svg>
  );
}
