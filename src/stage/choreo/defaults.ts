/**
 * Coreografías POR DEFECTO de las 50 tácticas: genéricas por categoría, con algún matiz por id,
 * para que ninguna quede muda aunque nadie la personalice. Van en la capa más baja del registro
 * (registerDefaultChoreography): cualquier coreografía propia (defineChoreography en los archivos de
 * grupo) las pisa.
 *
 * Todas respetan la política del kit: cartel/sonido solo de la táctica principal, presupuesto de
 * tiempo por intensidad (kit.deadline) y nada de cámara con movimiento reducido.
 */
import { CHARACTERS } from '../../shared/characters';
import { TACTIC_IDS, TACTIC_INFO, type TacticCategory, type TacticId } from '../../shared/tactics';
import { PIECE_VALUE, type Square } from '../../shared/types';
import { fileOf, rankOf, squareAt } from '../board/geometry';
import { registerDefaultChoreography, type ChoreoContext, type Choreography } from '../play/choreography';
import * as kit from './kit';

type Recipe = (ctx: ChoreoContext) => void;

const A = (ctx: ChoreoContext): number => ctx.times.arrive;
const actorOf = (ctx: ChoreoContext): Square => ctx.tactic.actor ?? ctx.record.to;

// ── Jugadas especiales ──────────────────────────────────────────────────────────

const especial: Recipe = (ctx) => {
  const t = kit.tones(ctx);
  const id = ctx.tactic.id;
  const actor = actorOf(ctx);
  if (id === 'enroque-corto' || id === 'enroque-largo') {
    // Adorno sutil: un aro bajo el rey y otro bajo la torre, y el rey se alegra un instante.
    kit.pulse(ctx, actor, { color: t.side, radius: 0.55 });
    kit.pulse(ctx, ctx.tactic.partner, { color: t.side, radius: 0.55, at: A(ctx) + 70 });
    kit.cheer(ctx, actor, { at: A(ctx) + 40, ms: 300 });
  } else if (id === 'al-paso') {
    // La casilla del peón capturado (ahora vacía) recibe la mira.
    kit.reticles(ctx, ctx.tactic.targets, { at: ctx.times.impact, color: t.danger, size: 0.36 });
    kit.burst(ctx, ctx.tactic.targets[0], { at: ctx.times.impact, color: t.side, n: 8, kind: 'sparks' });
    kit.cheer(ctx, actor, { at: A(ctx) + 80, ms: 420 });
  } else {
    // Coronación / subpromoción: la jugada base ya transforma y destella; aquí, el eco.
    const color = id === 'subpromocion' ? t.cool : t.epic;
    kit.pulse(ctx, actor, { at: A(ctx) + 120, color, radius: 1.1 });
    kit.burst(ctx, actor, { at: A(ctx) + 160, color, n: 12 });
    kit.reactSide(ctx, kit.sideOf(ctx), 'cheer', { near: actor, max: 4, except: [ctx.mover], at: A(ctx) + 200, ms: 520 });
    kit.punch(ctx, actor, { at: A(ctx) + 120 });
    if (id === 'subpromocion' && ctx.record.promotion) {
      kit.announce(ctx, { sub: `Elige a ${CHARACTERS[ctx.record.promotion].name}` });
      return;
    }
  }
  kit.announce(ctx);
};

// ── Jaques ──────────────────────────────────────────────────────────────────────

const jaque: Recipe = (ctx) => {
  const t = kit.tones(ctx);
  const king = ctx.tactic.targets[0];
  const paths = kit.paths(ctx);
  // Doble jaque: si la compañera no trae su línea, se añade a mano.
  const partner = ctx.tactic.partner;
  if (ctx.tactic.id === 'jaque-doble' && partner && king && !paths.some((p) => p.squares[0] === partner)) {
    paths.push(...kit.paths(ctx, { ...ctx.tactic, lines: [{ from: partner, to: king }] }));
  }
  const perpetual = ctx.tactic.id === 'jaque-perpetuo';
  kit.lines(ctx, { paths, style: perpetual ? 'chain' : 'beam', color: perpetual ? t.cool : t.main, width: ctx.tactic.intensity >= 4 ? 0.13 : 0.08, duration: perpetual ? 700 : 340 });
  kit.pulse(ctx, king, { at: A(ctx) + 60, color: t.danger, radius: 0.5, flash: 0 });
  if (ctx.tactic.intensity >= 3) kit.reticles(ctx, [king], { at: A(ctx) + 60, color: t.danger, size: 0.38, duration: 600 });
  // El rey encaja primero el respingo de la jugada base y luego tiembla.
  kit.scare(ctx, king, { at: A(ctx) + 150, ms: ctx.tactic.intensity >= 3 ? 520 : 260 });
  kit.punch(ctx, king, { at: A(ctx) + 60 });
  kit.announce(ctx);
};

// ── Mates (y ahogado) ───────────────────────────────────────────────────────────

const mate: Recipe = (ctx) => {
  const t = kit.tones(ctx);
  const king = ctx.tactic.targets[0];
  const actor = actorOf(ctx);
  const win = kit.sideOf(ctx);
  const lose = kit.foeOf(ctx);
  const paths = kit.paths(ctx);
  const partner = ctx.tactic.partner;
  if (partner && king && !paths.some((p) => p.squares[0] === partner)) {
    paths.push(...kit.paths(ctx, { ...ctx.tactic, lines: [{ from: partner, to: king }] }));
  }
  kit.lines(ctx, { paths, style: 'beam', color: t.epic, width: 0.15, duration: 520, stagger: 120 });
  kit.reticles(ctx, [king], { at: A(ctx) + 80, color: t.danger, size: 0.55, duration: 900 });
  kit.pulse(ctx, king, { at: A(ctx) + 140, color: t.epic, radius: 1.3, flash: 0.8 });
  kit.burst(ctx, king, { at: A(ctx) + 160, color: t.epic, n: 14, kind: 'sparks' });
  kit.punch(ctx, king, { at: A(ctx) + 140, amount: 0.08, shake: 0.5 });
  // El rey: susto y después derrota.
  const kingEntity = king ? ctx.entityAt(king) : undefined;
  kit.scare(ctx, king, { at: A(ctx) + 160, ms: 650 });
  kit.sadden(ctx, king, { at: A(ctx) + 840, ms: 1500 });
  // Los dos bandos reaccionan: el que gana celebra alrededor de quien remata; el otro se hunde.
  kit.reactSide(ctx, lose, 'scared', { near: king, max: 5, except: kingEntity ? [kingEntity] : [], at: A(ctx) + 300, ms: 520 });
  kit.reactSide(ctx, lose, 'sad', { near: king, max: 5, except: kingEntity ? [kingEntity] : [], at: A(ctx) + 900, ms: 1300 });
  kit.reactSide(ctx, win, 'cheer', { near: actor, max: 6, at: A(ctx) + 700, ms: 1500 });
  kit.burst(ctx, actor, { at: A(ctx) + 720, color: t.side, n: 10 });
  kit.announce(ctx, { at: A(ctx) + 120 });
};

const ahogado: Recipe = (ctx) => {
  // Tablas: tono frío y neutro; el rey forcejea sin jugadas, nadie celebra.
  const t = kit.tones(ctx);
  const king = ctx.tactic.targets[0];
  kit.pulse(ctx, king, { at: A(ctx) + 80, color: t.cool, radius: 0.9, flash: 0.3 });
  kit.reticles(ctx, [king], { at: A(ctx) + 80, color: t.cool, size: 0.45, duration: 800 });
  kit.pin(ctx, king, { at: A(ctx) + 120, ms: 700 });
  kit.punch(ctx, king, { at: A(ctx) + 80, amount: 0.03, shake: 0 });
  kit.announce(ctx, { tone: 'violet' });
};

// ── Ataques múltiples ───────────────────────────────────────────────────────────

const ataque: Recipe = (ctx) => {
  const t = kit.tones(ctx);
  const targets = ctx.tactic.targets;
  const discovered = ctx.tactic.id === 'ataque-descubierto';
  // Del arma del atacante a cada objetivo, escalonado; la descubierta «ve» con un escáner.
  kit.lines(ctx, { style: discovered ? 'scan' : 'beam', color: t.main, width: ctx.tactic.intensity >= 5 ? 0.14 : 0.1, stagger: 90 });
  if (discovered) kit.pulse(ctx, ctx.tactic.partner, { color: t.side, radius: 0.5 });
  kit.reticles(ctx, targets, { at: A(ctx) + 60, color: t.danger });
  kit.scare(ctx, targets, { at: A(ctx) + 90, ms: 480 });
  kit.channel(ctx, ctx.tactic.actor, { at: A(ctx) + 20, ms: 360 });
  if (ctx.tactic.intensity >= 5) kit.burst(ctx, actorOf(ctx), { at: A(ctx) + 100, color: t.epic, n: 12 });
  kit.punch(ctx, actorOf(ctx), { at: A(ctx) + 60 });
  kit.announce(ctx);
};

// ── Líneas ──────────────────────────────────────────────────────────────────────

const linea: Recipe = (ctx) => {
  const t = kit.tones(ctx);
  const ev = ctx.tactic;
  switch (ev.id) {
    case 'clavada-absoluta':
    case 'clavada-relativa':
      // Cadena del atacante, a través de la clavada, hasta lo que protege.
      kit.lines(ctx, { style: 'chain', color: ev.id === 'clavada-absoluta' ? t.danger : t.side, duration: 900 });
      kit.channel(ctx, ev.actor, { ms: 420 });
      kit.pin(ctx, ev.through, { at: A(ctx) + 140, ms: 560 });
      kit.scare(ctx, ev.targets, { at: A(ctx) + 220, ms: 340 });
      break;
    case 'pincho':
      kit.lines(ctx, { style: 'beam', color: t.side, width: 0.12, duration: 420 });
      kit.reticles(ctx, ev.targets, { at: A(ctx) + 60, color: t.danger, stagger: 140 });
      kit.scare(ctx, ev.targets, { at: A(ctx) + 100, ms: 520, stagger: 140 });
      kit.punch(ctx, ev.targets[0], { at: A(ctx) + 60 });
      break;
    case 'rayos-x':
      // Sutil: un escáner que atraviesa la pieza de en medio.
      kit.lines(ctx, { style: 'scan', color: t.side, duration: 560 });
      kit.reticles(ctx, ev.targets, { at: A(ctx) + 120, color: t.side, size: 0.32, duration: 450 });
      break;
    case 'bateria': {
      // Las dos piezas se enlazan y apuntan juntas.
      const link = ev.partner && ev.actor ? kit.paths(ctx, { ...ev, lines: [{ from: ev.partner, to: ev.actor }] }) : [];
      kit.lines(ctx, { paths: link, style: 'chain', color: t.side, duration: 600 });
      if (ev.targets.length > 0) kit.lines(ctx, { style: 'scan', color: t.side, at: A(ctx) + 100, duration: 500 });
      kit.channel(ctx, [ev.actor, ev.partner], { ms: 300 });
      break;
    }
    default:
      // Interferencia: la línea defensor → pieza se corta justo donde se planta el actor.
      kit.lines(ctx, { style: 'chain', color: t.cool, duration: 520 });
      kit.pulse(ctx, ev.actor, { at: A(ctx) + 160, color: t.side, radius: 0.7, flash: 0.6 });
      kit.burst(ctx, ev.actor, { at: A(ctx) + 160, color: t.side, n: 10, kind: 'sparks' });
      kit.scare(ctx, ev.targets, { at: A(ctx) + 200, ms: 380 });
      break;
  }
  kit.announce(ctx);
};

// ── Material ────────────────────────────────────────────────────────────────────

const material: Recipe = (ctx) => {
  const t = kit.tones(ctx);
  const ev = ctx.tactic;
  const actor = actorOf(ctx);
  const gain = kit.capturedValue(ctx);
  switch (ev.id) {
    case 'pieza-colgada':
    case 'ganar-calidad': {
      const net = ev.id === 'ganar-calidad' ? gain - PIECE_VALUE[ctx.record.piece] : gain;
      kit.label(ctx, ev.targets[0] ?? actor, `+${Math.max(1, net)}`, { at: ctx.times.impact + 60, color: t.epic, size: 0.42, force: true, follow: false });
      kit.burst(ctx, ev.targets[0] ?? actor, { at: ctx.times.impact + 40, color: t.epic, n: 10 });
      kit.cheer(ctx, actor, { at: A(ctx) + 60, ms: 420 });
      break;
    }
    case 'cambio':
      kit.pulse(ctx, actor, { color: t.side, radius: 0.45, flash: 0 });
      break;
    case 'sacrificio':
    case 'sacrificio-dama':
      // La pieza entregada brilla; quienes pueden aceptarla, en el punto de mira.
      kit.pulse(ctx, actor, { color: t.epic, radius: ev.id === 'sacrificio-dama' ? 1.2 : 0.8, flash: 0.9 });
      kit.burst(ctx, actor, { at: A(ctx) + 60, color: t.epic, n: ev.id === 'sacrificio-dama' ? 14 : 8 });
      kit.reticles(ctx, ev.targets.slice(0, 3), { at: A(ctx) + 120, color: t.foe, size: 0.34 });
      kit.channel(ctx, actor, { at: A(ctx) + 40, ms: 500 });
      if (ev.id === 'sacrificio-dama') kit.reactSide(ctx, kit.sideOf(ctx), 'cheer', { near: actor, max: 4, except: [ctx.mover], at: A(ctx) + 300, ms: 700 });
      kit.punch(ctx, actor);
      break;
    case 'eliminar-defensor':
      kit.lines(ctx, { style: 'scan', color: t.danger, duration: 520 });
      kit.reticles(ctx, ev.targets, { at: A(ctx) + 100, color: t.danger });
      kit.scare(ctx, ev.targets, { at: A(ctx) + 140, ms: 400 });
      break;
    case 'pieza-atrapada':
      kit.lines(ctx, { style: 'beam', color: t.side, duration: 320 });
      kit.reticles(ctx, ev.targets, { at: A(ctx) + 60, color: t.danger, size: 0.5, duration: 800 });
      kit.scare(ctx, ev.targets, { at: A(ctx) + 100, ms: 480 });
      break;
    case 'sobrecarga': {
      // Del defensor sobrecargado a las dos piezas que no puede cubrir a la vez.
      const defender = ev.lines?.[0]?.from;
      kit.lines(ctx, { style: 'chain', color: t.danger, duration: 560, stagger: 120 });
      kit.pulse(ctx, defender, { at: A(ctx) + 120, color: t.danger, radius: 0.55 });
      kit.react(ctx, defender, 'hit', { at: A(ctx) + 120, ms: 300 });
      kit.scare(ctx, defender, { at: A(ctx) + 420, ms: 160 });
      break;
    }
    case 'desviacion':
      kit.lines(ctx, { style: 'chain', color: t.cool, duration: 700 });
      kit.reticles(ctx, ev.targets, { at: A(ctx) + 60, color: t.danger });
      kit.scare(ctx, ev.targets, { at: A(ctx) + 120, ms: 560 });
      kit.punch(ctx, ev.targets[0]);
      break;
    case 'atraccion':
      kit.lines(ctx, { style: 'beam', color: t.side, duration: 380 });
      kit.reticles(ctx, ev.targets, { at: A(ctx) + 60, color: t.danger, size: 0.5 });
      kit.scare(ctx, ev.targets, { at: A(ctx) + 120, ms: 560 });
      kit.punch(ctx, ev.targets[0]);
      break;
    default: {
      // Molino: el jaque descubierto que arrasa.
      kit.lines(ctx, { style: 'beam', color: t.epic, width: 0.14, duration: 460 });
      kit.pulse(ctx, ev.partner, { at: A(ctx) + 60, color: t.epic, radius: 0.9 });
      kit.burst(ctx, ev.partner, { at: A(ctx) + 80, color: t.epic, n: 12, kind: 'sparks' });
      kit.scare(ctx, ev.targets, { at: A(ctx) + 140, ms: 600 });
      kit.punch(ctx, ev.targets[0] ?? actor);
      break;
    }
  }
  kit.announce(ctx);
};

// ── Peones ──────────────────────────────────────────────────────────────────────

const peon: Recipe = (ctx) => {
  const t = kit.tones(ctx);
  const actor = actorOf(ctx);
  const goal = kit.promotionSquare(actor, kit.sideOf(ctx));
  if (ctx.tactic.id === 'peon-pasado') {
    // Vía libre: un escáner sutil hacia la última fila.
    if (goal !== actor) kit.lines(ctx, { paths: kit.paths(ctx, { ...ctx.tactic, lines: [{ from: actor, to: goal }] }), style: 'scan', color: t.side, duration: 480 });
  } else {
    kit.reticles(ctx, [goal], { at: A(ctx) + 60, color: t.epic, size: 0.36, duration: 650 });
    kit.pulse(ctx, goal, { at: A(ctx) + 60, color: t.epic, radius: 0.5, flash: 0 });
    kit.cheer(ctx, actor, { at: A(ctx) + 40, ms: 480 });
  }
  kit.announce(ctx);
};

// ── Estilo ──────────────────────────────────────────────────────────────────────

/** Casilla del borde en la dirección diagonal más larga desde `sq` (gran diagonal del fianchetto). */
function longDiagonalEnd(sq: Square): Square {
  let best = sq;
  let bestLen = 0;
  for (const [dx, dy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    let n = 0;
    while (squareAt(fileOf(sq) + dx * (n + 1), rankOf(sq) + dy * (n + 1))) n++;
    if (n > bestLen) {
      bestLen = n;
      best = squareAt(fileOf(sq) + dx * n, rankOf(sq) + dy * n)!;
    }
  }
  return best;
}

const estilo: Recipe = (ctx) => {
  const t = kit.tones(ctx);
  const actor = actorOf(ctx);
  if (ctx.tactic.id === 'fianchetto') {
    kit.lines(ctx, { paths: kit.paths(ctx, { ...ctx.tactic, lines: [{ from: actor, to: longDiagonalEnd(actor) }] }), style: 'scan', color: t.side, duration: 420 });
  } else if (ctx.tactic.id === 'columna-abierta') {
    kit.lines(ctx, { style: 'scan', color: t.side, duration: 420 });
  } else {
    // Torre en séptima: barre la fila y apunta a lo que encierra.
    kit.lines(ctx, { style: 'scan', color: t.side, duration: 420, stagger: 50 });
    kit.reticles(ctx, ctx.tactic.targets.slice(0, 2), { at: A(ctx) + 80, color: t.side, size: 0.3, duration: 420 });
  }
  kit.announce(ctx);
};

// ── Registro ────────────────────────────────────────────────────────────────────

const BY_CATEGORY: Record<TacticCategory, Recipe> = {
  especial,
  jaque,
  mate,
  ataque,
  linea,
  material,
  peon,
  final: ahogado,
  estilo,
};

/** La coreografía por defecto de un id (útil para que una propia la amplíe en vez de empezar de cero). */
export function defaultChoreography(id: TacticId): Choreography {
  const recipe = BY_CATEGORY[TACTIC_INFO[id].category];
  return { during: recipe };
}

/** Registra la coreografía por defecto de los 50 ids (capa 'default'). */
export function registerDefaults(): void {
  for (const id of TACTIC_IDS) registerDefaultChoreography(id, defaultChoreography(id));
}
