/**
 * Utilidades puras del HUD de partida: formato de relojes, textos de resultado y calidad de conexión.
 * Sin DOM: se prueban en Node.
 */
import type { Color, EndReason, GameResult, PieceType } from '../../shared/types';
import { PIECE_VALUE } from '../../shared/types';

export type Outcome = 'win' | 'loss' | 'draw';

/** Reloj visible: «m:ss»; por debajo de 10 s, segundos con décimas («9.4»). Nunca negativo. */
export function formatClock(ms: number): string {
  const t = Number.isFinite(ms) && ms > 0 ? ms : 0;
  if (t < 10_000) return (Math.floor(t / 100) / 10).toFixed(1);
  const total = Math.floor(t / 1000);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

/** Resultado visto por `me`. */
export function outcomeFor(result: GameResult, me: Color): Outcome {
  if (result.winner === null) return 'draw';
  return result.winner === me ? 'win' : 'loss';
}

export const OUTCOME_TITLES: Record<Outcome, string> = {
  win: '¡Victoria!',
  loss: 'Derrota',
  draw: 'Tablas',
};

/** Motivo del final en claro, desde el punto de vista del jugador local. */
export function reasonText(reason: EndReason, outcome: Outcome): string {
  const win = outcome === 'win';
  switch (reason) {
    case 'checkmate':
      return win ? 'Por jaque mate. ¡Rey tumbado!' : 'Por jaque mate. Tu rey cayó.';
    case 'timeout':
      return win ? 'Por tiempo: a tu rival se le acabó el reloj.' : 'Por tiempo: se te acabó el reloj.';
    case 'timeout-insufficient':
      return 'Se acabó un reloj, pero no quedaba material para dar mate.';
    case 'resign':
      return win ? 'Por rendición: tu rival tiró la toalla.' : 'Por rendición: te rendiste.';
    case 'abandon':
      return win ? 'Por abandono: tu rival se fue de la arena.' : 'Por abandono: saliste de la partida.';
    case 'stalemate':
      return 'Ahogado: el rey no está en jaque, pero no puede moverse.';
    case 'insufficient':
      return 'Sin material suficiente para dar mate.';
    case 'threefold':
      return 'Por triple repetición de la posición.';
    case 'fifty-move':
      return 'Por la regla de las 50 jugadas sin capturas ni peones.';
    case 'agreement':
      return 'De mutuo acuerdo.';
  }
}

export type LinkQuality = 'good' | 'fair' | 'bad' | 'unknown';

/** Calidad del enlace a partir de la ida y vuelta (ms). */
export function linkQuality(rttMs: number | null): LinkQuality {
  if (rttMs === null || !Number.isFinite(rttMs)) return 'unknown';
  if (rttMs < 180) return 'good';
  if (rttMs < 450) return 'fair';
  return 'bad';
}

/** Ventaja material de `color` en peones (0 si no va por delante). `material` = blancas − negras. */
export function materialLead(material: number, color: Color): number {
  const lead = color === 'w' ? material : -material;
  return lead > 0 ? lead : 0;
}

const CAPTURE_ORDER: Record<PieceType, number> = { q: 0, r: 1, b: 2, n: 3, p: 4, k: 5 };

/** Piezas capturadas agrupadas por tipo, de más a menos valiosa: [['q', 1], ['p', 3]]. */
export function groupCaptured(pieces: readonly PieceType[]): Array<[PieceType, number]> {
  const counts = new Map<PieceType, number>();
  for (const p of pieces) counts.set(p, (counts.get(p) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => CAPTURE_ORDER[a[0]] - CAPTURE_ORDER[b[0]] || PIECE_VALUE[b[0]] - PIECE_VALUE[a[0]]);
}
