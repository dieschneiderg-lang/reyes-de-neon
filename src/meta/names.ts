/**
 * Nombres de jugador: saneado de lo que escribe la gente (o llega por la red) y nombres por
 * defecto con gracia para quien no quiere pensar uno.
 */

/** Longitud máxima de un nombre, en caracteres tal y como los ve el jugador (grafemas). */
export const NAME_MAX_LENGTH = 16;

/**
 * Tope en unidades UTF-16. Un solo «carácter» visible puede ser una cadena larguísima de emojis
 * unidos; esto impide que 16 de esos se conviertan en un nombre de varios kilobytes.
 */
const NAME_MAX_UNITS = 64;

/** No se procesa más que esto de la entrada: nadie escribe un nombre de 500 caracteres de buena fe. */
const RAW_INPUT_LIMIT = 512;

/** Marcas combinables que se permiten seguidas sobre una misma letra (el vietnamita usa 2). */
const MAX_STACKED_MARKS = 3;

/**
 * Caracteres de formato invisibles (categoría Cf): marcas y anulaciones de dirección del texto,
 * espacios de ancho cero, BOM… Sirven para suplantar nombres o descolocar la interfaz.
 * Se salvan U+200C/U+200D (necesarios en persa y en emojis compuestos) y las «etiquetas»
 * U+E0020–E007F (banderas como la de Escocia).
 */
const INVISIBLE_FORMAT = /(?![‌‍\u{E0020}-\u{E007F}])\p{Cf}/gu;
/** Controles (Cc), mitades sueltas de un par subrogado (Cs) y uso privado (Co). */
const UNPRINTABLE = /[\p{Cc}\p{Cs}\p{Co}]/gu;
/**
 * Letras y símbolos que se dibujan EN BLANCO aunque Unicode no los clasifique como espacio
 * (rellenos de hangul, braille vacío): el truco clásico para llevar un nombre invisible.
 */
const BLANK_LOOKALIKES = /[\u115F\u1160\u3164\uFFA0\u2800]/g;
/** Marcas combinables que no pintan nada (unión de grafemas, vocales inherentes jemeres). */
const INVISIBLE_MARKS = /[\u034F\u17B4\u17B5]/g;
const STACKED_MARKS = new RegExp(`(\\p{M}{${MAX_STACKED_MARKS}})\\p{M}+`, 'gu');
/** Un nombre tiene que tener algo que se vea: letra, número, signo o símbolo (los emojis lo son). */
const VISIBLE = /[\p{L}\p{N}\p{P}\p{S}]/u;
/**
 * Atajo para el caso de siempre: palabras en ASCII imprimible separadas por un solo espacio.
 * Un texto así (si además cabe) ya está saneado; se ahorra todo el proceso de abajo.
 */
const ALREADY_CLEAN = /^[!-~]+(?: [!-~]+)*$/;

type GraphemeSplitter = (text: string) => string[];

function makeGraphemeSplitter(): GraphemeSplitter {
  // Intl.Segmenter existe en todos los navegadores móviles actuales y en Node; si faltara,
  // se cuenta por puntos de código (un emoji compuesto contaría como varios caracteres).
  if (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function') {
    const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
    return (text) => Array.from(segmenter.segment(text), (part) => part.segment);
  }
  return (text) => Array.from(text);
}

let splitGraphemes: GraphemeSplitter | null = null;

/**
 * Deja un nombre listo para guardarlo y enseñarlo: sin caracteres de control ni invisibles,
 * espacios colapsados y recortados, y como mucho 16 caracteres.
 * Devuelve '' si no queda nada visible (quien llama decide el nombre de reserva). Nunca lanza.
 */
export function sanitizeName(raw: string): string {
  if (typeof raw !== 'string') return '';
  if (raw.length <= NAME_MAX_LENGTH && ALREADY_CLEAN.test(raw)) return raw;
  let text = raw.length > RAW_INPUT_LIMIT ? raw.slice(0, RAW_INPUT_LIMIT) : raw;
  text = text
    .replace(INVISIBLE_FORMAT, '')
    .replace(INVISIBLE_MARKS, '')
    .replace(BLANK_LOOKALIKES, ' ')
    // Tabuladores y saltos de línea son espacios para quien los escribió: se convierten antes de
    // quitar los controles para que «Ana\nLuz» no acabe en «AnaLuz».
    .replace(/\s/gu, ' ')
    .replace(UNPRINTABLE, '')
    .normalize('NFC')
    .replace(STACKED_MARKS, '$1')
    .replace(/ {2,}/g, ' ')
    // Fuera espacios de los extremos y marcas combinables iniciales (no tienen letra en la que apoyarse).
    .replace(/^[ \p{M}]+/u, '')
    .trimEnd();
  if (!VISIBLE.test(text)) return '';

  splitGraphemes ??= makeGraphemeSplitter();
  let result = '';
  let count = 0;
  for (const grapheme of splitGraphemes(text)) {
    if (count >= NAME_MAX_LENGTH || result.length + grapheme.length > NAME_MAX_UNITS) break;
    result += grapheme;
    count++;
  }
  result = result.trim();
  return VISIBLE.test(result) ? result : '';
}

// ── Nombres por defecto ───────────────────────────────────────────────────────

interface Noun {
  word: string;
  feminine: boolean;
}

const NOUNS: readonly Noun[] = [
  { word: 'Peón', feminine: false },
  { word: 'Caballo', feminine: false },
  { word: 'Alfil', feminine: false },
  { word: 'Torre', feminine: true },
  { word: 'Dama', feminine: true },
  { word: 'Rey', feminine: false },
  { word: 'Gambito', feminine: false },
  { word: 'Jaque', feminine: false },
  { word: 'Enroque', feminine: false },
];

/** [masculino, femenino]. Una sola forma = invariable. */
const ADJECTIVES: ReadonlyArray<readonly [string, string] | readonly [string]> = [
  ['Rebelde'],
  ['Turbio', 'Turbia'],
  ['Fugaz'],
  ['Feroz'],
  ['Audaz'],
  ['Veloz'],
  ['Letal'],
  ['Canalla'],
  ['Pícaro', 'Pícara'],
  ['Furtivo', 'Furtiva'],
  ['Voltaico', 'Voltaica'],
  ['Eléctrico', 'Eléctrica'],
  ['Nocturno', 'Nocturna'],
  ['Indomable'],
  ['Radiante'],
  ['Bravucón', 'Bravucona'],
  ['Sigiloso', 'Sigilosa'],
  ['Temerario', 'Temeraria'],
  ['Dormilón', 'Dormilona'],
  ['Imparable'],
  ['Zurdo', 'Zurda'],
  ['Turbo'],
  ['Fantasma'],
  ['Intrépido', 'Intrépida'],
  ['Insomne'],
  ['Tozudo', 'Tozuda'],
  ['Travieso', 'Traviesa'],
  ['Mutante'],
  ['Cósmico', 'Cósmica'],
  ['Astuto', 'Astuta'],
  ['Errante'],
  ['Glorioso', 'Gloriosa'],
  ['Chispeante'],
  ['Relámpago'],
  ['Atómico', 'Atómica'],
  ['Salvaje'],
  ['Gruñón', 'Gruñona'],
  ['Despistado', 'Despistada'],
];

/** Todas las combinaciones que caben en un nombre, con el adjetivo concordado. */
export const DEFAULT_NAMES: readonly string[] = Object.freeze(
  NOUNS.flatMap((noun) =>
    ADJECTIVES.map((forms) => `${noun.word} ${noun.feminine ? (forms[1] ?? forms[0]) : forms[0]}`),
  ).filter((name) => name.length <= NAME_MAX_LENGTH),
);

/** Un nombre original al azar: «Peón Rebelde», «Torre Turbia», «Alfil Fugaz»… */
export function randomDefaultName(random: () => number = Math.random): string {
  const roll = random();
  const unit = typeof roll === 'number' && roll >= 0 && roll < 1 ? roll : 0;
  return DEFAULT_NAMES[Math.floor(unit * DEFAULT_NAMES.length)];
}
