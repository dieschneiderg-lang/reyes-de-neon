// Retrato animado de un personaje (canvas propio de la arena) envuelto en un componente.
import { useEffect, useRef } from 'preact/hooks';
import type { ClipName } from '../../../shared/characters';
import type { BoardTheme } from '../../../shared/themes';
import type { Color, PieceType } from '../../../shared/types';
import { mountPortrait } from '../../../stage';

export function Portrait(props: { piece: PieceType; color: Color; size: number; theme: BoardTheme; clip?: ClipName; class?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let handle: ReturnType<typeof mountPortrait> | null = null;
    try {
      handle = mountPortrait(el, { piece: props.piece, color: props.color, theme: props.theme, clip: props.clip ?? 'idle', size: props.size });
    } catch (err) {
      // Sin retrato la interfaz sigue funcionando: los botones tienen su texto.
      console.error('[match] retrato no disponible', err);
    }
    return () => handle?.destroy();
  }, [props.piece, props.color, props.size, props.theme, props.clip]);
  return <div ref={ref} class={props.class} style={{ width: `${props.size}px`, height: `${props.size}px` }} aria-hidden="true" />;
}
