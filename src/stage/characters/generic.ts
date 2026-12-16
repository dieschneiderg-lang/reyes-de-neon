/**
 * Clips GENÉRICOS para los rigs provisionales (caballo, alfil, torre, dama y rey).
 *
 * Resuelven los 12 clips del contrato moviendo solo los huesos de la convención
 * (root, body, head, eye, weapon), así que sirven para cualquier rig que los tenga. Cuando un
 * personaje reciba su rig definitivo, traerá sus propios clips a medida (como Chispa en pawn.ts)
 * y dejará de usar este archivo.
 */
import type { AttackStyle, ClipName, TravelStyle } from '../../shared/characters';
import type { ClipDef, Key } from '../rig/types';

export interface GenericClipOptions {
  attack: AttackStyle;
  travel: TravelStyle;
  /** Huesos que tiene el rig: las pistas de los que falten se descartan. */
  bones: readonly string[];
  /** 1 = normal; > 1 más pesado (gestos algo más lentos y contenidos). */
  heft?: number;
}

function moveClip(travel: TravelStyle): ClipDef {
  switch (travel) {
    case 'leap':
      // Se agazapa, se estira al despegar y se aplasta al caer. El arco lo pone la coreografía.
      return {
        duration: 260,
        loop: true,
        breath: 0,
        tracks: {
          root: [
            { t: 0, sy: 0.8, sx: 1.15, rot: 0 },
            { t: 0.22, sy: 1.2, sx: 0.88, rot: 9, ease: 'outQuad' },
            { t: 0.55, sy: 1.06, sx: 0.96, rot: 0, ease: 'inOutSine' },
            { t: 0.84, sy: 1.14, sx: 0.9, rot: -7, ease: 'inQuad' },
            { t: 0.94, sy: 0.78, sx: 1.18, rot: 0, ease: 'outQuad' },
            { t: 1, sy: 0.8, sx: 1.15, rot: 0 },
          ],
          head: [
            { t: 0, rot: 6 },
            { t: 0.4, rot: -8, ease: 'outQuad' },
            { t: 0.94, rot: 8, ease: 'inQuad' },
            { t: 1, rot: 6 },
          ],
        },
        events: [{ t: 0.9, name: 'land' }],
      };
    case 'glide':
      // Flota inclinado hacia delante.
      return {
        duration: 300,
        loop: true,
        tracks: {
          root: [
            { t: 0, rot: 8, y: -4 },
            { t: 0.5, rot: 11, y: -6, ease: 'inOutSine' },
            { t: 1, rot: 8, y: -4, ease: 'inOutSine' },
          ],
          head: [{ t: 0, rot: -4 }],
          body: [{ t: 0, sy: 1.04 }],
        },
      };
    case 'roll':
      // Avance pesado: se bambolea a un lado y a otro.
      return {
        duration: 260,
        loop: true,
        breath: 0,
        tracks: {
          root: [
            { t: 0, rot: -3, y: 0, sx: 1.03 },
            { t: 0.25, rot: 0, y: -2.5, ease: 'outQuad' },
            { t: 0.5, rot: 3, y: 0, ease: 'inQuad' },
            { t: 0.75, rot: 0, y: -2.5, ease: 'outQuad' },
            { t: 1, rot: -3, y: 0, ease: 'inQuad' },
          ],
          head: [
            { t: 0, y: 1 },
            { t: 0.25, y: -1 },
            { t: 0.5, y: 1 },
            { t: 0.75, y: -1 },
            { t: 1, y: 1 },
          ],
        },
        events: [
          { t: 0.5, name: 'step' },
          { t: 1, name: 'step' },
        ],
      };
    case 'dash':
      // Esprint: muy inclinada y estirada.
      return {
        duration: 220,
        loop: true,
        breath: 0,
        tracks: {
          root: [
            { t: 0, rot: 15, sx: 1.1, sy: 0.93, y: -2 },
            { t: 0.5, rot: 18, sx: 1.13, sy: 0.91, y: -3, ease: 'inOutSine' },
            { t: 1, rot: 15, sx: 1.1, sy: 0.93, y: -2, ease: 'inOutSine' },
          ],
          head: [{ t: 0, rot: -8 }],
          weapon: [{ t: 0, rot: -20 }],
        },
      };
    case 'stride':
      // Paso solemne: dos pisadas.
      return {
        duration: 260,
        loop: true,
        breath: 0,
        tracks: {
          root: [
            { t: 0, y: 0, rot: -2 },
            { t: 0.25, y: -4, rot: 0, ease: 'outQuad' },
            { t: 0.5, y: 0, rot: 2, ease: 'inQuad' },
            { t: 0.75, y: -4, rot: 0, ease: 'outQuad' },
            { t: 1, y: 0, rot: -2, ease: 'inQuad' },
          ],
          head: [
            { t: 0, y: 1.5 },
            { t: 0.25, y: -1 },
            { t: 0.5, y: 1.5 },
            { t: 0.75, y: -1 },
            { t: 1, y: 1.5 },
          ],
        },
        events: [
          { t: 0.5, name: 'step' },
          { t: 1, name: 'step' },
        ],
      };
    case 'march':
    default:
      // Saltito corto.
      return {
        duration: 220,
        loop: true,
        breath: 0,
        tracks: {
          root: [
            { t: 0, y: 0, sy: 0.9, sx: 1.08 },
            { t: 0.48, y: -14, sy: 1.08, sx: 0.94, rot: 6, ease: 'outQuad' },
            { t: 0.84, y: 0, sy: 1.04, sx: 0.97, rot: 3, ease: 'inQuad' },
            { t: 0.93, y: 0, sy: 0.86, sx: 1.1, rot: 0, ease: 'outQuad' },
            { t: 1, y: 0, sy: 0.9, sx: 1.08 },
          ],
        },
        events: [{ t: 0.85, name: 'step' }],
      };
  }
}

function attackClip(style: AttackStyle, heft: number): ClipDef {
  if (style === 'ranged') {
    // Carga (se encoge), dispara (se estira) y el retroceso lo echa hacia atrás.
    return {
      duration: 320 * heft,
      breath: 0,
      look: 0.2,
      blink: false,
      tracks: {
        root: [
          { t: 0, x: 0, rot: 0, sx: 1, sy: 1 },
          { t: 0.32, x: 3, rot: 4, sx: 1.07, sy: 0.92, ease: 'outCubic' },
          { t: 0.42, x: 5, rot: 6, sx: 0.95, sy: 1.08, ease: 'inCubic' },
          { t: 0.54, x: -10, rot: -10, sx: 1.04, sy: 0.97, ease: 'outCubic' },
          { t: 1, x: 0, rot: 0, sx: 1, sy: 1, ease: 'outBack' },
        ],
        head: [
          { t: 0, rot: 0 },
          { t: 0.32, rot: 5, ease: 'outCubic' },
          { t: 0.54, rot: -9, ease: 'outCubic' },
          { t: 1, rot: 0, ease: 'inOutQuad' },
        ],
        weapon: [
          { t: 0, rot: 0, s: 1 },
          { t: 0.32, rot: -10, s: 1.12, ease: 'outCubic' },
          { t: 0.42, rot: 8, s: 1.35, ease: 'inCubic' },
          { t: 1, rot: 0, s: 1, ease: 'outBack' },
        ],
        eye: [
          { t: 0, sy: 1 },
          { t: 0.32, sy: 0.55, ease: 'outCubic' },
          { t: 0.42, sy: 1.3 },
          { t: 1, sy: 1, ease: 'outQuad' },
        ],
      },
      events: [
        { t: 0.42, name: 'fire' },
        { t: 0.42, name: 'hit' },
      ],
    };
  }
  // Cuerpo a cuerpo: se recoge, embiste y vuelve.
  return {
    duration: 300 * heft,
    breath: 0,
    look: 0.2,
    blink: false,
    tracks: {
      root: [
        { t: 0, x: 0, rot: 0, sx: 1, sy: 1 },
        { t: 0.3, x: -8, rot: -12, sx: 1.05, sy: 0.93, ease: 'outCubic' },
        { t: 0.46, x: 20, rot: 16, sx: 1.12, sy: 0.92, ease: 'inCubic' },
        { t: 0.6, x: 16, rot: 9, sx: 1.03, sy: 0.98, ease: 'outQuad' },
        { t: 1, x: 0, rot: 0, sx: 1, sy: 1, ease: 'inOutCubic' },
      ],
      head: [
        { t: 0, rot: 0 },
        { t: 0.3, rot: -7, ease: 'outCubic' },
        { t: 0.46, rot: 10, ease: 'inCubic' },
        { t: 1, rot: 0, ease: 'inOutCubic' },
      ],
      weapon: [
        { t: 0, rot: 0, s: 1 },
        { t: 0.3, rot: -32, s: 1, ease: 'outCubic' },
        { t: 0.46, rot: 42, s: 1.25, ease: 'inCubic' },
        { t: 1, rot: 0, s: 1, ease: 'outBack' },
      ],
      eye: [
        { t: 0, sy: 1 },
        { t: 0.3, sy: 0.6, ease: 'outCubic' },
        { t: 0.46, sy: 1.25 },
        { t: 1, sy: 1, ease: 'outQuad' },
      ],
    },
    events: [
      { t: 0.31, name: 'swing' },
      { t: 0.46, name: 'hit' },
    ],
  };
}

/** Los 12 clips del contrato, resueltos de forma genérica. */
export function genericClips(opts: GenericClipOptions): Record<ClipName, ClipDef> {
  const heft = opts.heft ?? 1;
  const clips: Record<ClipName, ClipDef> = {
    idle: {
      duration: 2600 * heft,
      loop: true,
      tracks: {
        head: [
          { t: 0, rot: -1.5 },
          { t: 0.5, rot: 1.5, ease: 'inOutSine' },
          { t: 1, rot: -1.5, ease: 'inOutSine' },
        ],
        weapon: [
          { t: 0, rot: -2 },
          { t: 0.5, rot: 2, ease: 'inOutSine' },
          { t: 1, rot: -2, ease: 'inOutSine' },
        ],
      },
    },
    ready: {
      duration: 640 * heft,
      loop: true,
      tracks: {
        root: [
          { t: 0, y: 0, sy: 0.96, sx: 1.03 },
          { t: 0.25, y: -3, sy: 1.02, sx: 0.99, ease: 'outQuad' },
          { t: 0.5, y: 0, sy: 0.96, sx: 1.03, ease: 'inQuad' },
          { t: 0.75, y: -3, sy: 1.02, sx: 0.99, ease: 'outQuad' },
          { t: 1, y: 0, sy: 0.96, sx: 1.03, ease: 'inQuad' },
        ],
        body: [{ t: 0, rot: 4 }],
        head: [{ t: 0, rot: 4, x: 1.5 }],
        weapon: [{ t: 0, rot: 14 }],
        eye: [{ t: 0, sy: 0.75 }],
      },
    },
    move: moveClip(opts.travel),
    attack: attackClip(opts.attack, heft),
    cast: {
      duration: 900,
      loop: true,
      look: 0.3,
      tracks: {
        root: [
          { t: 0, y: 0 },
          { t: 0.5, y: -3, ease: 'inOutSine' },
          { t: 1, y: 0, ease: 'inOutSine' },
        ],
        body: [
          { t: 0, sy: 1 },
          { t: 0.5, sy: 1.04, ease: 'inOutSine' },
          { t: 1, sy: 1, ease: 'inOutSine' },
        ],
        head: [{ t: 0, rot: -5 }],
        weapon: [
          { t: 0, rot: -10, s: 1 },
          { t: 0.5, rot: -10, s: 1.2, ease: 'outQuad' },
          { t: 1, rot: -10, s: 1, ease: 'inQuad' },
        ],
        eye: [{ t: 0, sy: 0.78 }],
      },
    },
    hit: {
      duration: 300,
      breath: 0,
      look: 0,
      blink: false,
      tracks: {
        root: [
          { t: 0, x: 0, rot: 0, sx: 1, sy: 1 },
          { t: 0.16, x: -9, rot: -13, sx: 0.9, sy: 1.1, ease: 'outCubic' },
          { t: 0.5, x: -3, rot: 5, sx: 1.05, sy: 0.96, ease: 'inOutQuad' },
          { t: 1, x: 0, rot: 0, sx: 1, sy: 1, ease: 'inOutQuad' },
        ],
        head: [
          { t: 0, rot: 0 },
          { t: 0.16, rot: -13, ease: 'outCubic' },
          { t: 0.5, rot: 6, ease: 'inOutQuad' },
          { t: 1, rot: 0, ease: 'inOutQuad' },
        ],
        eye: [
          { t: 0, sy: 1 },
          { t: 0.1, sy: 0.28, ease: 'outCubic' },
          { t: 0.65, sy: 0.28 },
          { t: 1, sy: 1, ease: 'outQuad' },
        ],
      },
    },
    die: {
      duration: 460,
      hold: true,
      breath: 0,
      look: 0,
      blink: false,
      tracks: {
        root: [
          { t: 0, sx: 1, sy: 1, rot: 0, y: 0, alpha: 1 },
          { t: 0.14, sx: 0.86, sy: 1.2, y: -4, ease: 'outCubic' },
          { t: 0.34, sx: 1.36, sy: 0.7, y: 0, rot: -4, alpha: 1, ease: 'inQuad' },
          { t: 0.62, sx: 0.1, sy: 0.1, y: -22, rot: -30, alpha: 0, ease: 'outQuad' },
          { t: 1, sx: 0.1, sy: 0.1, alpha: 0 },
        ],
        eye: [
          { t: 0, sy: 1 },
          { t: 0.12, sy: 0.2 },
        ],
      },
      events: [
        { t: 0.34, name: 'pop' },
        { t: 1, name: 'gone' },
      ],
    },
    cheer: {
      duration: 720 * heft,
      breath: 0,
      tracks: {
        root: [
          { t: 0, y: 0, sx: 1, sy: 1 },
          { t: 0.12, y: 0, sx: 1.12, sy: 0.84, ease: 'outQuad' },
          { t: 0.38, y: -22, sx: 0.93, sy: 1.1, ease: 'outQuad' },
          { t: 0.6, y: 0, sx: 0.97, sy: 1.04, ease: 'inQuad' },
          { t: 0.68, y: 0, sx: 1.1, sy: 0.86, ease: 'outQuad' },
          { t: 0.85, y: -7, sx: 0.98, sy: 1.03, ease: 'outQuad' },
          { t: 0.95, y: 0, sx: 1.04, sy: 0.95, ease: 'inQuad' },
          { t: 1, y: 0, sx: 1, sy: 1 },
        ],
        head: [
          { t: 0, rot: 0 },
          { t: 0.38, rot: -9, ease: 'outQuad' },
          { t: 0.68, rot: 3, ease: 'inQuad' },
          { t: 1, rot: 0 },
        ],
        weapon: [
          { t: 0, rot: 0 },
          { t: 0.38, rot: -36, ease: 'outBack' },
          { t: 0.68, rot: -10 },
          { t: 0.85, rot: -30 },
          { t: 1, rot: 0 },
        ],
      },
      events: [
        { t: 0.62, name: 'step' },
        { t: 0.95, name: 'step' },
      ],
    },
    scared: {
      duration: 440,
      loop: true,
      breath: 0.4,
      tracks: {
        root: [
          { t: 0, x: -1.3, rot: -4, sy: 0.93, sx: 1.04 },
          { t: 0.125, x: 1.3 },
          { t: 0.25, x: -1.3 },
          { t: 0.375, x: 1.3 },
          { t: 0.5, x: -1.3 },
          { t: 0.625, x: 1.3 },
          { t: 0.75, x: -1.3 },
          { t: 0.875, x: 1.3 },
          { t: 1, x: -1.3 },
        ],
        head: [{ t: 0, y: 3, rot: -5 }],
        eye: [{ t: 0, sy: 1.3, sx: 1.2 }],
        weapon: [{ t: 0, rot: 18 }],
      },
    },
    pinned: {
      duration: 820,
      loop: true,
      breath: 0.3,
      look: 0.3,
      tracks: {
        root: [
          { t: 0, rot: -5, sy: 1, sx: 1 },
          { t: 0.2, rot: 5, sy: 1.06, sx: 0.96, ease: 'outQuad' },
          { t: 0.3, rot: 4, sy: 0.96, sx: 1.03, ease: 'outBack' },
          { t: 0.5, rot: -6, sy: 1.06, sx: 0.96, ease: 'outQuad' },
          { t: 0.6, rot: -5, sy: 0.96, sx: 1.03, ease: 'outBack' },
          { t: 1, rot: -5, sy: 1, sx: 1, ease: 'inOutQuad' },
        ],
        head: [
          { t: 0, rot: 6 },
          { t: 0.2, rot: -8, ease: 'outQuad' },
          { t: 0.5, rot: 9, ease: 'outQuad' },
          { t: 1, rot: 6, ease: 'inOutQuad' },
        ],
        eye: [{ t: 0, sy: 0.45, sx: 1.12 }],
      },
    },
    sad: {
      duration: 2600,
      loop: true,
      breath: 0.5,
      look: 0.15,
      tracks: {
        root: [
          { t: 0, sy: 0.95, sx: 1.03 },
          { t: 0.45, sy: 0.98, sx: 1.01, ease: 'inOutSine' },
          { t: 0.62, sy: 0.93, sx: 1.04, ease: 'inOutSine' },
          { t: 1, sy: 0.95, sx: 1.03, ease: 'inOutSine' },
        ],
        body: [{ t: 0, rot: 4 }],
        head: [
          { t: 0, rot: 14, y: 4 },
          { t: 0.62, rot: 17, y: 5, ease: 'inOutSine' },
          { t: 1, rot: 14, y: 4, ease: 'inOutSine' },
        ],
        eye: [{ t: 0, sy: 0.48, y: 1.5 }],
        weapon: [{ t: 0, rot: 26 }],
      },
    },
    spawn: {
      duration: 460,
      breath: 0,
      blink: false,
      tracks: {
        root: [
          { t: 0, y: -62, s: 0.25, alpha: 0 },
          { t: 0.12, alpha: 1 },
          { t: 0.36, y: 0, sx: 0.9, sy: 1.16, ease: 'inQuad' },
          { t: 0.5, y: 0, sx: 1.24, sy: 0.74, ease: 'outQuad' },
          { t: 0.72, y: -5, sx: 0.94, sy: 1.1, ease: 'outQuad' },
          { t: 0.88, y: 0, sx: 1.03, sy: 0.96, ease: 'inQuad' },
          { t: 1, y: 0, sx: 1, sy: 1, ease: 'outQuad' },
        ],
        eye: [
          { t: 0, sy: 0.1 },
          { t: 0.55, sy: 0.1 },
          { t: 0.72, sy: 1.3, ease: 'outBack' },
          { t: 1, sy: 1, ease: 'inOutQuad' },
        ],
      },
      events: [
        { t: 0, name: 'pop' },
        { t: 0.37, name: 'land' },
      ],
    },
  };

  // Descarta las pistas de los huesos que este rig no tiene.
  const has = new Set<string>(['root', ...opts.bones]);
  for (const name of Object.keys(clips) as ClipName[]) {
    const tracks: Record<string, Key[]> = {};
    for (const bone of Object.keys(clips[name].tracks)) {
      if (has.has(bone)) tracks[bone] = clips[name].tracks[bone];
    }
    clips[name] = { ...clips[name], tracks };
  }
  return clips;
}
