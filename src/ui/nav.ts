// Navegación de la app: una pila de rutas en memoria, enlazada al botón «atrás»
// del teléfono mediante la History API (la URL no cambia: la app vive en una sola página).
import { computed, signal } from '@preact/signals';
import type { NetSession, StartInfo } from '../net';
import type { BotLevel, Color, TimeControlId } from '../shared/types';

/** Cómo arranca una partida. La pantalla de partida recibe esto y crea su GameController. */
export type GameSetup =
  | { mode: 'bot'; level: BotLevel; timeControl: TimeControlId; color: Color | 'random' }
  | {
      mode: 'online';
      /** Sesión ya conectada; desde aquí la partida es su dueña (debe llamar a `leave()` al salir). */
      session: NetSession;
      /** El evento `start` que recibió la sala. */
      start: StartInfo;
      /** `Date.now()` en el instante en que llegó `start` (para descontar `startsInMs`). */
      receivedAt: number;
    };

/** Partida para el análisis (pantalla `review`): desde el final de una partida o desde el historial. */
export interface ReviewSetup {
  /** Jugadas en UCI desde `startFen` (o la posición inicial). */
  moves: string[];
  startFen?: string;
  /** Tu color: orienta el tablero y decide cuáles son «tus» errores. */
  myColor: Color;
  names: Record<Color, string>;
}

export type Route =
  | { name: 'home' }
  /**
   * Sala online. `mode: 'host'` crea una sala y espera al rival; `mode: 'join'` pide un código.
   * `join`: código que llega por enlace (`#sala=CODE`) para unirse directamente (implica modo join).
   */
  | { name: 'lobby'; mode?: 'host' | 'join'; join?: string }
  | { name: 'match'; game: GameSetup }
  | { name: 'squad' }
  | { name: 'book' }
  | { name: 'profile' }
  | { name: 'settings' }
  /**
   * Práctica de ejercicios. Sin `play`: la pantalla principal (rating, temas…). Con `play`: un ejercicio
   * tras otro; `theme` null = al azar (como Lichess), o el id de tema de Lichess elegido.
   */
  | { name: 'practice'; play?: { theme: string | null; reviews?: boolean } }
  /** Centro de entrenamiento: ejercicios, finales, aperturas y tu última partida. */
  | { name: 'training' }
  /** Finales teóricos. Sin `id`: la lista. `review`: se sirve como repaso de la cola (cuenta para el SRS). */
  | { name: 'endgames'; id?: string; review?: boolean }
  /** Entrenador de aperturas: pestañas Entrenar, Mi repertorio y Explorador. */
  | { name: 'openings'; tab?: 'train' | 'rep' | 'explore' }
  /** Análisis de una partida con Stockfish (tablero clásico siempre). */
  | { name: 'review'; game: ReviewSetup };

export type RouteName = Route['name'];

const stack = signal<Route[]>([{ name: 'home' }]);

/** Ruta visible. */
export const route = computed<Route>(() => stack.value[stack.value.length - 1] ?? { name: 'home' });

/** Cambia en cada navegación: úsalo como `key` para remontar pantallas. */
export const navSerial = signal(0);

type BackGuard = () => boolean;
let backGuard: BackGuard | null = null;

/**
 * Registra un guardián del botón «atrás». Si devuelve `true`, la navegación se cancela
 * (p. ej. la partida abre «¿Rendirte y salir?»). Devuelve la función para quitarlo.
 */
export function setBackGuard(guard: BackGuard | null): () => void {
  backGuard = guard;
  return () => {
    if (backGuard === guard) backGuard = null;
  };
}

const hasHistory = typeof window !== 'undefined' && typeof window.history?.pushState === 'function';

function pushHistory(): void {
  if (!hasHistory) return;
  try {
    window.history.pushState({ rdn: stack.value.length }, '');
  } catch {
    // Algunos navegadores limitan pushState; la navegación interna sigue funcionando.
  }
}

/** Abre una pantalla encima de la actual. Con `replace`, sustituye a la actual. */
export function go(next: Route, opts: { replace?: boolean } = {}): void {
  if (opts.replace) {
    stack.value = [...stack.value.slice(0, -1), next];
  } else {
    stack.value = [...stack.value, next];
    pushHistory();
  }
  navSerial.value++;
}

function pop(): void {
  if (stack.value.length > 1) {
    stack.value = stack.value.slice(0, -1);
    navSerial.value++;
  }
}

/** Vuelve a la pantalla anterior (respeta el guardián salvo `force`). */
export function back(opts: { force?: boolean } = {}): void {
  if (!opts.force && backGuard?.()) return;
  if (stack.value.length <= 1) return;
  if (hasHistory && window.history.state && typeof window.history.state.rdn === 'number') {
    skipGuardOnce = true;
    window.history.back(); // dispara popstate → pop()
  } else {
    pop();
  }
}

/** Vacía la pila y deja solo `next` (p. ej. al terminar una partida: volver al inicio). */
export function resetTo(next: Route = { name: 'home' }): void {
  stack.value = [next];
  navSerial.value++;
}

let skipGuardOnce = false;

if (hasHistory) {
  window.addEventListener('popstate', () => {
    const skip = skipGuardOnce;
    skipGuardOnce = false;
    if (!skip && backGuard?.()) {
      pushHistory(); // se canceló: restauramos la entrada consumida
      return;
    }
    pop();
  });
}
