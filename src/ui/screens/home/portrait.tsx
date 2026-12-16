// Retrato animado de un personaje (canvas de src/stage) envuelto para Preact.
// Lo usan el inicio, la sala online y el primer uso.
import { useEffect, useRef } from "preact/hooks";
import { mountPortrait, type PortraitHandle } from "../../../stage";
import type { ClipName } from "../../../shared/characters";
import type { Color, PieceType } from "../../../shared/types";
import { equippedTheme, reducedMotion } from "../../services";

export interface PortraitRef {
  /** Lanza un clip de una vez (p. ej. 'cheer') y vuelve al de base. */
  burst(clip: ClipName, ms?: number): void;
}

export function Portrait(props: {
  piece: PieceType;
  color: Color;
  clip?: ClipName;
  size: number;
  class?: string;
  /** Recibe un control para lanzar clips puntuales. */
  onReady?: (ref: PortraitRef) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const handle = useRef<PortraitHandle | null>(null);
  const baseClip = props.clip ?? "idle";
  const theme = equippedTheme.value;
  const still = reducedMotion.value;

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let h: PortraitHandle | null = null;
    try {
      h = mountPortrait(el, {
        piece: props.piece,
        color: props.color,
        theme,
        clip: baseClip,
        size: props.size,
      });
      // Con menos movimiento: una pose quieta y reconocible.
      if (still)
        h.freeze(
          baseClip === "cheer" || baseClip === "attack" ? "ready" : baseClip,
          0.35,
        );
    } catch {
      // Si la arena no puede dibujar (navegador sin canvas), el hueco queda vacío sin romper la pantalla.
      h = null;
    }
    handle.current = h;
    let timer: ReturnType<typeof setTimeout> | undefined;
    props.onReady?.({
      burst(clip, ms = 1400) {
        if (!h || still) return;
        h.setClip(clip);
        clearTimeout(timer);
        timer = setTimeout(() => h?.setClip(baseClip), ms);
      },
    });
    return () => {
      clearTimeout(timer);
      h?.destroy();
      handle.current = null;
    };
    // El retrato se rehace si cambia lo que lo define.
  }, [props.piece, props.color, baseClip, props.size, theme, still]);

  return (
    <div
      ref={host}
      class={props.class}
      style={{ width: `${props.size}px`, height: `${props.size}px` }}
      aria-hidden="true"
    />
  );
}
