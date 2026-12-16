// Emotes: Chispa, el robot recluta (cabeza-casco redonda, visor oscuro con ojos de neón y antena con
// chispa), pone cara para cada ocasión. SVG en línea, cuadrados, pensados para leerse a 40 px.
// Contrato fijo: <EmoteIcon id size? /> dibuja el emote.
import type { CSSProperties, ComponentChildren, JSX } from 'preact';
import { EMOTE_NAMES } from '../../meta';
import type { EmoteId } from '../../shared/types';

/** Colores: siempre variables de tokens.css (se aplican por `style`, que sí entiende var()). */
const C = {
  body: 'var(--piece-w-fill)',
  line: 'var(--cyan)',
  visor: 'var(--bg-void)',
  eye: 'var(--cyan)',
  gold: 'var(--gold)',
  red: 'var(--red)',
  lime: 'var(--lime)',
  magenta: 'var(--magenta)',
  violet: 'var(--violet)',
  ink: 'var(--bg-0)',
  text: 'var(--text)',
  shade: 'var(--bg-3)',
  metal: 'var(--text-dim)',
} as const;

type Paint = { fill?: string; stroke?: string; w?: number };
function st(p: Paint): CSSProperties {
  return {
    fill: p.fill ?? 'none',
    stroke: p.stroke ?? 'none',
    strokeWidth: p.w ?? 0,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
  };
}

interface HeadOpts {
  /** Neón del visor y del casco. */
  neon?: string;
  /** Color de la chispa de la antena. */
  spark?: string;
  /** La antena: tiesa, caída (sueño) o doblada del susto. */
  antenna?: 'up' | 'droop' | 'bent';
  /** Inclinación de la cabeza (grados). */
  tilt?: number;
  /** Ojos y lo que va dentro del visor. */
  eyes: ComponentChildren;
  /** Boca, manos, lágrimas… (encima de todo). */
  extra?: ComponentChildren;
  /** Detrás de la cabeza (vapor, letras…). */
  back?: ComponentChildren;
}

/** La cabeza de Chispa: centro (24, 28), radio 14. El visor va de x 11 a 37, y 22 a 33. */
function Head(o: HeadOpts) {
  const neon = o.neon ?? C.line;
  const spark = o.spark ?? C.gold;
  const antenna =
    o.antenna === 'droop' ? (
      <>
        <path d="M19 15 C15 10 10 10 8 14" style={st({ stroke: C.metal, w: 2.6 })} />
        <circle cx="8" cy="15.5" r="3" style={st({ fill: spark, stroke: C.ink, w: 1 })} />
      </>
    ) : o.antenna === 'bent' ? (
      <>
        <path d="M19 15 L16 9 L20 5" style={st({ stroke: C.metal, w: 2.6 })} />
        <circle cx="20.5" cy="4.5" r="3.2" style={st({ fill: spark, stroke: C.ink, w: 1 })} />
      </>
    ) : (
      <>
        <path d="M19 15 L15 6" style={st({ stroke: C.metal, w: 2.6 })} />
        <circle cx="14.5" cy="5" r="3.6" style={st({ fill: spark, stroke: C.ink, w: 1 })} />
        <circle cx="13.4" cy="3.9" r="1.1" style={st({ fill: C.text })} />
      </>
    );
  return (
    <g transform={o.tilt ? `rotate(${o.tilt} 24 30)` : undefined}>
      {o.back}
      {antenna}
      {/* Casco */}
      <circle cx="24" cy="28" r="14" style={st({ fill: C.body, stroke: neon, w: 2.4 })} />
      {/* Sombra del casco por la nuca */}
      <path d="M13 36 A14 14 0 0 0 35 36 A16 12 0 0 1 13 36 Z" style={st({ fill: C.shade })} opacity="0.45" />
      {/* Visor */}
      <rect x="11" y="21.5" width="26" height="11.5" rx="5.75" style={st({ fill: C.visor, stroke: neon, w: 1.6 })} />
      {o.eyes}
      {o.extra}
    </g>
  );
}

const eyeArcUp = (cx: number, color: string = C.eye) => (
  <path d={`M${cx - 3.2} 28.6 Q${cx} 23.6 ${cx + 3.2} 28.6`} style={st({ stroke: color, w: 2.4 })} />
);
const eyeArcDown = (cx: number, color: string = C.eye) => (
  <path d={`M${cx - 3.2} 25.4 Q${cx} 30 ${cx + 3.2} 25.4`} style={st({ stroke: color, w: 2.4 })} />
);
const eyeDot = (cx: number, r = 2.6, color: string = C.eye) => <circle cx={cx} cy="27.2" r={r} style={st({ fill: color })} />;

function Risa() {
  return (
    <Head
      tilt={-8}
      eyes={
        <>
          {eyeArcUp(18.5, C.lime)}
          {eyeArcUp(29.5, C.lime)}
        </>
      }
      extra={
        <>
          {/* Carcajada */}
          <path d="M17 35.5 Q24 44 31 35.5 Z" style={st({ fill: C.ink, stroke: C.line, w: 1.6 })} />
          <path d="M20.5 39.2 Q24 41.4 27.5 39.2" style={st({ stroke: C.magenta, w: 1.8 })} />
          {/* Lagrimitas de la risa */}
          <circle cx="9.5" cy="26" r="1.8" style={st({ fill: C.line })} />
          <circle cx="38.5" cy="26" r="1.8" style={st({ fill: C.line })} />
        </>
      }
      back={
        <>
          <path d="M40 10 l3 -3 M42 14 h4 M37 7 l1 -4" style={st({ stroke: C.lime, w: 2 })} />
        </>
      }
    />
  );
}

function Llanto() {
  return (
    <Head
      tilt={6}
      antenna="droop"
      spark={C.violet}
      eyes={
        <>
          {eyeArcDown(18.5)}
          {eyeArcDown(29.5)}
        </>
      }
      extra={
        <>
          {/* Chorros de lágrimas */}
          <path d="M16 33 C15 37 13 40 13.5 44" style={st({ stroke: C.line, w: 3 })} />
          <path d="M32 33 C33 37 35 40 34.5 44" style={st({ stroke: C.line, w: 3 })} />
          {/* Pucheros */}
          <path d="M20 39.5 Q24 36 28 39.5" style={st({ stroke: C.ink, w: 2.2 })} />
        </>
      }
    />
  );
}

function Furia() {
  return (
    <Head
      neon={C.red}
      spark={C.red}
      eyes={
        <>
          <path d="M14.5 24.5 L22 28.5 L15 29.5 Z" style={st({ fill: C.red })} />
          <path d="M33.5 24.5 L26 28.5 L33 29.5 Z" style={st({ fill: C.red })} />
        </>
      }
      extra={
        <>
          {/* Dientes apretados */}
          <rect x="18" y="35.5" width="12" height="5" rx="1.6" style={st({ fill: C.text, stroke: C.ink, w: 1.4 })} />
          <path d="M22 35.8 V40.2 M26 35.8 V40.2" style={st({ stroke: C.ink, w: 1.2 })} />
          {/* Vena */}
          <path d="M31 15 l3 1 -1 3 3 1" style={st({ stroke: C.red, w: 2 })} />
        </>
      }
      back={
        <>
          {/* Vapor por las orejas */}
          <path d="M8 27 C4 25 6 21 2.5 19" style={st({ stroke: C.red, w: 2.4 })} />
          <path d="M40 27 C44 25 42 21 45.5 19" style={st({ stroke: C.red, w: 2.4 })} />
        </>
      }
    />
  );
}

function Pulgar() {
  return (
    <Head
      tilt={-6}
      eyes={
        <>
          {eyeArcUp(18.5)}
          {/* Guiño */}
          <path d="M26.5 27.2 H32.5" style={st({ stroke: C.line, w: 2.4 })} />
        </>
      }
      extra={
        <>
          <path d="M19 36.5 Q23 39.5 27 36.5" style={st({ stroke: C.ink, w: 2 })} />
          {/* Puño con el pulgar arriba */}
          <g transform="translate(31 28)">
            <rect x="0" y="6" width="13" height="11" rx="3.4" style={st({ fill: C.lime, stroke: C.ink, w: 1.6 })} />
            <rect x="3.6" y="-3" width="5" height="11" rx="2.5" style={st({ fill: C.lime, stroke: C.ink, w: 1.6 })} />
            <path d="M1.5 10.5 H11 M1.5 14 H11" style={st({ stroke: C.ink, w: 1.2 })} />
          </g>
        </>
      }
    />
  );
}

function Gg() {
  return (
    <Head
      eyes={
        <>
          {eyeArcUp(18.5)}
          {eyeArcUp(29.5)}
        </>
      }
      extra={
        <>
          <path d="M20 36 Q24 39 28 36" style={st({ stroke: C.ink, w: 2 })} />
          {/* Cartel «GG» */}
          <g transform="rotate(-8 34 40)">
            <rect x="24" y="35" width="21" height="12" rx="3" style={st({ fill: C.gold, stroke: C.ink, w: 1.6 })} />
            <text
              x="34.5"
              y="44.6"
              text-anchor="middle"
              style={{ fill: 'var(--bg-0)', fontFamily: 'var(--font-display)', fontSize: '10px', letterSpacing: '0.5px' }}
            >
              GG
            </text>
          </g>
        </>
      }
    />
  );
}

function Uy() {
  return (
    <Head
      antenna="bent"
      spark={C.magenta}
      eyes={
        <>
          <circle cx="18.5" cy="27.2" r="3.6" style={st({ stroke: C.eye, w: 1.8 })} />
          <circle cx="29.5" cy="27.2" r="3.6" style={st({ stroke: C.eye, w: 1.8 })} />
          {eyeDot(18.5, 1.3)}
          {eyeDot(29.5, 1.3)}
        </>
      }
      extra={
        <>
          <ellipse cx="24" cy="38" rx="2.6" ry="3" style={st({ fill: C.ink })} />
          {/* Gota de sudor */}
          <path d="M39 13 C36.5 17 36.5 19.5 39 19.5 C41.5 19.5 41.5 17 39 13 Z" style={st({ fill: C.line, stroke: C.ink, w: 1 })} />
        </>
      }
    />
  );
}

function Zzz() {
  return (
    <Head
      tilt={10}
      antenna="droop"
      spark={C.shade}
      eyes={
        <>
          <path d="M15.5 27.8 H21.5" style={st({ stroke: C.eye, w: 2.4 })} />
          <path d="M26.5 27.8 H32.5" style={st({ stroke: C.eye, w: 2.4 })} />
        </>
      }
      extra={<path d="M21 37.5 Q24 39.5 27 37.5" style={st({ stroke: C.ink, w: 1.8 })} />}
      back={
        <g style={{ fill: 'var(--violet)', fontFamily: 'var(--font-display)' }}>
          <text x="33" y="13" style={{ fontSize: '11px' }}>
            Z
          </text>
          <text x="40" y="7" style={{ fontSize: '8px' }}>
            z
          </text>
        </g>
      }
    />
  );
}

function Corona() {
  return (
    <Head
      spark={C.gold}
      neon={C.gold}
      eyes={
        <>
          {/* Mirada de superioridad: párpados a media asta */}
          <path d="M14.8 26 H22.2" style={st({ stroke: C.eye, w: 2 })} />
          <path d="M25.8 26 H33.2" style={st({ stroke: C.eye, w: 2 })} />
          <path d="M15.5 27.6 Q18.5 30 21.5 27.6 Z" style={st({ fill: C.eye })} />
          <path d="M26.5 27.6 Q29.5 30 32.5 27.6 Z" style={st({ fill: C.eye })} />
        </>
      }
      extra={
        <>
          <path d="M20 37 Q25 39.5 29 35.5" style={st({ stroke: C.ink, w: 2 })} />
          {/* Corona */}
          <path d="M13.5 16.5 L12 6.5 L18 11 L24 3.5 L30 11 L36 6.5 L34.5 16.5 Z" style={st({ fill: C.gold, stroke: C.ink, w: 1.6 })} />
          <circle cx="24" cy="11.5" r="1.8" style={st({ fill: C.magenta })} />
          <path d="M14.5 14.2 H33.5" style={st({ stroke: 'var(--gold-deep)', w: 1.4 })} />
        </>
      }
    />
  );
}

const ART: Record<EmoteId, () => JSX.Element> = {
  risa: Risa,
  llanto: Llanto,
  furia: Furia,
  pulgar: Pulgar,
  gg: Gg,
  uy: Uy,
  zzz: Zzz,
  corona: Corona,
};

export function EmoteIcon(props: { id: EmoteId; size?: number }) {
  const s = props.size ?? 40;
  const Art = ART[props.id];
  return (
    <svg
      class="emote-icon"
      viewBox="0 0 48 48"
      width={s}
      height={s}
      role="img"
      aria-label={EMOTE_NAMES[props.id] ?? props.id}
      style={{ overflow: 'visible', filter: 'drop-shadow(0 0 4px rgba(var(--cyan-rgb), 0.45))' }}
    >
      {Art ? <Art /> : null}
    </svg>
  );
}
