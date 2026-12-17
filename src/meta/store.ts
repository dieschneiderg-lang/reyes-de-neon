/**
 * ProfileStore: el perfil en memoria + su copia en el teléfono.
 *
 *  - El almacenamiento se inyecta (en el navegador, localStorage). Si no hay, o falla, todo
 *    sigue funcionando en memoria: nunca lanza por culpa del almacenamiento.
 *  - El perfil es inmutable: cada cambio crea un objeto nuevo (congelado) y avisa a los suscriptores.
 *  - Se escribe en el momento, pero solo si el JSON resultante es distinto del que ya hay guardado.
 *  - Antes de cada cambio se mira si OTRA pestaña (o la PWA instalada) ha guardado algo más nuevo
 *    y, si es así, se parte de ahí: dos ventanas abiertas no se pisan el progreso.
 */
import type { BoardThemeId } from '../shared/themes';
import type { BotLevel, PlayerInfo, TimeControlId } from '../shared/types';
import { eloView } from './elo';
import type { EloView } from './elo';
import { previewDeltas, resolveMatch, trophyContext } from './match';
import type { MatchOutcomeInput, MatchRewards } from './match';
import { randomDefaultName, sanitizeName } from './names';
import {
  createProfile,
  isBotLevel,
  isTimeControlId,
  loadProfile,
  mergeSettings,
  parseProfileData,
  profileFromData,
  timestamp,
} from './profile';
import type { Profile, ProfileEnv, Settings } from './profile';
import { isBoardThemeId } from './unlocks';

/** El trozo de la API de Storage que hace falta. `localStorage` lo cumple. */
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/**
 * Clave por defecto. Lleva el nombre del juego porque en GitHub Pages todos los proyectos de
 * un mismo usuario comparten origen (usuario.github.io) y, por tanto, localStorage.
 */
export const DEFAULT_STORAGE_KEY = 'reyes-de-neon:perfil';

export interface ProfileStoreOptions {
  /** Sin indicar: localStorage si existe. `null`: solo memoria. */
  storage?: StorageLike | null;
  key?: string;
  now?: () => number;
  random?: () => number;
}

/** localStorage si está y se deja usar. Solo se consulta al crear un store, nunca al importar. */
function detectLocalStorage(): StorageLike | null {
  try {
    // Leer la propiedad ya puede lanzar (cookies bloqueadas, iframes aislados).
    const candidate = (globalThis as { localStorage?: Partial<StorageLike> | null }).localStorage;
    if (
      candidate &&
      typeof candidate.getItem === 'function' &&
      typeof candidate.setItem === 'function' &&
      typeof candidate.removeItem === 'function'
    ) {
      return candidate as StorageLike;
    }
  } catch {
    // Sin acceso: se juega en memoria.
  }
  return null;
}

function deepFreeze<T>(value: T): T {
  // Lo ya congelado viene de un perfil anterior (se comparte estructura): no hace falta bajar.
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}

export class ProfileStore {
  private profile: Profile;
  private readonly storage: StorageLike | null;
  private readonly key: string;
  private readonly env: ProfileEnv;
  private readonly listeners = new Set<(profile: Profile) => void>();
  /** El texto que nos consta que hay guardado (null = nada). */
  private saved: string | null = null;
  /** Hay cambios en memoria que no se han podido guardar. */
  private unsaved = false;

  constructor(opts: ProfileStoreOptions = {}) {
    const options = opts ?? {};
    this.storage = options.storage === undefined ? detectLocalStorage() : options.storage;
    this.key = typeof options.key === 'string' && options.key !== '' ? options.key : DEFAULT_STORAGE_KEY;
    this.env = {
      now: typeof options.now === 'function' ? options.now : Date.now,
      random: typeof options.random === 'function' ? options.random : Math.random,
    };

    const raw = this.read();
    this.saved = raw;
    let profile: Profile;
    try {
      profile = loadProfile(raw, this.env);
    } catch {
      // No debería pasar (loadProfile ya aguanta cualquier dato), pero arrancar es lo primero.
      profile = createProfile(this.env);
    }
    this.profile = deepFreeze(profile);
    // Perfil nuevo o reparado: se guarda ya, para que el nombre y el id no cambien en cada arranque.
    this.persist();
  }

  /** El perfil actual. Inmutable (congelado): cada cambio produce un objeto nuevo. */
  get(): Profile {
    return this.profile;
  }

  /**
   * Avisa tras cada cambio con el perfil nuevo (no llama al suscribirse: para el valor actual, `get()`).
   * Devuelve la función para desuscribirse.
   */
  subscribe(fn: (p: Profile) => void): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  /** Saneado: recorta, máx. 16 caracteres, sin caracteres de control; vacío → nombre por defecto. */
  setName(name: string): void {
    this.update((profile) => {
      const clean = sanitizeName(name) || randomDefaultName(this.env.random);
      return clean === profile.name ? profile : { ...profile, name: clean };
    });
  }

  /** Solo se aplican los campos válidos del parche (volúmenes acotados a 0–1). */
  updateSettings(patch: Partial<Settings>): void {
    this.update((profile) => {
      const settings = mergeSettings(profile.settings, patch);
      return settings === profile.settings ? profile : { ...profile, settings };
    });
  }

  /** Devuelve false (y no cambia nada) si el tema no está desbloqueado. */
  equipTheme(id: BoardThemeId): boolean {
    return this.transact((profile) => {
      if (!isBoardThemeId(id) || !profile.unlocked.themes.includes(id)) return [profile, false];
      return [profile.equipped.theme === id ? profile : { ...profile, equipped: { theme: id } }, true];
    });
  }

  /** Recuerda lo último elegido en el menú para proponerlo la próxima vez. */
  setLastChoices(patch: { timeControl?: TimeControlId; botLevel?: BotLevel }): void {
    this.update((profile) => {
      const choices = patch ?? {};
      const lastTimeControl = isTimeControlId(choices.timeControl) ? choices.timeControl : profile.lastTimeControl;
      const lastBotLevel = isBotLevel(choices.botLevel) ? choices.botLevel : profile.lastBotLevel;
      return lastTimeControl === profile.lastTimeControl && lastBotLevel === profile.lastBotLevel
        ? profile
        : { ...profile, lastTimeControl, lastBotLevel };
    });
  }

  markTutorialSeen(): void {
    this.update((profile) => (profile.tutorialSeen ? profile : { ...profile, tutorialSeen: true }));
  }

  /** Registra una partida terminada y devuelve lo que ha supuesto (para la pantalla de resultado). */
  applyMatch(input: MatchOutcomeInput): MatchRewards {
    return this.transact((profile) => {
      const result = resolveMatch(profile, input, timestamp(this.env));
      return [result.profile, result.rewards];
    });
  }

  /**
   * Trofeos que daría cada resultado AHORA contra ese rival, con signo y ya recortados
   * (suelo de 0, topes del bot): p. ej. { win: 30, loss: -18, draw: 0 }.
   */
  previewTrophies(input: Pick<MatchOutcomeInput, 'mode' | 'botLevel' | 'opponent'>): {
    win: number;
    loss: number;
    draw: number;
  } {
    return previewDeltas(this.profile, trophyContext(this.profile, input));
  }

  /** Cómo se presenta este jugador ante el rival (con su Elo y el RD de hoy). */
  playerInfo(): PlayerInfo {
    const elo = this.elo();
    return { name: this.profile.name, trophies: this.profile.trophies, rating: elo.rating, ratingRd: elo.rd };
  }

  /** El Elo para enseñar: redondeado, con el RD de hoy (crece si llevas tiempo sin jugar). */
  elo(): EloView {
    return eloView(this.profile.elo, timestamp(this.env));
  }

  /** Borrón y cuenta nueva: perfil recién estrenado (progreso, ajustes, nombre e id incluidos). */
  reset(): void {
    if (this.storage) {
      try {
        // Primero se borra: si después no se pudiera escribir, al menos lo viejo no resucita.
        this.storage.removeItem(this.key);
        this.saved = null;
      } catch {
        // Se intentará sobrescribir igualmente.
      }
    }
    this.profile = deepFreeze(createProfile(this.env));
    this.persist();
    this.notify();
  }

  // ── Interno ─────────────────────────────────────────────────────────────────

  private update(change: (current: Profile) => Profile): void {
    this.transact((profile) => [change(profile), undefined]);
  }

  /**
   * Único camino por el que cambia el perfil: sincroniza con lo guardado, aplica el cambio y,
   * solo si el perfil resultante es otro objeto, congela, guarda y avisa.
   */
  private transact<T>(change: (current: Profile) => readonly [Profile, T]): T {
    const before = this.profile;
    this.pull();
    const [next, result] = change(this.profile);
    if (next !== before) {
      this.profile = deepFreeze(next);
      this.persist();
      this.notify();
    }
    return result;
  }

  private read(): string | null {
    if (!this.storage) return null;
    try {
      const raw: unknown = this.storage.getItem(this.key);
      return typeof raw === 'string' ? raw : null;
    } catch {
      return null;
    }
  }

  /**
   * Si lo guardado ya no es lo que escribimos nosotros, otra ventana ha avanzado: se adopta.
   * No se adopta nada si tenemos cambios sin guardar (se perderían) ni si lo guardado es ilegible.
   */
  private pull(): void {
    if (!this.storage || this.unsaved) return;
    const raw = this.read();
    if (raw === null || raw === this.saved) return;
    const data = parseProfileData(raw);
    if (!data) return;
    try {
      this.profile = deepFreeze(profileFromData(data, this.env));
      this.saved = raw;
    } catch {
      // Nos quedamos con lo que hay en memoria.
    }
  }

  private persist(): void {
    if (!this.storage) return;
    const json = JSON.stringify(this.profile);
    if (json === this.saved) {
      this.unsaved = false;
      return;
    }
    try {
      this.storage.setItem(this.key, json);
      // Hay almacenamientos que fallan sin avisar: se comprueba que de verdad quedó escrito.
      if (this.storage.getItem(this.key) !== json) throw new Error('la escritura no se ha conservado');
      this.saved = json;
      this.unsaved = false;
    } catch {
      // Modo privado, cuota llena…: se sigue en memoria y se reintenta en el próximo cambio.
      this.unsaved = true;
    }
  }

  private notify(): void {
    for (const listener of [...this.listeners]) {
      if (!this.listeners.has(listener)) continue; // se desuscribió durante este mismo aviso
      try {
        // Siempre el perfil vigente: un suscriptor anterior puede haberlo cambiado otra vez.
        listener(this.profile);
      } catch (err) {
        console.error('[meta] error en un suscriptor del perfil', err);
      }
    }
  }
}
