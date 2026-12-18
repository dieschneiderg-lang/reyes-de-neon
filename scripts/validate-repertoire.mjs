#!/usr/bin/env node
/**
 * Valida el repertorio predefinido (src/training/openings/presets.ts) con Stockfish 19 en Node:
 *   - todas las jugadas legales (chess.js);
 *   - ninguna jugada del bando del repertorio pierde más de MAX_LOSS cp respecto a la mejor del motor;
 *   - coherencia: en una misma posición el repertorio no pide dos jugadas distintas;
 *   - informa (sin fallar) de jugadas del rival muy flojas (> 150 cp), por si la línea no es realista.
 *
 * Requisitos: Stockfish desempaquetado fuera del repo (ver scripts/sf-node.mjs). Node ≥ 22.18 (carga .ts).
 * Uso: node scripts/validate-repertoire.mjs [--depth 20] [--only «parte del nombre»]
 */
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Chess } from 'chess.js';
import { createPool, scoreOf } from './sf-node.mjs';

const MAX_LOSS = 60;
const args = process.argv.slice(2);
const depth = Number(args[args.indexOf('--depth') + 1] || 20) || 20;
const here = dirname(fileURLToPath(import.meta.url));
const onlyArg = args.indexOf('--only') >= 0 ? args[args.indexOf('--only') + 1] : '';
const { PRESET_LINES: ALL_LINES } = await import(pathToFileURL(join(here, '..', 'src', 'training', 'openings', 'presets.ts')).href);

// --only «texto»: solo las líneas cuyo nombre lo contenga (la coherencia se comprueba solo entre ellas: haz una pasada completa al final).
const PRESET_LINES = onlyArg ? ALL_LINES.filter((l) => l.name.includes(onlyArg)) : ALL_LINES;
const pool = await createPool(4, 128);
const cache = new Map();
/** Puntuación (cp, desde el que mueve) de una posición. */
function evalFen(fen) {
  if (!cache.has(fen)) cache.set(fen, pool.analyse(fen, { depth }).then((r) => ({ s: scoreOf(r), best: r.best })));
  return cache.get(fen);
}

const expectedAt = new Map(); // epd → { san, line }
const problems = [];
const t0 = Date.now();
let plies = 0;

const reports = await Promise.all(
  PRESET_LINES.map(async (line) => {
    const chess = new Chess();
    const sans = line.san.trim().split(/\s+/);
    const steps = [];
    for (const san of sans) {
      const fen = chess.fen();
      let m;
      try {
        m = chess.move(san);
      } catch {
        return { line, error: `jugada ilegal «${san}» tras ${steps.length} medias jugadas` };
      }
      steps.push({ fen, after: chess.fen(), san: m.san, uci: m.from + m.to + (m.promotion ?? ''), mine: m.color === line.color });
    }
    plies += steps.length;
    const out = [];
    for (const st of steps) {
      const before = await evalFen(st.fen);
      let loss = 0;
      if (before.best !== st.uci) {
        const after = await evalFen(st.after);
        loss = before.s - -after.s;
      }
      out.push({ ...st, loss, best: before.best });
    }
    return { line, steps: out };
  }),
);
pool.close();

let bad = 0;
for (const r of reports) {
  const tag = `${r.line.color === 'w' ? 'Blancas' : 'Negras'} · ${r.line.name}`;
  if (r.error) {
    bad++;
    console.log(`FALLA ${tag}: ${r.error}`);
    continue;
  }
  const mine = r.steps.filter((s) => s.mine);
  const worst = mine.reduce((a, s) => Math.max(a, s.loss), 0);
  const errs = mine.filter((s) => s.loss > MAX_LOSS).map((s) => `${s.san} (−${s.loss} cp; motor: ${s.best})`);
  const weakOpp = r.steps.filter((s) => !s.mine && s.loss > 150).map((s) => `${s.san} (−${s.loss})`);
  for (const s of mine) {
    const epd = s.fen.split(' ').slice(0, 4).join(' ');
    const prev = expectedAt.get(epd);
    if (prev && prev.san !== s.san) errs.push(`incoherente: aquí «${prev.line}» juega ${prev.san} y esta línea ${s.san}`);
    else expectedAt.set(epd, { san: s.san, line: r.line.name });
  }
  if (errs.length) bad++;
  console.log(
    `${errs.length ? 'FALLA' : 'OK   '} ${tag.padEnd(52)} ${String(Math.ceil(r.steps.length / 2)).padStart(2)} jug. peor=${worst}cp` +
      (errs.length ? `  ← ${errs.join('; ')}` : '') +
      (weakOpp.length ? `  [rival flojo: ${weakOpp.join(', ')}]` : ''),
  );
}
console.log(`\n${PRESET_LINES.length - bad}/${PRESET_LINES.length} líneas OK (${plies} medias jugadas, profundidad ${depth}, ${((Date.now() - t0) / 1000).toFixed(0)} s).`);
process.exit(bad ? 1 : 0);
