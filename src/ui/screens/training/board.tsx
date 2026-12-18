// Tablero de estudio (siempre clásico, sin decorado) para finales y aperturas, y su selector de coronación.
import type { RefObject } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { Rules } from '../../../core';
import { Stage } from '../../../stage';
import type { Color, MoveInput, PromotionPiece, Square } from '../../../shared/types';
import { audio, classicPalette, equippedTheme, reducedMotion, toast } from '../../services';
import { PromotionPicker } from '../match/overlays';

export const NO_INTERACTION = { color: null, legalMovesFrom: () => [] as MoveInput[], premoveFor: null };

/**
 * Crea la arena en modo clásico dentro de `ref` y la destruye al salir. `onMove` recibe cada intento de
 * jugada (se lee siempre la última versión, así que puede cerrar sobre estado fresco).
 */
export function useStudyStage(ref: RefObject<HTMLDivElement | null>, orientation: Color, onMove: (from: Square, to: Square) => void): Stage | null {
  const [stage, setStage] = useState<Stage | null>(null);
  const handler = useRef(onMove);
  handler.current = onMove;
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let s: Stage;
    try {
      s = new Stage({
        container: el,
        orientation,
        audio,
        reducedMotion: reducedMotion.value,
        // Estudio serio: siempre el tablero clásico.
        boardStyle: 'classic',
        classicPalette: classicPalette.value,
      });
    } catch (err) {
      console.error('[training] no se pudo crear el tablero', err);
      toast('Tu navegador no puede dibujar el tablero. Prueba con otro.', 'bad', 5000);
      return;
    }
    s.setInteraction(NO_INTERACTION);
    const off = s.events.on('moveIntent', ({ from, to }) => handler.current(from, to));
    setStage(s);
    return () => {
      off();
      s.destroy();
      setStage(null);
    };
  }, []);
  const palette = classicPalette.value;
  useEffect(() => stage?.setClassicPalette(palette), [stage, palette]);
  useEffect(() => stage?.setOrientation(orientation), [stage, orientation]);
  return stage;
}

/** Selector de pieza al coronar, sobre el tablero de estudio. */
export function StudyPromotion(props: { stage: Stage | null; host: RefObject<HTMLDivElement | null>; to: Square; color: Color; onPick: (p: PromotionPiece | null) => void }) {
  if (!props.stage) return null;
  return (
    <PromotionPicker
      rect={props.stage.squareRect(props.to)}
      arenaHeight={props.host.current?.clientHeight ?? 400}
      color={props.color}
      theme={equippedTheme.value}
      classic
      onPick={props.onPick}
    />
  );
}

/** Todas las jugadas legales en UCI a partir de una función «legales desde casilla» (para los ganchos de pruebas). */
export function allLegalUcis(from: (sq: Square) => MoveInput[]): string[] {
  const out: string[] = [];
  for (const f of 'abcdefgh') for (const r of '12345678') for (const m of from(`${f}${r}` as Square)) out.push(m.from + m.to + (m.promotion ?? ''));
  return [...new Set(out)];
}

/** Casilla del rey en jaque de una posición (o null). */
export function checkSquare(fen: string): Square | null {
  try {
    const r = new Rules(fen);
    return r.inCheck() ? r.kingSquare(r.turn()) : null;
  } catch {
    return null;
  }
}
