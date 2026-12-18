/**
 * Temas de la arena. El canvas no puede leer variables CSS con comodidad, así que los
 * colores del tablero y de los dos bandos viven aquí, como datos.
 *
 * Regla de legibilidad (es ajedrez): en TODOS los temas el bando 'w' es el CLARO
 * (relleno luminoso) y el bando 'b' es el OSCURO (relleno oscuro con contorno de neón).
 */
import type { Color } from './types';

export interface SidePalette {
  /** Relleno principal del cuerpo. */
  body: string;
  /** Sombra / segundo tono del cuerpo. */
  bodyDark: string;
  /** Armadura y metal de las armas. */
  metal: string;
  /** Neón del bando: energía de las armas, visores, ribetes. */
  accent: string;
  /** Color del halo (normalmente el mismo neón, algo más saturado). */
  glow: string;
  /** Ojos / visor. */
  eye: string;
  /** Contorno oscuro que separa al personaje del tablero. */
  outline: string;
}

export interface BoardTheme {
  id: BoardThemeId;
  name: string;
  board: {
    light: string;
    dark: string;
    /** Línea fina entre casillas. */
    edge: string;
    /** Marco de neón del tablero. */
    frame: string;
    /** Letras y números de coordenadas. */
    coord: string;
  };
  sides: Record<Color, SidePalette>;
  fx: {
    lastMove: string;
    select: string;
    hint: string;
    premove: string;
    check: string;
  };
}

export const BOARD_THEME_IDS = ['neon', 'plasma', 'circuito', 'solar', 'glaciar', 'trono'] as const;
export type BoardThemeId = (typeof BOARD_THEME_IDS)[number];

const FX_DEFAULT = {
  lastMove: '#ffc93d',
  select: '#b8ff3d',
  hint: '#b8ff3d',
  premove: '#8b5cff',
  check: '#ff3b5c',
};

export const BOARD_THEMES: Record<BoardThemeId, BoardTheme> = {
  neon: {
    id: 'neon',
    name: 'Neón',
    board: { light: '#1d2760', dark: '#0e1437', edge: 'rgba(46,230,255,0.10)', frame: '#2ee6ff', coord: '#6f7fc4' },
    sides: {
      w: { body: '#eafcff', bodyDark: '#9fdcec', metal: '#c9f4ff', accent: '#2ee6ff', glow: '#2ee6ff', eye: '#0b2a3a', outline: '#062a38' },
      b: { body: '#2a1040', bodyDark: '#160622', metal: '#4a1c66', accent: '#ff3dbb', glow: '#ff3dbb', eye: '#ffd1f1', outline: '#0b0314' },
    },
    fx: FX_DEFAULT,
  },
  plasma: {
    id: 'plasma',
    name: 'Plasma',
    board: { light: '#3a1d6e', dark: '#1c0c3d', edge: 'rgba(190,120,255,0.12)', frame: '#b06bff', coord: '#9a7fd6' },
    sides: {
      w: { body: '#fff1e0', bodyDark: '#f2c79a', metal: '#ffe2bf', accent: '#ff9a3d', glow: '#ff8a3d', eye: '#3a1a05', outline: '#3a1a05' },
      b: { body: '#1e0f4a', bodyDark: '#0f0628', metal: '#34207a', accent: '#a47bff', glow: '#8b5cff', eye: '#e7dcff', outline: '#070216' },
    },
    fx: FX_DEFAULT,
  },
  circuito: {
    id: 'circuito',
    name: 'Circuito',
    board: { light: '#123f33', dark: '#07211b', edge: 'rgba(120,255,170,0.12)', frame: '#4dff9a', coord: '#5fae8a' },
    sides: {
      w: { body: '#f0ffe6', bodyDark: '#b6e89a', metal: '#dcffc4', accent: '#b8ff3d', glow: '#9dff3d', eye: '#12300a', outline: '#12300a' },
      b: { body: '#0d2b2b', bodyDark: '#051616', metal: '#174444', accent: '#3dffe0', glow: '#2ee6c8', eye: '#d6fff8', outline: '#020c0c' },
    },
    fx: { ...FX_DEFAULT, select: '#ffe45c', hint: '#ffe45c' },
  },
  solar: {
    id: 'solar',
    name: 'Solar',
    board: { light: '#5a3a1a', dark: '#2b1708', edge: 'rgba(255,200,90,0.14)', frame: '#ffb03d', coord: '#c99a5a' },
    sides: {
      w: { body: '#fff8dc', bodyDark: '#f2d68a', metal: '#ffeab0', accent: '#ffc93d', glow: '#ffb81f', eye: '#3a2600', outline: '#3a2600' },
      b: { body: '#3a0f14', bodyDark: '#1c0508', metal: '#5c1a22', accent: '#ff5a3d', glow: '#ff4a2e', eye: '#ffd9d1', outline: '#120203' },
    },
    fx: { ...FX_DEFAULT, lastMove: '#ff8a3d' },
  },
  glaciar: {
    id: 'glaciar',
    name: 'Glaciar',
    board: { light: '#2a5a78', dark: '#123248', edge: 'rgba(200,240,255,0.14)', frame: '#bfefff', coord: '#86b8d0' },
    sides: {
      w: { body: '#ffffff', bodyDark: '#cfe9f5', metal: '#e8f8ff', accent: '#8fe9ff', glow: '#7fdcff', eye: '#0d3348', outline: '#0d3348' },
      b: { body: '#0f2440', bodyDark: '#06111f', metal: '#1b3a66', accent: '#5a9bff', glow: '#3d84ff', eye: '#d6e6ff', outline: '#020812' },
    },
    fx: FX_DEFAULT,
  },
  trono: {
    id: 'trono',
    name: 'Trono',
    board: { light: '#3a3320', dark: '#16130a', edge: 'rgba(255,210,90,0.16)', frame: '#ffd24a', coord: '#a8935a' },
    sides: {
      w: { body: '#fff6cf', bodyDark: '#e8c766', metal: '#ffe89a', accent: '#ffd24a', glow: '#ffc01f', eye: '#2e2200', outline: '#2e2200' },
      b: { body: '#17131f', bodyDark: '#08060c', metal: '#2c2440', accent: '#ff3b5c', glow: '#ff2a4d', eye: '#ffd6dd', outline: '#020104' },
    },
    fx: { ...FX_DEFAULT, select: '#ffffff', hint: '#ffffff' },
  },
};

export const DEFAULT_BOARD_THEME: BoardThemeId = 'neon';

export function boardTheme(id: string | undefined | null): BoardTheme {
  return BOARD_THEMES[(id as BoardThemeId) ?? DEFAULT_BOARD_THEME] ?? BOARD_THEMES[DEFAULT_BOARD_THEME];
}

// ── Tablero clásico (modo «Clásico»: 2D plano, para entrenar como en un torneo) ──────────────────

/** Paleta sobria del tablero clásico: dos tonos de buen contraste y marcas discretas. */
export interface ClassicPalette {
  id: ClassicPaletteId;
  name: string;
  light: string;
  dark: string;
  /** Color de las coordenadas escritas SOBRE una casilla clara (y al revés). */
  coordOnLight: string;
  coordOnDark: string;
  /** Fondo del lienzo fuera del tablero (si el hueco no es cuadrado). */
  background: string;
  /** Última jugada y casilla seleccionada (con alfa: se superponen a la casilla). */
  lastMove: string;
  selected: string;
  /** Puntos de jugadas legales y aros de captura. */
  dest: string;
  /** Casilla bajo la pieza arrastrada. */
  hover: string;
  premove: string;
  /** Resplandor rojo del rey en jaque (centro → borde). */
  checkInner: string;
  checkOuter: string;
}

export const CLASSIC_PALETTE_IDS = ['madera', 'pizarra'] as const;
export type ClassicPaletteId = (typeof CLASSIC_PALETTE_IDS)[number];

export const CLASSIC_PALETTES: Record<ClassicPaletteId, ClassicPalette> = {
  // Marrón y crema: el tablero de club de toda la vida.
  madera: {
    id: 'madera',
    name: 'Madera',
    light: '#f0d9b5',
    dark: '#b58863',
    coordOnLight: '#946f51',
    coordOnDark: '#f0d9b5',
    background: '#161512',
    lastMove: 'rgba(205,210,106,0.62)',
    selected: 'rgba(20,85,30,0.5)',
    dest: 'rgba(20,85,30,0.5)',
    hover: 'rgba(20,85,30,0.3)',
    premove: 'rgba(20,30,85,0.45)',
    checkInner: 'rgba(255,0,0,1)',
    checkOuter: 'rgba(169,0,0,0)',
  },
  // Azul pizarra y gris claro: menos cálido, igual de legible.
  pizarra: {
    id: 'pizarra',
    name: 'Pizarra',
    light: '#dee3e6',
    dark: '#8ca2ad',
    coordOnLight: '#788a94',
    coordOnDark: '#dee3e6',
    background: '#161512',
    lastMove: 'rgba(155,199,0,0.41)',
    selected: 'rgba(20,85,30,0.5)',
    dest: 'rgba(20,85,30,0.5)',
    hover: 'rgba(20,85,30,0.3)',
    premove: 'rgba(20,30,85,0.45)',
    checkInner: 'rgba(255,0,0,1)',
    checkOuter: 'rgba(169,0,0,0)',
  },
};

export const DEFAULT_CLASSIC_PALETTE: ClassicPaletteId = 'madera';

/** Flechas del tablero clásico (análisis): mejor jugada, jugada propia, líneas alternativas. */
export type ArrowTone = 'best' | 'played' | 'alt';

/** Colores de las flechas (con alfa: se ve la pieza de debajo). Iguales en todas las paletas. */
export const CLASSIC_ARROW_COLORS: Readonly<Record<ArrowTone, string>> = Object.freeze({
  best: 'rgba(21,120,27,0.82)',
  played: 'rgba(200,60,40,0.78)',
  alt: 'rgba(0,48,136,0.7)',
});
