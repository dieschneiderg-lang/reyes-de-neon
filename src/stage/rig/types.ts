/**
 * ════════════════════════════════════════════════════════════════════════════════════════════
 *  GUÍA DE RIGS — cómo se dibuja y se anima un personaje de la arena
 * ════════════════════════════════════════════════════════════════════════════════════════════
 *
 *  Un personaje es SOLO DATOS: un objeto `RigDef` (este archivo define su forma). No hay código
 *  de dibujo por personaje. El ejemplo completo y comentado es `characters/pawn.ts` (Chispa):
 *  léelo junto a esta guía y tendrás todo lo necesario para escribir otro.
 *
 *  ── 1. Lienzo y unidades ────────────────────────────────────────────────────────────────────
 *   · Una casilla mide 100 × 100 unidades. El ORIGEN (0, 0) está en los PIES del personaje, en el
 *     centro de la casilla. La X crece hacia la derecha y la Y hacia ABAJO: la cabeza tiene Y
 *     negativa (un personaje de 110 de alto llega hasta y = −110).
 *   · Tamaños orientativos (alto): peón ≈ 95, torre ≈ 105, caballo ≈ 112, alfil ≈ 116,
 *     dama ≈ 120, rey ≈ 124. Máximo ≈ 135. Ancho: que el cuerpo quepa en ±40; un arma puede
 *     asomar hasta ±55.
 *   · El personaje se dibuja MIRANDO A LA DERECHA (tres cuartos). La arena lo voltea en espejo
 *     para el bando negro y cuando ataca hacia la izquierda: no dibujes nada que no pueda
 *     reflejarse (letras, números).
 *   · En un móvil una casilla mide ~45 px: 1 unidad ≈ 0,45 px. Un detalle de menos de 6 unidades
 *     NO SE VE en el tablero (sí en los retratos grandes). Formas grandes y simples.
 *
 *  ── 2. Huesos ───────────────────────────────────────────────────────────────────────────────
 *   Dibuja el personaje ENTERO en su pose de reposo, en coordenadas del rig, y repártelo en
 *   huesos. Un hueso (`BoneDef`) declara:
 *     name    nombre único.
 *     parent  nombre del hueso padre (por defecto cuelga de 'root'). El hijo hereda la
 *             transformación y la opacidad del padre.
 *     pivot   [x, y] ABSOLUTO (coordenadas del rig en reposo): el punto alrededor del cual rota
 *             y escala. Hombro para un brazo, cuello para la cabeza, pies para 'root'.
 *     z       orden de pintado entre huesos (menor = más al fondo). Por defecto, el orden de la lista.
 *     shapes  formas que se mueven con el hueso (ver §3), TAMBIÉN en coordenadas absolutas del rig.
 *     halos   brillos aditivos (ver §3).
 *   El hueso 'root' se crea solo, con pivote (0, 0); puedes declararlo si quieres darle formas.
 *
 *   Convención de nombres (las coreografías y las capas procedurales cuentan con ella):
 *     root    todo el personaje: saltos, inclinaciones, aplastamientos. Pivote en los pies.
 *     body    torso. Pivote en la cadera.
 *     head    cabeza (o casco). Pivote en el cuello. Mejor hija de 'root' que de 'body', para que
 *             la respiración del torso no la deforme.
 *     eye     el ojo o los dos ojos juntos (hija de 'head'). Pivote en su centro: el parpadeo lo
 *             aplasta en vertical y la mirada lo desplaza.
 *     armL / armR   brazos (L = el del lado izquierdo de la pantalla en reposo). Pivote en el hombro.
 *     weapon  el arma (hija del brazo que la empuña). Pivote en la empuñadura.
 *     shield, legL, legR, cape, crest, tail, antenna…  lo que el diseño pida.
 *
 *  ── 3. Formas, colores y brillos ────────────────────────────────────────────────────────────
 *   Una forma (`ShapeDef`) es un path SVG (`d`) con relleno y/o trazo. `rig/paths.ts` trae
 *   ayudas para no escribir arcos a mano: circle(), ellipse(), rrect(), poly(), capsule().
 *   Los colores NUNCA se escriben: se eligen por CLAVE de paleta (`PaletteKey`), y así el mismo
 *   rig sirve para los dos bandos y para todos los temas:
 *     body      relleno principal            bodyDark  segundo tono / sombra propia
 *     metal     armadura, metal de las armas accent    neón del bando: filos de energía, ribetes
 *     eye       ojos sencillos (oscuros en el bando claro, claros en el oscuro)
 *     outline   tinta oscura                 glow      color del halo
 *    y cuatro claves derivadas que resuelve `rig/palette.ts` según el bando:
 *     rim       contorno de SILUETA: tinta oscura en el bando claro, NEÓN en el bando oscuro.
 *     line      líneas interiores de detalle (tinta en el claro, neón apagado en el oscuro).
 *     shine     brillo especular.            visor     «pantalla» oscura detrás de unos ojos de neón.
 *     white     blanco puro (núcleo de energía; úsalo poco).
 *   Cómo se pinta un personaje (lo hace `rig/render.ts`; tú solo eliges claves):
 *     1º  CONTORNO DE SILUETA: todas las formas con relleno se trazan gruesas con 'rim'. Lo que
 *         queda tapado por los rellenos desaparece; lo que sobresale es el contorno del personaje.
 *         Una forma con `rim: false` no participa (úsalo en brillos, ojos y adornos interiores).
 *     2º  RELLENOS en orden z, cada uno con su trazo fino opcional (`stroke: 'line'`), que es lo
 *         que separa una parte de otra POR DENTRO de la silueta (un brazo sobre el torso).
 *     3º  HALOS (`HaloDef`): círculos de luz aditiva (sprite pre-renderizado, sin shadowBlur) en
 *         ojos, filos de plasma, gemas. Siguen al hueso. Dos o tres por personaje, no más.
 *   Regla de estilo: 2–3 tonos + contorno + UN acento de neón. El bando claro debe leerse CLARO
 *   (relleno 'body' dominante) y el oscuro, OSCURO: no rellenes superficies grandes con 'accent'.
 *
 *  ── 4. Clips ────────────────────────────────────────────────────────────────────────────────
 *   Un clip (`ClipDef`) anima huesos con fotogramas clave:
 *     duration  duración en ms a velocidad normal (la coreografía puede reescalarla).
 *     loop      true = en bucle. Un bucle debe empezar y acabar en la misma pose (claves en t=0 y t=1).
 *     hold      true = al terminar se queda en el último fotograma (solo 'die'); si no, vuelve
 *               solo al clip de fondo ('idle', o 'ready' si está seleccionado).
 *     tracks    { hueso: [claves] }. Cada clave (`Key`) tiene `t` NORMALIZADO (0 = inicio, 1 = fin)
 *               y los canales que fija en ese instante. Los canales son DESVIACIONES respecto a
 *               la pose de reposo:
 *                 rot   grados; positivo = sentido horario EN PANTALLA (inclinarse hacia delante,
 *                       hacia la derecha, es positivo).
 *                 x, y  desplazamiento en unidades del rig (y negativa = hacia arriba).
 *                 sx, sy  escala alrededor del pivote (1 = normal). `s` fija las dos a la vez.
 *                 alpha   opacidad (1 = normal). La heredan los huesos hijos.
 *               Cada canal se interpola por separado entre las claves que lo mencionan; un canal
 *               que no aparece en ninguna clave se queda en reposo. `ease` es la curva con la que
 *               se LLEGA a esa clave desde la anterior (nombres en `time/easing.ts`: outCubic,
 *               outBack, inQuad, outElastic, hold…). Sin `ease`: lineal.
 *     events    [{ t, name }] avisos en instantes concretos (ver §5).
 *     breath / look / blink   cuánto de las capas procedurales se mantiene durante el clip
 *               (1 = todo, 0 = nada). En un ataque o una muerte conviene bajarlas.
 *   Todo personaje debe traer los 12 clips de CLIP_NAMES (shared/characters.ts): idle, ready, move,
 *   attack, cast, hit, die, cheer, scared, pinned, sad, spawn. Si falta alguno se usa 'idle' (no
 *   rompe, pero se nota). El desplazamiento por el tablero NO se anima en el clip 'move': lo pone
 *   la coreografía; el clip solo hace el gesto en el sitio (un saltito, un paso, una inclinación).
 *   Los 12 principios en pequeño: ANTICIPACIÓN (recoge antes de golpear), IMPACTO (la pose
 *   extrema dura muy poco y exagera) y RECUPERACIÓN (vuelve pasándose un poco: outBack).
 *
 *  ── 5. Eventos de clip ──────────────────────────────────────────────────────────────────────
 *     'hit'    OBLIGATORIO en 'attack': el fotograma en que el arma alcanza (o el disparo sale).
 *              La coreografía lee su `t` para sincronizar la muerte de la víctima.
 *     'gone'   en 'die': a partir de aquí el personaje ya puede retirarse del tablero.
 *     'step'   un pie (o el cuerpo entero) toca el suelo: polvo.
 *     'swing'  empieza el barrido del arma: silbido.        'fire'  sale un proyectil o un rayo.
 *     'land'   aterriza un salto o una aparición.           'pop'   estallido (muerte, aparición).
 *   Puedes emitir otros nombres; quien no los conozca los ignora.
 *
 *  ── 6. Capas procedurales (`ProcDef`) ───────────────────────────────────────────────────────
 *   Se suman por encima del clip, sin que tengas que animarlas:
 *     breath  respiración: desviaciones por hueso que oscilan con un periodo (torso que se hincha,
 *             cabeza que sube un pelo).
 *     blink   parpadeo aleatorio: aplasta en vertical los huesos indicados (normalmente ['eye']).
 *     look    mirada: cuánto se desplazan / giran los huesos indicados cuando el personaje mira a
 *             un punto de interés (ojos mucho, cabeza poco).
 *     sway    inercia: huesos colgantes (antena, capa, penacho) que se balancean con el movimiento.
 *   Además la arena aplica sola: aplastamiento al aterrizar (squash & stretch sobre 'root'),
 *   destello blanco al recibir un golpe y mezcla suave (~100 ms) al cambiar de clip.
 *
 *  ── 7. Anclas (`anchors`) ───────────────────────────────────────────────────────────────────
 *   Puntos con nombre que siguen a un hueso; las coreografías los usan para colocar efectos:
 *     'weapon'  punta del arma / boca del cañón (de ahí salen rayos y chispas).
 *     'center'  centro del cuerpo (ahí impactan los golpes).   'top'  encima de la cabeza.
 *
 *  ── 8. Cómo probar un personaje ─────────────────────────────────────────────────────────────
 *   `npx vite --port 5187 --strictPort` y abre:
 *     /dev/stage.html?scene=gallery                  retratos grandes de los 6, ambos bandos
 *     /dev/stage.html?scene=board                    posición inicial a tamaño de móvil
 *     /dev/stage.html?scene=strip&piece=n&clip=attack&frames=8   tira de fotogramas de un clip
 *     /dev/stage.html?scene=board&clip=attack&t=0.45 todos congelados en ese instante del clip
 *     /dev/stage.html?scene=game                     partida de ejemplo con todas las jugadas
 *     /dev/stage.html?scene=capture&move=21&ms=300   la jugada 21 de la partida de ejemplo congelada a 300 ms
 *   Parámetros extra: theme=neon|plasma|circuito|solar|glaciar|trono, orient=w|b, color=w|b, gallery=0.
 *   En la página hay botones para lanzar cada clip en todos los personajes y probar cada efecto.
 *   Tests: `npx vitest run src/stage` comprueba los 12 clips, 'hit', 'gone', anclas, bucles cerrados
 *   y límites de formas/halos de TODOS los rigs registrados (rig/rig.test.ts).
 *   El registro de personajes está en `characters/index.ts`.
 *
 *  ── 9. Lista de comprobación de calidad ─────────────────────────────────────────────────────
 *   □ A 45 px por casilla se reconoce LA PIEZA de ajedrez al instante (silueta), en los dos bandos.
 *   □ Mira a la derecha, pies en (0, 0), no pasa de ~135 de alto ni invade más de ±55 de ancho.
 *   □ Solo claves de paleta; el bando claro se lee claro y el oscuro, oscuro con contorno de neón.
 *   □ Tiene 'root', 'body', 'head', 'eye' y, si lleva arma, 'weapon' + ancla 'weapon'.
 *   □ Los 12 clips; 'attack' emite 'hit'; 'die' tiene `hold` y emite 'gone'; los bucles cierran.
 *   □ Ataque con anticipación, impacto y recuperación; nada se mueve a velocidad constante.
 *   □ ≤ 25 formas y ≤ 3 halos (hay 32 personajes en pantalla en un móvil).
 *   □ Se ve bien en al menos 3 temas (neon, solar, glaciar) y con el tablero girado.
 *   □ 'idle' suave y lento: en reposo la arena pinta al personaje desde una caché que se rehace
 *     ~2,5 veces por segundo (parpadeos y vistazos van en vivo). Un idle brusco se vería a saltos.
 *
 *  ── 10. Coreografías (fase 2) ───────────────────────────────────────────────────────────────
 *   Las jugadas base las monta play/director.ts; las tácticas se enganchan con
 *   registerChoreography() (play/choreography.ts, ahí está la guía). Desde una coreografía:
 *   `ctx.mover.puppet.play('cast')`, `ctx.fx.beam(...)`, `ctx.camera.shake(0.4)`, `ctx.sfx('beam')`.
 * ════════════════════════════════════════════════════════════════════════════════════════════
 */
import type { PieceType } from '../../shared/types';
import type { SidePalette } from '../../shared/themes';
import type { ClipName } from '../../shared/characters';
import type { EasingName } from '../time/easing';

/** Clave de color de una forma: las de SidePalette más las derivadas (ver §3 de la guía). */
export type PaletteKey = keyof SidePalette | 'rim' | 'line' | 'shine' | 'visor' | 'white';

/** Forma vectorial que se mueve con un hueso. */
export interface ShapeDef {
  /** Path SVG en coordenadas ABSOLUTAS del rig (pose de reposo). */
  d: string;
  fill?: PaletteKey;
  /** Trazo fino de detalle, dibujado sobre el relleno. Lo habitual: 'line'. */
  stroke?: PaletteKey;
  /** Grosor del trazo en unidades del rig. Por defecto 2.4. */
  lineWidth?: number;
  /** Opacidad propia de la forma (0–1). */
  alpha?: number;
  /** false = no cuenta para el contorno de silueta. Por defecto cuenta si tiene relleno. */
  rim?: boolean;
}

/** Brillo aditivo circular que sigue a un hueso. */
export interface HaloDef {
  /** Centro, en coordenadas absolutas del rig (pose de reposo). */
  x: number;
  y: number;
  /** Radio en unidades del rig (el brillo se desvanece hacia el borde). */
  r: number;
  /** Por defecto 'glow'. */
  color?: PaletteKey;
  /** Intensidad 0–1. Por defecto 0.7. */
  alpha?: number;
}

export interface BoneDef {
  name: string;
  /** Por defecto 'root'. */
  parent?: string;
  /** Pivote ABSOLUTO en la pose de reposo. */
  pivot: readonly [number, number];
  /** Orden de pintado (menor = más al fondo). Por defecto, la posición en la lista. */
  z?: number;
  shapes?: ShapeDef[];
  halos?: HaloDef[];
}

/** Fotograma clave: desviaciones respecto al reposo en el instante `t` (0–1). */
export interface Key {
  t: number;
  /** Grados; positivo = sentido horario en pantalla. */
  rot?: number;
  x?: number;
  y?: number;
  sx?: number;
  sy?: number;
  /** Atajo: fija sx y sy a la vez. */
  s?: number;
  alpha?: number;
  /** Curva con la que se llega a esta clave desde la anterior. */
  ease?: EasingName;
}

/** Eventos con significado para la arena; se admiten otros nombres. */
export const CLIP_EVENTS = ['hit', 'gone', 'step', 'swing', 'fire', 'land', 'pop'] as const;
export type ClipEventName = (typeof CLIP_EVENTS)[number] | (string & {});

export interface ClipEvent {
  /** Instante normalizado (0–1). */
  t: number;
  name: ClipEventName;
}

export interface ClipDef {
  /** Duración en ms a velocidad 1. */
  duration: number;
  loop?: boolean;
  /** Al terminar (sin bucle) se queda en el último fotograma en vez de volver al clip de fondo. */
  hold?: boolean;
  tracks: Record<string, Key[]>;
  events?: ClipEvent[];
  /** Peso de la respiración durante el clip (0–1). Por defecto 1. */
  breath?: number;
  /** Peso de la mirada durante el clip (0–1). Por defecto 1. */
  look?: number;
  /** ¿Parpadea durante el clip? Por defecto sí. */
  blink?: boolean;
}

export interface BreathDef {
  x?: number;
  y?: number;
  rot?: number;
  /** Variación de escala: 0.03 = ±3 %. */
  sx?: number;
  sy?: number;
  /** Desfase en vueltas (0–1) respecto al resto de huesos. */
  phase?: number;
}

export interface LookDef {
  /** Desplazamiento máximo (unidades) al mirar del todo a un lado / arriba-abajo. */
  x?: number;
  y?: number;
  /** Giro máximo (grados) al mirar del todo a un lado. */
  rot?: number;
}

export interface SwayDef {
  /** Grados de balanceo por cada casilla/segundo de velocidad horizontal. */
  amount: number;
  /** Ídem para la velocidad vertical (saltos). Por defecto 0. */
  lift?: number;
  /** Rigidez del muelle (por defecto 170) y amortiguación (por defecto 9). */
  stiffness?: number;
  damping?: number;
  /** Tope de giro en grados (por defecto 40). */
  max?: number;
}

export interface ProcDef {
  breath?: { /** ms por respiración; por defecto 2600. */ period?: number; bones: Record<string, BreathDef> };
  blink?: { bones: string[]; /** Intervalo aleatorio entre parpadeos [mín, máx] en ms. */ every?: readonly [number, number] };
  look?: Record<string, LookDef>;
  sway?: Record<string, SwayDef>;
}

export interface AnchorDef {
  bone: string;
  /** Posición absoluta en la pose de reposo. */
  x: number;
  y: number;
}

export interface RigDef {
  /** Identificador para depurar ('chispa'). */
  id: string;
  piece: PieceType;
  /** Alto aproximado en unidades (para colocar efectos y textos sobre la cabeza). */
  height: number;
  /** Grosor del contorno de silueta en unidades (la mitad queda por fuera). Por defecto 6.5. */
  rim?: number;
  bones: BoneDef[];
  proc?: ProcDef;
  anchors?: Record<string, AnchorDef>;
  clips: Partial<Record<ClipName, ClipDef>> & Record<string, ClipDef | undefined>;
}
