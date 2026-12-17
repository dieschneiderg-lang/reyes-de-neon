/**
 * Catálogo de temas de los ejercicios de práctica, en español.
 *
 * Los ids son los de la base de ejercicios de Lichess (CC0) tal cual vienen en `public/puzzles/*.json`.
 * Cada tema lleva su nombre, una línea de descripción, su grupo y, cuando existe, la táctica
 * equivalente del juego (`TacticId`), para enlazar con el Libro de tácticas.
 */
import type { TacticId } from '../shared/tactics';

export const PUZZLE_THEME_IDS = [
  // Tácticas
  'fork',
  'pin',
  'skewer',
  'discoveredAttack',
  'discoveredCheck',
  'doubleCheck',
  'xRayAttack',
  'deflection',
  'attraction',
  'clearance',
  'interference',
  'intermezzo',
  'capturingDefender',
  'hangingPiece',
  'trappedPiece',
  'sacrifice',
  'quietMove',
  'defensiveMove',
  'zugzwang',
  // Peones y jugadas especiales
  'promotion',
  'underPromotion',
  'advancedPawn',
  'enPassant',
  'castling',
  // Ataque al rey
  'exposedKing',
  'kingsideAttack',
  'queensideAttack',
  'attackingF2F7',
  // Mates
  'mateIn1',
  'mateIn2',
  'mateIn3',
  'mateIn4',
  'mateIn5',
  // Patrones de mate
  'backRankMate',
  'smotheredMate',
  'anastasiaMate',
  'arabianMate',
  'bodenMate',
  'doubleBishopMate',
  'dovetailMate',
  'hookMate',
  'epauletteMate',
  'operaMate',
  'pillsburysMate',
  'morphysMate',
  'blindSwineMate',
  'cornerMate',
  'killBoxMate',
  'triangleMate',
  'vukovicMate',
  'balestraMate',
  'swallowstailMate',
  // Finales
  'pawnEndgame',
  'rookEndgame',
  'bishopEndgame',
  'knightEndgame',
  'queenEndgame',
  'queenRookEndgame',
] as const;

export type PuzzleThemeId = (typeof PUZZLE_THEME_IDS)[number];

export type PuzzleThemeGroup = 'tacticas' | 'peones' | 'ataque' | 'mates' | 'patrones' | 'finales';

export const THEME_GROUPS: ReadonlyArray<{ id: PuzzleThemeGroup; name: string }> = [
  { id: 'tacticas', name: 'Tácticas' },
  { id: 'mates', name: 'Mates' },
  { id: 'patrones', name: 'Patrones de mate' },
  { id: 'ataque', name: 'Ataque' },
  { id: 'peones', name: 'Peones y jugadas especiales' },
  { id: 'finales', name: 'Finales' },
];

export interface PuzzleThemeInfo {
  id: PuzzleThemeId;
  name: string;
  description: string;
  group: PuzzleThemeGroup;
  /** Táctica equivalente del juego (Libro de tácticas), si la hay. */
  tactic?: TacticId;
}

function t(id: PuzzleThemeId, group: PuzzleThemeGroup, name: string, description: string, tactic?: TacticId): PuzzleThemeInfo {
  return tactic ? { id, group, name, description, tactic } : { id, group, name, description };
}

const LIST: PuzzleThemeInfo[] = [
  t('fork', 'tacticas', 'Tenedor', 'Una pieza ataca a dos o más a la vez.', 'tenedor'),
  t('pin', 'tacticas', 'Clavada', 'Una pieza no puede moverse sin dejar algo más valioso a tiro.', 'clavada-absoluta'),
  t('skewer', 'tacticas', 'Pincho', 'Atacas una pieza valiosa y, al apartarse, cae la de detrás.', 'pincho'),
  t('discoveredAttack', 'tacticas', 'Ataque descubierto', 'Apartas una pieza y destapas el ataque de otra.', 'ataque-descubierto'),
  t('discoveredCheck', 'tacticas', 'Jaque descubierto', 'Al mover una pieza, otra da jaque desde atrás.', 'jaque-descubierto'),
  t('doubleCheck', 'tacticas', 'Jaque doble', 'Dos piezas dan jaque a la vez: el rey tiene que moverse.', 'jaque-doble'),
  t('xRayAttack', 'tacticas', 'Rayos X', 'Una pieza ataca o defiende a través de otra.', 'rayos-x'),
  t('deflection', 'tacticas', 'Desviación', 'Obligas a un defensor a abandonar su puesto.', 'desviacion'),
  t('attraction', 'tacticas', 'Atracción', 'Atraes una pieza rival a una casilla fatal.', 'atraccion'),
  t('clearance', 'tacticas', 'Despeje', 'Liberas una casilla o una línea para otra pieza.'),
  t('interference', 'tacticas', 'Interferencia', 'Te interpones y cortas la defensa rival.', 'interferencia'),
  t('intermezzo', 'tacticas', 'Jugada intermedia', 'Antes de lo esperado, metes una jugada que cambia todo.'),
  t('capturingDefender', 'tacticas', 'Eliminar al defensor', 'Capturas la pieza que lo sostenía todo.', 'eliminar-defensor'),
  t('hangingPiece', 'tacticas', 'Pieza colgada', 'Una pieza sin defensa espera que la cojas.', 'pieza-colgada'),
  t('trappedPiece', 'tacticas', 'Pieza atrapada', 'Una pieza sin escapatoria: cázala.', 'pieza-atrapada'),
  t('sacrifice', 'tacticas', 'Sacrificio', 'Entregas material para ganar algo mejor.', 'sacrificio'),
  t('quietMove', 'tacticas', 'Jugada tranquila', 'Sin jaque ni captura, pero decisiva.'),
  t('defensiveMove', 'tacticas', 'Jugada defensiva', 'La única que salva la posición.'),
  t('zugzwang', 'tacticas', 'Zugzwang', 'El rival está obligado a mover… y cualquier jugada le hunde.'),
  t('promotion', 'peones', 'Coronación', 'Lleva el peón hasta el final y corónalo.', 'coronacion'),
  t('underPromotion', 'peones', 'Subpromoción', 'Coronar a dama no es lo mejor: elige otra pieza.', 'subpromocion'),
  t('advancedPawn', 'peones', 'Peón avanzado', 'Un peón a punto de coronar decide la partida.', 'peon-pasado'),
  t('enPassant', 'peones', 'Captura al paso', 'La regla especial del peón entra en juego.', 'al-paso'),
  t('castling', 'peones', 'Enroque', 'El enroque es la jugada clave.'),
  t('exposedKing', 'ataque', 'Rey expuesto', 'Un rey sin escudo de peones: a por él.'),
  t('kingsideAttack', 'ataque', 'Ataque en el flanco de rey', 'Asalto al rey enrocado corto.'),
  t('queensideAttack', 'ataque', 'Ataque en el flanco de dama', 'Asalto al rey enrocado largo.'),
  t('attackingF2F7', 'ataque', 'Ataque a f2/f7', 'El punto débil junto al rey sin enrocar.'),
  t('mateIn1', 'mates', 'Mate en 1', 'Encuentra el jaque mate de una jugada.', 'mate'),
  t('mateIn2', 'mates', 'Mate en 2', 'Mate forzado en dos jugadas.', 'mate'),
  t('mateIn3', 'mates', 'Mate en 3', 'Mate forzado en tres jugadas.', 'mate'),
  t('mateIn4', 'mates', 'Mate en 4', 'Mate forzado en cuatro jugadas.', 'mate'),
  t('mateIn5', 'mates', 'Mate en 5 o más', 'Una larga combinación que termina en mate.', 'mate'),
  t('backRankMate', 'patrones', 'Mate del pasillo', 'El rey, encerrado por sus peones en la última fila.', 'mate-pasillo'),
  t('smotheredMate', 'patrones', 'Mate de la coz', 'El caballo da mate a un rey ahogado por sus piezas.', 'mate-coz'),
  t('anastasiaMate', 'patrones', 'Mate de Anastasia', 'Caballo y torre (o dama) atrapan al rey en el borde.'),
  t('arabianMate', 'patrones', 'Mate árabe', 'Torre y caballo acorralan al rey en la esquina.'),
  t('bodenMate', 'patrones', 'Mate de Boden', 'Dos alfiles en diagonales cruzadas.'),
  t('doubleBishopMate', 'patrones', 'Mate de los dos alfiles', 'La pareja de alfiles cierra todas las salidas.'),
  t('dovetailMate', 'patrones', 'Mate de la cola de golondrina', 'La dama, pegada al rey, con sus propias piezas tapando la huida.'),
  t('hookMate', 'patrones', 'Mate del gancho', 'Torre, caballo y peón enganchan al rey.'),
  t('epauletteMate', 'patrones', 'Mate de las charreteras', 'Dos piezas propias flanquean al rey y lo condenan.', 'mate-charreteras'),
  t('operaMate', 'patrones', 'Mate de la ópera', 'Torre y alfil, como Morphy en la ópera de París.'),
  t('pillsburysMate', 'patrones', 'Mate de Pillsbury', 'Torre y alfil contra el rey enrocado.'),
  t('morphysMate', 'patrones', 'Mate de Morphy', 'El alfil da mate al rey en la esquina con apoyo de la torre.'),
  t('blindSwineMate', 'patrones', 'Mate de los cerdos ciegos', 'Dos torres devorando la séptima fila.'),
  t('cornerMate', 'patrones', 'Mate en la esquina', 'Rey arrinconado, sin casillas libres.'),
  t('killBoxMate', 'patrones', 'Mate de la caja', 'Torre y dama forman una caja de la que no se sale.'),
  t('triangleMate', 'patrones', 'Mate del triángulo', 'Dama y torre forman un triángulo letal.'),
  t('vukovicMate', 'patrones', 'Mate de Vuković', 'Torre y caballo, con apoyo, en el borde del tablero.'),
  t('balestraMate', 'patrones', 'Mate de la ballesta', 'Alfil y dama disparan juntos.'),
  t('swallowstailMate', 'patrones', 'Mate de la cola de milano', 'La dama da mate y las piezas propias cierran el paso.'),
  t('pawnEndgame', 'finales', 'Final de peones', 'Solo reyes y peones: cada tiempo cuenta.'),
  t('rookEndgame', 'finales', 'Final de torres', 'El final más frecuente de todos.'),
  t('bishopEndgame', 'finales', 'Final de alfiles', 'Alfiles y peones, con mucha geometría.'),
  t('knightEndgame', 'finales', 'Final de caballos', 'Saltos precisos para ganar el final.'),
  t('queenEndgame', 'finales', 'Final de damas', 'Damas sueltas por el tablero: precisión total.'),
  t('queenRookEndgame', 'finales', 'Final de dama y torre', 'Piezas pesadas buscando al rey.'),
];

export const PUZZLE_THEMES: Readonly<Record<PuzzleThemeId, PuzzleThemeInfo>> = Object.freeze(
  Object.fromEntries(LIST.map((i) => [i.id, Object.freeze(i)])) as Record<PuzzleThemeId, PuzzleThemeInfo>,
);

const THEME_SET: ReadonlySet<string> = new Set(PUZZLE_THEME_IDS);

export function isPuzzleThemeId(x: unknown): x is PuzzleThemeId {
  return typeof x === 'string' && THEME_SET.has(x);
}

/** Temas agrupados en el orden de `THEME_GROUPS`. */
export function themesByGroup(): Array<{ id: PuzzleThemeGroup; name: string; themes: PuzzleThemeInfo[] }> {
  return THEME_GROUPS.map((g) => ({ ...g, themes: PUZZLE_THEME_IDS.map((id) => PUZZLE_THEMES[id]).filter((i) => i.group === g.id) }));
}
