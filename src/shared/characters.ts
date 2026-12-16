/**
 * El escuadrón: un personaje original por cada pieza. Los dos bandos comparten plantilla
 * (mismo diseño, distinta paleta). Estos datos los usan la arena (stage) y la galería (ui).
 *
 * Regla de oro del diseño: cada personaje conserva la SILUETA de su pieza de ajedrez
 * (la bola del peón, la cabeza de caballo, la mitra con corte del alfil, las almenas de la
 * torre, la corona de puntas de la dama, la cruz del rey). Primero se lee la pieza; luego, el personaje.
 */
import type { PieceType } from './types';

/** Cómo ataca: 'melee' llega y golpea; 'ranged' dispara desde lejos y luego ocupa la casilla. */
export type AttackStyle = 'melee' | 'ranged';
/** Cómo muere la víctima según el arma que la alcanza. */
export type DeathStyle = 'slash' | 'pierce' | 'zap' | 'blast' | 'whip' | 'crush';
/** Cómo se desplaza por el tablero. */
export type TravelStyle = 'march' | 'leap' | 'glide' | 'roll' | 'dash' | 'stride';

export interface CharacterInfo {
  piece: PieceType;
  /** Nombre propio del personaje. */
  name: string;
  /** Rol en una palabra. */
  role: string;
  weapon: string;
  /** Presentación de una o dos frases para la galería. */
  blurb: string;
  attack: AttackStyle;
  /** Estilo de muerte que provoca en sus víctimas. */
  kills: DeathStyle;
  travel: TravelStyle;
}

export const CHARACTERS: Record<PieceType, CharacterInfo> = {
  p: {
    piece: 'p',
    name: 'Chispa',
    role: 'Recluta',
    weapon: 'Daga de plasma y escudo',
    blurb: 'Pequeño, cabezón y con más valor que sentido común. Avanza a saltitos y sueña con llegar al otro lado para convertirse en leyenda.',
    attack: 'melee',
    kills: 'slash',
    travel: 'march',
  },
  n: {
    piece: 'n',
    name: 'Galope',
    role: 'Lancero',
    weapon: 'Lanza de justa voltaica',
    blurb: 'Mitad corcel mecánico, mitad jinete. No conoce el camino recto: salta por encima de todos y cae con la lanza por delante.',
    attack: 'melee',
    kills: 'pierce',
    travel: 'leap',
  },
  b: {
    piece: 'b',
    name: 'Vidente',
    role: 'Tirador',
    weapon: 'Báculo láser y visor de rayos X',
    blurb: 'Flota en diagonal sin tocar el suelo. Su único ojo ve a través de las piezas y su báculo dispara antes de que lo veas venir.',
    attack: 'ranged',
    kills: 'zap',
    travel: 'glide',
  },
  r: {
    piece: 'r',
    name: 'Bastión',
    role: 'Artillería',
    weapon: 'Cañón de pecho',
    blurb: 'Una fortaleza con piernas cortas y muy mal genio. Lento en arrancar, imparable en línea recta. Cuando dispara, tiembla la arena.',
    attack: 'ranged',
    kills: 'blast',
    travel: 'roll',
  },
  q: {
    piece: 'q',
    name: 'Centella',
    role: 'Duelista',
    weapon: 'Látigo de plasma',
    blurb: 'La más rápida y la más letal del escuadrón. Cruza el tablero en un parpadeo y donde restalla su látigo no queda nada.',
    attack: 'melee',
    kills: 'whip',
    travel: 'dash',
  },
  k: {
    piece: 'k',
    name: 'Monarca',
    role: 'Soberano',
    weapon: 'Mandoble real',
    blurb: 'Grande, solemne y de paso corto. Todo el escuadrón pelea por él. Si cae, se acabó; por eso casi nunca desenvaina… casi.',
    attack: 'melee',
    kills: 'crush',
    travel: 'stride',
  },
};

/**
 * Clips de animación que TODOS los personajes implementan (contrato entre los rigs y las coreografías).
 *  idle    reposo en bucle (respira, parpadea)
 *  ready   seleccionado por el jugador: en guardia
 *  move    ciclo de desplazamiento (el avance por el tablero lo pone la coreografía)
 *  attack  golpe o disparo con su arma (emite el evento 'hit' en el fotograma de impacto)
 *  cast    apunta/canaliza: se usa en rayos X, clavadas, baterías y demás tácticas de línea
 *  hit     encaja un golpe o una amenaza: respingo
 *  die     muerte (emite 'gone' cuando ya puede desaparecer)
 *  cheer   celebra
 *  scared  asustado: en jaque, atacado, atrapado
 *  pinned  forcejea inmovilizado
 *  sad     derrota
 *  spawn   aparece (inicio de partida, coronación)
 */
export const CLIP_NAMES = ['idle', 'ready', 'move', 'attack', 'cast', 'hit', 'die', 'cheer', 'scared', 'pinned', 'sad', 'spawn'] as const;
export type ClipName = (typeof CLIP_NAMES)[number];
