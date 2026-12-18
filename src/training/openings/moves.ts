/**
 * Utilidades de jugadas para las aperturas, sobre las reglas del juego (src/core): SAN ↔ UCI, EPD y
 * reproducción de listas. Sin chess.js directo (solo core lo conoce).
 */
import { Rules } from '../../core';
import { START_FEN, uciToMove, type MoveInput, type MoveRecord } from '../../shared/types';

/** Identidad de una posición: colocación, turno, enroques y al paso (los cuatro primeros campos del FEN). */
export function epdOf(fen: string): string {
  return fen.split(' ', 4).join(' ');
}

const UCI_RE = /^[a-h][1-8][a-h][1-8][qrbn]?$/;

function cleanSan(san: string): string {
  return san
    .replace(/[+#!?]/g, '')
    .replace(/^0-0-0$/, 'O-O-O')
    .replace(/^0-0$/, 'O-O')
    .trim();
}

/** Busca una jugada en SAN (o UCI) entre las legales. null si no es legal. */
export function parseMove(rules: Rules, text: string): MoveInput | null {
  const t = text.trim();
  if (UCI_RE.test(t)) {
    const m = uciToMove(t);
    return m && rules.isLegal(m) ? m : null;
  }
  const want = cleanSan(t);
  if (!want) return null;
  for (const m of rules.legalMoves()) {
    const rec = rules.clone().play(m);
    if (rec && cleanSan(rec.san) === want) return m;
  }
  // Tolerante, como chess.js: desambiguación de más («Nge7» cuando solo un caballo puede ir) o «e8Q» sin «=».
  const sm = /^([NBRQK])?([a-h])?([1-8])?x?([a-h][1-8])=?([QRBNqrbn])?$/.exec(want);
  if (!sm) return null;
  const [, piece, fromFile, fromRank, to, promo] = sm;
  const type = (piece ?? 'P').toLowerCase();
  const found = rules.legalMoves().filter(
    (m) =>
      m.to === to &&
      rules.pieceAt(m.from)?.type === type &&
      (!fromFile || m.from[0] === fromFile) &&
      (!fromRank || m.from[1] === fromRank) &&
      (m.promotion ?? '') === (promo ?? '').toLowerCase(),
  );
  return found.length === 1 ? found[0] : null;
}

/**
 * Tokeniza una lista de jugadas escrita por una persona: admite números de jugada («1.», «1…», «12...»),
 * comas y resultados finales. Devuelve los tokens de jugada.
 */
export function tokenizeMoves(text: string): string[] {
  return text
    .replace(/\{[^}]*\}/g, ' ')
    .replace(/\d+\s*\.(\.\.)?|…/g, ' ')
    .replace(/[,;]/g, ' ')
    .split(/\s+/)
    .filter((t) => t && !/^(1-0|0-1|1\/2-1\/2|\*)$/.test(t));
}

export interface ReplayResult {
  ok: boolean;
  /** Jugadas aplicadas (registros completos con SAN, UCI y FEN). */
  records: MoveRecord[];
  /** Índice del primer token que no se pudo jugar (si !ok). */
  failedAt?: number;
  failedToken?: string;
}

/** Reproduce una lista (SAN o UCI mezclados) desde `startFen`. */
export function replay(tokens: readonly string[], startFen: string = START_FEN): ReplayResult {
  const rules = new Rules(startFen);
  const records: MoveRecord[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const m = parseMove(rules, tokens[i]);
    const rec = m ? rules.play(m) : null;
    if (!rec) return { ok: false, records, failedAt: i, failedToken: tokens[i] };
    records.push(rec);
  }
  return { ok: true, records };
}

/** SAN de una jugada UCI en `fen` (o la UCI tal cual si no es legal). */
export function sanOf(fen: string, uci: string): string {
  const rules = new Rules(fen);
  const m = uciToMove(uci);
  return (m && rules.play(m)?.san) || uci;
}

