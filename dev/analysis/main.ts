/** Página de prueba manual del análisis: Analyzer con el Stockfish real y las reglas de core para la SAN. */
import { Analyzer, formatScore, MOVE_CLASS_LABEL, type MovePort } from '../../src/analysis';
import { Rules } from '../../src/core';
import { uciToMove } from '../../src/shared/types';

/** Puerto de reglas para el análisis: así lo cablearía la UI. */
const rules: MovePort = (fen, uci) => {
  const move = uciToMove(uci);
  if (!move) return null;
  const r = new Rules(fen);
  const rec = r.play(move);
  return rec ? { san: rec.san, fen: rec.fenAfter } : null;
};

declare global {
  interface Window {
    /** Ganchos para el script de Playwright (scripts/check-analysis.cjs). */
    devAnalysis: { analyzer: Analyzer; Analyzer: typeof Analyzer; rules: MovePort };
  }
}

const out = document.getElementById('out') as HTMLPreElement;
const movesInput = document.getElementById('moves') as HTMLInputElement;
const analyzer = new Analyzer({ rules });
window.devAnalysis = { analyzer, Analyzer, rules };

const log = (text: string): void => {
  out.textContent = text;
};
const moves = (): string[] => movesInput.value.trim().split(/\s+/).filter(Boolean);

document.getElementById('game')?.addEventListener('click', () => {
  log('analizando…');
  analyzer
    .analyzeGame({ moves: moves() }, { onProgress: (f) => log(`analizando… ${Math.round(f * 100)} %`) })
    .then((r) => {
      const rows = r.plies.map(
        (p) =>
          `${p.ply}. ${p.san.padEnd(7)} ${formatScore(p.evalAfter).padStart(6)}  ${MOVE_CLASS_LABEL[p.classification].padEnd(12)} pierde ${p.cpLoss} cp · mejor ${p.bestSan ?? '—'} (${p.pv.san.join(' ')})`,
      );
      log(`${rows.join('\n')}\n\nPrecisión: blancas ${r.accuracy.w} · negras ${r.accuracy.b} · ${Math.round(r.elapsedMs)} ms`);
    })
    .catch((e: Error) => log(`${e.name}: ${e.message}`));
});

document.getElementById('cancel')?.addEventListener('click', () => analyzer.cancel());

document.getElementById('watch')?.addEventListener('click', () => {
  const watch = analyzer.watchPosition(
    { moves: moves() },
    {
      multiPv: 3,
      movetimeMs: 3000,
      onUpdate: (u) =>
        log(`prof. ${u.depth}${u.terminal ? ` · ${u.terminal}` : ''}\n` + u.lines.map((l) => `${formatScore(l.score).padStart(6)}  ${l.pv.san.join(' ')}`).join('\n')),
    },
  );
  void watch.done.catch((e: Error) => log(`${e.name}: ${e.message}`));
});
