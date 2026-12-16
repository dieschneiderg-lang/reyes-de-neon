/**
 * Catálogo de situaciones tácticas y de juego que Reyes de Neón reconoce y celebra.
 *
 * Contrato compartido:
 *   - src/tactics   → detecta y produce TacticEvent[] tras cada jugada.
 *   - src/stage     → coreografía una animación por cada TacticId.
 *   - src/audio     → elige el sonido según la categoría / intensidad.
 *   - src/meta      → cuenta cuántas veces ha logrado el jugador cada una («Libro de tácticas»).
 *
 * Regla de diseño: solo se celebra lo que CREA la jugada que se acaba de hacer.
 * Nunca se avisa de tácticas disponibles para la jugada siguiente (eso sería jugar por el usuario).
 */
import type { Color, Square } from './types';

export const TACTIC_IDS = [
  // ── Jugadas especiales ───────────────────────────────────────────────────
  'enroque-corto',
  'enroque-largo',
  'al-paso',
  'coronacion',
  'subpromocion',
  // ── Jaques ───────────────────────────────────────────────────────────────
  'jaque',
  'jaque-doble',
  'jaque-descubierto',
  'jaque-cruzado',
  'jaque-intermedio',
  'jaque-perpetuo',
  // ── Mates ────────────────────────────────────────────────────────────────
  'mate',
  'mate-pasillo',
  'mate-coz',
  'mate-pastor',
  'mate-loco',
  'mate-beso',
  'mate-charreteras',
  'mate-escalera',
  'mate-peon',
  // ── Ataques múltiples ────────────────────────────────────────────────────
  'tenedor',
  'ataque-doble',
  'tridente',
  'ataque-cuadruple',
  'tenedor-real',
  'tenedor-familiar',
  'ataque-descubierto',
  // ── Líneas ───────────────────────────────────────────────────────────────
  'clavada-absoluta',
  'clavada-relativa',
  'pincho',
  'rayos-x',
  'bateria',
  'interferencia',
  // ── Material ─────────────────────────────────────────────────────────────
  'pieza-colgada',
  'ganar-calidad',
  'cambio',
  'sacrificio',
  'sacrificio-dama',
  'eliminar-defensor',
  'pieza-atrapada',
  'sobrecarga',
  'desviacion',
  'atraccion',
  'molino',
  // ── Peones ───────────────────────────────────────────────────────────────
  'peon-pasado',
  'peon-septima',
  // ── Finales ──────────────────────────────────────────────────────────────
  'ahogado',
  // ── Estilo ───────────────────────────────────────────────────────────────
  'fianchetto',
  'columna-abierta',
  'torre-septima',
] as const;

export type TacticId = (typeof TACTIC_IDS)[number];

export type TacticCategory = 'especial' | 'jaque' | 'mate' | 'ataque' | 'linea' | 'material' | 'peon' | 'final' | 'estilo';

/** 1 = detalle sutil … 5 = momento épico. Decide cuánta fiesta monta la UI. */
export type TacticIntensity = 1 | 2 | 3 | 4 | 5;

export interface TacticInfo {
  id: TacticId;
  category: TacticCategory;
  /** Nombre para el Libro de tácticas. */
  name: string;
  /** Texto del cartel en partida (mayúsculas, corto). */
  banner: string;
  /** Explicación de una o dos frases, para quien no sabe ajedrez. */
  description: string;
  /** Intensidad por defecto; el detector puede subirla o bajarla según el caso. */
  intensity: TacticIntensity;
  /**
   * false = se detecta con geometría exacta.
   * true  = depende de la intención o de un cálculo: se detecta con heurística y puede fallar.
   */
  heuristic: boolean;
}

export const CATEGORY_NAMES: Record<TacticCategory, string> = {
  especial: 'Jugadas especiales',
  jaque: 'Jaques',
  mate: 'Mates',
  ataque: 'Ataques múltiples',
  linea: 'Líneas',
  material: 'Material',
  peon: 'Peones',
  final: 'Finales',
  estilo: 'Estilo',
};

const t = (
  id: TacticId,
  category: TacticCategory,
  name: string,
  banner: string,
  intensity: TacticIntensity,
  heuristic: boolean,
  description: string,
): TacticInfo => ({ id, category, name, banner, description, intensity, heuristic });

export const TACTIC_INFO: Record<TacticId, TacticInfo> = {
  // ── Jugadas especiales ───────────────────────────────────────────────────
  'enroque-corto': t('enroque-corto', 'especial', 'Enroque corto', '¡ENROQUE!', 2, false,
    'El rey salta dos casillas hacia la torre del flanco de rey y la torre lo cubre. Rey a salvo y torre en juego en una sola jugada.'),
  'enroque-largo': t('enroque-largo', 'especial', 'Enroque largo', '¡ENROQUE LARGO!', 2, false,
    'El mismo truco, pero hacia el flanco de dama: la torre recorre más y queda apuntando al centro.'),
  'al-paso': t('al-paso', 'especial', 'Captura al paso', '¡AL PASO!', 3, false,
    'Un peón rival avanza dos casillas y pasa junto al tuyo: puedes capturarlo como si solo hubiera avanzado una. Solo vale en la jugada inmediata.'),
  'coronacion': t('coronacion', 'especial', 'Coronación', '¡CORONACIÓN!', 4, false,
    'Un peón llega a la última fila y se transforma en dama.'),
  'subpromocion': t('subpromocion', 'especial', 'Subpromoción', '¡SUBPROMOCIÓN!', 4, false,
    'Coronar en caballo, alfil o torre en vez de dama. Rara vez conviene… y por eso es de artista.'),

  // ── Jaques ───────────────────────────────────────────────────────────────
  'jaque': t('jaque', 'jaque', 'Jaque', '¡JAQUE!', 2, false,
    'El rey rival queda atacado y está obligado a responder.'),
  'jaque-doble': t('jaque-doble', 'jaque', 'Jaque doble', '¡JAQUE DOBLE!', 4, false,
    'Dos piezas dan jaque a la vez. No se puede bloquear ni capturar a las dos: el rey tiene que moverse.'),
  'jaque-descubierto': t('jaque-descubierto', 'jaque', 'Jaque descubierto', '¡JAQUE DESCUBIERTO!', 3, false,
    'Una pieza se aparta y deja al descubierto el jaque de otra que estaba detrás.'),
  'jaque-cruzado': t('jaque-cruzado', 'jaque', 'Jaque cruzado', '¡JAQUE CRUZADO!', 4, false,
    'Responder a un jaque tapándolo o capturando… y dando jaque a la vez.'),
  'jaque-intermedio': t('jaque-intermedio', 'jaque', 'Jaque intermedio', '¡INTERMEDIA!', 3, true,
    'En vez de recapturar de inmediato, se cuela un jaque que el rival debe atender primero.'),
  'jaque-perpetuo': t('jaque-perpetuo', 'jaque', 'Jaque perpetuo', 'JAQUE PERPETUO', 3, false,
    'Una serie de jaques que el rival no puede esquivar: la posición se repite y la partida acaba en tablas.'),

  // ── Mates ────────────────────────────────────────────────────────────────
  'mate': t('mate', 'mate', 'Jaque mate', '¡JAQUE MATE!', 5, false,
    'El rey está en jaque y no tiene escapatoria. Fin de la partida.'),
  'mate-pasillo': t('mate-pasillo', 'mate', 'Mate del pasillo', '¡MATE DEL PASILLO!', 5, false,
    'Una torre o dama da mate en la última fila a un rey encerrado detrás de sus propios peones.'),
  'mate-coz': t('mate-coz', 'mate', 'Mate de la coz', '¡MATE DE LA COZ!', 5, false,
    'Un caballo da mate a un rey rodeado por sus propias piezas, que no le dejan ni una casilla.'),
  'mate-pastor': t('mate-pastor', 'mate', 'Mate del pastor', '¡MATE DEL PASTOR!', 5, false,
    'Dama y alfil atacan juntos la casilla débil f7 (o f2) y dan mate en las primeras jugadas.'),
  'mate-loco': t('mate-loco', 'mate', 'Mate del loco', '¡MATE DEL LOCO!', 5, false,
    'El mate más rápido posible: en dos jugadas, por la diagonal que el rival se abrió él solo.'),
  'mate-beso': t('mate-beso', 'mate', 'Beso de la muerte', '¡BESO DE LA MUERTE!', 5, false,
    'La dama da mate pegada al rey, protegida por otra pieza para que no pueda capturarla.'),
  'mate-charreteras': t('mate-charreteras', 'mate', 'Mate de las charreteras', '¡MATE DE LAS CHARRETERAS!', 5, false,
    'El rey recibe mate con dos de sus propias piezas a los lados, como hombreras, tapándole la huida.'),
  'mate-escalera': t('mate-escalera', 'mate', 'Mate de la escalera', '¡MATE DE LA ESCALERA!', 5, false,
    'Dos piezas pesadas (torres o dama) se turnan fila a fila hasta arrinconar al rey en el borde.'),
  'mate-peon': t('mate-peon', 'mate', 'Mate de peón', '¡MATE DE PEÓN!', 5, false,
    'El soldado más humilde remata al rey. Humillación máxima.'),

  // ── Ataques múltiples ────────────────────────────────────────────────────
  'tenedor': t('tenedor', 'ataque', 'Tenedor', '¡TENEDOR!', 3, false,
    'Una sola pieza ataca a dos piezas rivales a la vez. Solo se puede salvar una.'),
  'ataque-doble': t('ataque-doble', 'ataque', 'Ataque doble', '¡ATAQUE DOBLE!', 3, false,
    'Una jugada crea dos amenazas a la vez, aunque vengan de piezas distintas.'),
  'tridente': t('tridente', 'ataque', 'Tridente', '¡TRIDENTE!', 4, false,
    'Ataque triple: una pieza amenaza a tres rivales al mismo tiempo.'),
  'ataque-cuadruple': t('ataque-cuadruple', 'ataque', 'Ataque cuádruple', '¡ATAQUE CUÁDRUPLE!', 5, false,
    'Cuatro (o más) piezas rivales atacadas de un golpe. Casi de exhibición.'),
  'tenedor-real': t('tenedor-real', 'ataque', 'Tenedor real', '¡TENEDOR REAL!', 5, false,
    'Tenedor a rey y dama a la vez: el rey debe moverse y la dama cae.'),
  'tenedor-familiar': t('tenedor-familiar', 'ataque', 'Tenedor familiar', '¡TENEDOR FAMILIAR!', 5, false,
    'Rey, dama y torre atacados por la misma pieza. La familia entera.'),
  'ataque-descubierto': t('ataque-descubierto', 'ataque', 'Ataque descubierto', '¡DESCUBIERTA!', 3, false,
    'Una pieza se quita de en medio y destapa el ataque de otra que estaba detrás.'),

  // ── Líneas ───────────────────────────────────────────────────────────────
  'clavada-absoluta': t('clavada-absoluta', 'linea', 'Clavada absoluta', '¡CLAVADA!', 3, false,
    'Una pieza queda inmovilizada porque detrás está su rey: moverla es ilegal.'),
  'clavada-relativa': t('clavada-relativa', 'linea', 'Clavada relativa', '¡CLAVADA RELATIVA!', 3, false,
    'Una pieza no debería moverse porque detrás tiene otra más valiosa. Puede, pero le sale caro.'),
  'pincho': t('pincho', 'linea', 'Pincho', '¡PINCHO!', 4, false,
    'Lo contrario de la clavada: se ataca a una pieza valiosa que, al apartarse, deja caer a la que tenía detrás.'),
  'rayos-x': t('rayos-x', 'linea', 'Rayos X', 'RAYOS X', 2, false,
    'Una pieza de largo alcance «ve» a través de otra y apunta a lo que hay detrás.'),
  'bateria': t('bateria', 'linea', 'Batería', '¡BATERÍA!', 2, false,
    'Dos piezas de largo alcance alineadas en la misma fila, columna o diagonal: suman su fuerza.'),
  'interferencia': t('interferencia', 'linea', 'Interferencia', '¡INTERFERENCIA!', 3, true,
    'Una pieza se planta en medio y corta la línea entre un defensor rival y lo que defendía.'),

  // ── Material ─────────────────────────────────────────────────────────────
  'pieza-colgada': t('pieza-colgada', 'material', 'Pieza colgada', '¡REGALO!', 3, false,
    'Capturar una pieza que nadie defendía. Material gratis.'),
  'ganar-calidad': t('ganar-calidad', 'material', 'Ganar la calidad', '¡CALIDAD!', 3, false,
    'Cambiar un caballo o alfil por una torre rival. La torre vale más.'),
  'cambio': t('cambio', 'material', 'Cambio', 'CAMBIO', 1, false,
    'Intercambio de piezas del mismo valor.'),
  'sacrificio': t('sacrificio', 'material', 'Sacrificio', '¡SACRIFICIO!', 4, true,
    'Entregar material a propósito a cambio de ataque, posición o mate.'),
  'sacrificio-dama': t('sacrificio-dama', 'material', 'Sacrificio de dama', '¡SACRIFICIO DE DAMA!', 5, true,
    'Entregar la pieza más poderosa. Si sale bien, es la jugada de tu vida.'),
  'eliminar-defensor': t('eliminar-defensor', 'material', 'Eliminación del defensor', '¡SIN DEFENSA!', 3, false,
    'Capturar la pieza que defendía a otra, para que esa otra quede indefensa.'),
  'pieza-atrapada': t('pieza-atrapada', 'material', 'Pieza atrapada', '¡ATRAPADA!', 3, false,
    'Una pieza rival queda atacada y sin ninguna casilla segura a la que huir.'),
  'sobrecarga': t('sobrecarga', 'material', 'Sobrecarga', '¡SOBRECARGA!', 3, true,
    'Una pieza rival tiene que defender dos cosas a la vez. No puede con las dos.'),
  'desviacion': t('desviacion', 'material', 'Desviación', '¡DESVIACIÓN!', 4, true,
    'Obligar a una pieza defensora a abandonar su puesto.'),
  'atraccion': t('atraccion', 'material', 'Atracción', '¡ATRACCIÓN!', 4, true,
    'Arrastrar a una pieza rival (a menudo el rey) a una casilla donde le espera algo peor.'),
  'molino': t('molino', 'material', 'Molino', '¡MOLINO!', 5, true,
    'Una serie de jaques descubiertos que va arrasando piezas una tras otra.'),

  // ── Peones ───────────────────────────────────────────────────────────────
  'peon-pasado': t('peon-pasado', 'peon', 'Peón pasado', 'PEÓN PASADO', 2, false,
    'Un peón sin peones rivales delante ni en las columnas vecinas: tiene vía libre hacia la coronación.'),
  'peon-septima': t('peon-septima', 'peon', 'Peón en séptima', '¡A UN PASO!', 3, false,
    'Un peón a una sola casilla de coronar.'),

  // ── Finales ──────────────────────────────────────────────────────────────
  'ahogado': t('ahogado', 'final', 'Rey ahogado', 'AHOGADO', 4, false,
    'El jugador al que le toca no está en jaque, pero no tiene ninguna jugada legal. Tablas.'),

  // ── Estilo ───────────────────────────────────────────────────────────────
  'fianchetto': t('fianchetto', 'estilo', 'Fianchetto', 'FIANCHETTO', 1, false,
    'Colocar el alfil en la gran diagonal, en el hueco que deja el peón de caballo.'),
  'columna-abierta': t('columna-abierta', 'estilo', 'Columna abierta', 'COLUMNA ABIERTA', 1, false,
    'Una torre ocupa una columna sin peones: autopista hacia el campo rival.'),
  'torre-septima': t('torre-septima', 'estilo', 'Torre en séptima', 'TORRE EN SÉPTIMA', 2, false,
    'Una torre se cuela en la fila de los peones rivales y lo ataca todo.'),
};

/** Un rayo o línea que la UI puede dibujar entre dos casillas. */
export interface TacticLine {
  from: Square;
  to: Square;
}

/** Una situación táctica concreta, detectada tras una jugada. */
export interface TacticEvent {
  id: TacticId;
  /** Bando que la ejecuta (normalmente, quien acaba de mover). */
  by: Color;
  /** Casilla (tras la jugada) de la pieza protagonista, si la hay. */
  actor?: Square;
  /** Casillas de las piezas rivales afectadas, de más a menos valiosa. */
  targets: Square[];
  /** Piezas intermedias sobre la línea (la clavada, la atravesada por los rayos X…). */
  through?: Square[];
  /** Pieza compañera (la otra de la batería, la que se apartó en una descubierta…). */
  partner?: Square;
  /** Líneas geométricas para dibujar rayos, cadenas o miras. */
  lines?: TacticLine[];
  intensity: TacticIntensity;
}

export function tacticInfo(id: TacticId): TacticInfo {
  return TACTIC_INFO[id];
}

export function isTacticId(value: unknown): value is TacticId {
  return typeof value === 'string' && (TACTIC_IDS as readonly string[]).includes(value);
}

/** Ordena de más a menos espectacular; a igualdad, respeta el orden original. */
export function sortByIntensity(events: readonly TacticEvent[]): TacticEvent[] {
  return events
    .map((event, index) => ({ event, index }))
    .sort((a, b) => b.event.intensity - a.event.intensity || a.index - b.index)
    .map((x) => x.event);
}
