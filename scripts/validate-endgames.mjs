#!/usr/bin/env node
/**
 * Valida el catálogo de finales (src/training/endgames/catalog.ts) con Stockfish 19 en Node.
 *
 * Comprueba en cada entrada:
 *   - id único y campos básicos; FEN legal (chess.js) y sin el bando que no mueve en jaque; partida no terminada;
 *   - que mueve el jugador (turno del FEN = `side`);
 *   - evaluación a profundidad fija (por defecto 26) acorde con el objetivo, desde el punto de vista del jugador:
 *       «gana»   ⇒ mate a favor o ≥ +WIN_CP centipeones;
 *       «tablas» ⇒ |eval| ≤ DRAW_CP y sin mate en contra;
 *   - si hay `keyMove`: es legal (SAN) y tras jugarla la evaluación sigue cumpliendo el objetivo.
 *
 *   Excepción documentada (teoría exacta, sin tablas de finales a mano): Stockfish sin tablebases evalúa algunos
 *   finales teóricamente resueltos con números moderados. Se aceptan además:
 *     - «gana» con material de mate garantizado contra rey solo (D, T, dos alfiles de distinto color, A+C) o
 *       D contra T, si la evaluación es ≥ +KNOWN_WIN_CP y no hay mate en contra;
 *     - «tablas» de alfil del color equivocado: peones solo de una columna de torre, alfil que no controla la
 *       casilla de coronación y rey defensor en esa casilla o pegado a ella (ya en la posición o al final de
 *       la línea principal del motor).
 *   El informe marca estas entradas con «(teoría)».
 *
 * Requisitos: Stockfish desempaquetado fuera del repo (ver scripts/sf-node.mjs). Node ≥ 22.18 (carga .ts).
 * Uso: node scripts/validate-endgames.mjs [--depth 26] [--only id1,id2] [--json salida.json]
 * Sale con código 1 si alguna entrada falla.
 */
import { writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Chess } from 'chess.js';
import { createPool, scoreOf } from './sf-node.mjs';

const WIN_CP = 300;
const DRAW_CP = 100;
const KNOWN_WIN_CP = 100;

function squareColor(sq) {
  return (sq.charCodeAt(0) - 97 + Number(sq[1]) - 1) % 2; // 0 = oscura (a1), 1 = clara
}

function material(chess) {
  const m = { w: [], b: [] };
  for (const row of chess.board()) for (const c of row) if (c && c.type !== 'k') m[c.color].push(c);
  return m;
}

/** ¿Victoria teórica conocida para `side` por material (sin peones)? */
function knownWin(chess, side) {
  const m = material(chess);
  const own = m[side];
  const opp = m[opposite(side)];
  const types = own.map((p) => p.type).sort().join('');
  if (opp.length === 0) {
    if (types === 'q' || types === 'r') return true;
    if (types === 'bn') return true;
    if (types === 'bb') return squareColor(own[0].square) !== squareColor(own[1].square);
  }
  if (types === 'q' && opp.length === 1 && opp[0].type === 'r') return true;
  return false;
}

/** ¿Tablas teóricas de alfil del color equivocado con el rey defensor en la esquina? */
function wrongBishopDraw(chess, defender) {
  const m = material(chess);
  if (m[defender].length) return false;
  const att = m[opposite(defender)];
  const bishops = att.filter((p) => p.type === 'b');
  const pawns = att.filter((p) => p.type === 'p');
  if (bishops.length !== 1 || pawns.length === 0 || bishops.length + pawns.length !== att.length) return false;
  const file = pawns[0].square[0];
  if ((file !== 'a' && file !== 'h') || pawns.some((p) => p.square[0] !== file)) return false;
  const promo = file + (defender === 'b' ? '8' : '1');
  if (squareColor(promo) === squareColor(bishops[0].square)) return false;
  const k = chess.findPiece({ type: 'k', color: defender })[0];
  return Math.max(Math.abs(k.charCodeAt(0) - promo.charCodeAt(0)), Math.abs(Number(k[1]) - Number(promo[1]))) <= 1;
}

const args = process.argv.slice(2);
const arg = (name, def) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : def;
};
const depth = Number(arg('--depth', '26'));
const only = arg('--only', '')?.split(',').filter(Boolean) ?? [];
const jsonOut = arg('--json', '');

const here = dirname(fileURLToPath(import.meta.url));
const { ENDGAME_CATALOG } = await import(pathToFileURL(join(here, '..', 'src', 'training', 'endgames', 'catalog.ts')).href);

function opposite(c) {
  return c === 'w' ? 'b' : 'w';
}

/** Problemas sin motor. */
function staticCheck(e) {
  const errs = [];
  let chess;
  try {
    chess = new Chess(e.fen);
  } catch (err) {
    return { errs: [`FEN ilegal: ${err.message}`], chess: null };
  }
  const turn = chess.turn();
  const kings = chess.findPiece({ type: 'k', color: opposite(turn) });
  if (kings.length !== 1 || chess.findPiece({ type: 'k', color: turn }).length !== 1) errs.push('falta un rey o sobra');
  else if (chess.isAttacked(kings[0], turn)) errs.push('el bando que no mueve está en jaque');
  if (turn !== e.side) errs.push(`turno ${turn} ≠ bando del jugador ${e.side}`);
  if (chess.isGameOver()) errs.push('la partida ya está terminada');
  if (!['gana', 'tablas'].includes(e.goal)) errs.push(`objetivo raro ${e.goal}`);
  if (!(e.difficulty >= 1 && e.difficulty <= 5)) errs.push('dificultad fuera de 1–5');
  if (!e.title || !e.idea || !e.hint) errs.push('falta texto');
  return { errs, chess };
}

function meets(goal, score) {
  if (goal === 'gana') return score >= WIN_CP;
  return Math.abs(score) <= DRAW_CP;
}

/**
 * Cumple el objetivo por regla teórica (ver cabecera). Para el alfil equivocado vale también que la línea
 * principal del motor (pv) llegue a esa posición de tablas teóricas.
 */
function meetsByTheory(goal, score, chess, side, pv = []) {
  if (score <= -90000) return false; // mate en contra: nunca
  if (goal === 'gana') return knownWin(chess, side) && score >= KNOWN_WIN_CP;
  if (wrongBishopDraw(chess, side)) return true;
  const c = new Chess(chess.fen());
  for (const uci of pv) {
    try {
      c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    } catch {
      return false;
    }
    if (wrongBishopDraw(c, side)) return true;
  }
  return false;
}

function fmt(r, sign = 1) {
  if (r.mate !== null) return `#${sign * r.mate}`;
  return `${((sign * (r.cp ?? 0)) / 100).toFixed(2)}`;
}

const entries = ENDGAME_CATALOG.filter((e) => only.length === 0 || only.includes(e.id));
const ids = new Set();
const dupes = new Set();
for (const e of ENDGAME_CATALOG) {
  if (ids.has(e.id)) dupes.add(e.id);
  ids.add(e.id);
}

const pool = await createPool(4, 128);
const t0 = Date.now();
const results = await Promise.all(
  entries.map(async (e) => {
    const { errs, chess } = staticCheck(e);
    if (dupes.has(e.id)) errs.push('id repetido');
    const out = { id: e.id, goal: e.goal, ok: false, errs, eval: null, best: null, key: null, theory: false };
    if (!chess || errs.length) return out;
    const r = await pool.analyse(e.fen, { depth });
    const s = scoreOf(r);
    out.eval = fmt(r);
    out.best = r.best;
    if (!meets(e.goal, s)) {
      if (meetsByTheory(e.goal, s, chess, e.side, r.pv)) out.theory = true;
      else errs.push(`evaluación ${out.eval} no cuadra con «${e.goal}»`);
    }
    if (e.keyMove) {
      const c = new Chess(e.fen);
      let m = null;
      try {
        m = c.move(e.keyMove);
      } catch {
        errs.push(`jugada clave ilegal: ${e.keyMove}`);
      }
      if (m) {
        if (c.isCheckmate()) out.key = 'mate';
        else if (c.isGameOver()) {
          out.key = 'fin';
          if (e.goal === 'gana') errs.push('la jugada clave termina en tablas');
        } else {
          const rk = await pool.analyse(c.fen(), { depth });
          const sk = -scoreOf(rk);
          out.key = fmt(rk, -1);
          if (!meets(e.goal, sk) && !meetsByTheory(e.goal, sk, c, e.side, rk.pv)) errs.push(`tras ${e.keyMove} la evaluación es ${out.key}`);
        }
      }
    }
    out.ok = errs.length === 0;
    return out;
  }),
);
pool.close();

let pass = 0;
for (const r of results) {
  if (r.ok) pass++;
  const tag = r.ok ? 'OK  ' : 'FALLA';
  console.log(`${tag} ${r.id.padEnd(28)} ${r.goal.padEnd(6)} eval=${String(r.eval).padEnd(8)}${r.theory ? '(teoría)' : ''} best=${r.best ?? '-'}${r.key ? ` clave=${r.key}` : ''}${r.errs.length ? '  ← ' + r.errs.join('; ') : ''}`);
}
console.log(`\n${results.filter((r) => r.theory).length} aceptadas por regla teórica.`);
console.log(`${pass}/${results.length} pasan (profundidad ${depth}, ${((Date.now() - t0) / 1000).toFixed(0)} s).`);
if (jsonOut) writeFileSync(jsonOut, JSON.stringify(results, null, 1));
process.exit(pass === results.length ? 0 : 1);
