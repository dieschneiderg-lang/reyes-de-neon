// Servicios del entrenamiento: progreso de finales y repertorio de aperturas (reactivos), y utilidades
// compartidas por las pantallas (gancho de pruebas, reglas para el analizador, texto del repertorio).
import { signal } from '@preact/signals';
import type { MovePort } from '../../../analysis';
import { Rules } from '../../../core';
import { EndgameProgressStore, type EndgameProgressState } from '../../../training/endgames';
import { RepertoireStore, type RepertoireCheck, type RepertoireState } from '../../../training/openings';
import { START_FEN, uciToMove, type Color } from '../../../shared/types';

export const endgameStore = new EndgameProgressStore();
/** Progreso de finales: léelo con `endgameProgress.value`. */
export const endgameProgress = signal<EndgameProgressState>(endgameStore.get());
endgameStore.subscribe((s) => {
  endgameProgress.value = s;
});

export const repertoire = new RepertoireStore();
/** Repertorio reactivo: léelo con `repertoireState.value` (para repintar) y usa `repertoire` para consultar. */
export const repertoireState = signal<RepertoireState>(repertoire.get());
repertoire.subscribe((s) => {
  repertoireState.value = s;
});

/** Ganchos de pruebas: solo en desarrollo o con `?e2e=1`. */
export function hookEnabled(): boolean {
  if (import.meta.env.DEV) return true;
  try {
    return new URLSearchParams(window.location.search).get('e2e') === '1';
  } catch {
    return false;
  }
}

/** Reglas para el analizador (SAN y FEN de cada jugada). */
export const movePort: MovePort = (fen, uci) => {
  const move = uciToMove(uci);
  if (!move) return null;
  try {
    const rec = new Rules(fen).play(move);
    return rec ? { san: rec.san, fen: rec.fenAfter } : null;
  } catch {
    return null;
  }
};

/** «7.Cf3» / «7…Cf6»: SAN con número de jugada (media jugada `ply`, 0 = 1.ª de blancas). */
export function numberedSan(ply: number, san: string): string {
  const n = Math.floor(ply / 2) + 1;
  return ply % 2 === 0 ? `${n}.${san}` : `${n}…${san}`;
}

/** Jugadas UCI → texto «1.e4 c6 2.d4 d5». */
export function sanLine(moves: readonly string[]): string {
  const rules = new Rules();
  const out: string[] = [];
  for (let i = 0; i < moves.length; i++) {
    const m = uciToMove(moves[i]);
    const rec = m ? rules.play(m) : null;
    if (!rec) break;
    out.push(i % 2 === 0 ? `${Math.floor(i / 2) + 1}.${rec.san}` : rec.san);
  }
  return out.join(' ');
}

/** Frase sobre el repertorio para una comprobación ya hecha (null si no hay nada que contar). */
export function repertoireMessage(check: RepertoireCheck): string | null {
  const d = check.deviation;
  if (check.status === 'deviated' && d) {
    const played = numberedSan(d.ply, d.played);
    const expected = d.expected.map((san) => numberedSan(d.ply, san)).join(' o ');
    if (d.by === 'player') {
      return d.ply < 2
        ? `Te saliste de tu repertorio desde el principio con ${played} (tu repertorio dice ${expected}).`
        : `Seguiste tu repertorio hasta la jugada ${d.moveNumber - (d.ply % 2 === 0 ? 1 : 0)}; te saliste con ${played} (tu repertorio dice ${expected}).`;
    }
    return `Tu rival se salió de tu repertorio en la jugada ${d.moveNumber} con ${played} (tenías preparado ${expected}).`;
  }
  if (check.status === 'end-of-line') {
    return `Seguiste tu repertorio hasta el final de tu preparación (jugada ${Math.max(1, Math.ceil(check.followedPlies / 2))}).`;
  }
  if (check.status === 'in-book') return 'La partida terminó dentro de tu repertorio.';
  return null;
}

/**
 * Línea sobre el repertorio tras una partida: si el jugador tiene repertorio para su color, hasta dónde lo
 * siguió y quién se salió. null si no hay repertorio (o la partida no empezó en la posición inicial).
 */
export function repertoireNoteForGame(moves: readonly string[], myColor: Color, startFen?: string): string | null {
  if (moves.length === 0) return null;
  if (startFen && startFen.trim() !== START_FEN) return null;
  if (repertoire.lines(myColor).length === 0) return null;
  try {
    return repertoireMessage(repertoire.checkGame(myColor, moves));
  } catch (err) {
    console.warn('[training] no se pudo comparar con el repertorio', err);
    return null;
  }
}
