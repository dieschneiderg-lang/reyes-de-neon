// Servicios únicos de la app: perfil guardado, audio, vibración, compartir,
// pantalla encendida e instalación. Todas las pantallas importan de aquí.
import { computed, effect, signal } from '@preact/signals';
import { createAudio } from '../audio';
import { ProfileStore, type EloView, type Profile, type Settings } from '../meta';
import { BOARD_THEMES, CLASSIC_PALETTES, type BoardTheme, type ClassicPalette } from '../shared/themes';

// ── Perfil ────────────────────────────────────────────────────────────────────

/** Almacén del perfil (localStorage). Para escribir: `store.setName(...)`, `store.applyMatch(...)`… */
export const store = new ProfileStore();

/** Perfil reactivo: léelo con `profile.value` dentro de componentes. */
export const profile = signal<Profile>(store.get());
store.subscribe((p) => {
  profile.value = p;
});

export const settings = computed<Settings>(() => profile.value.settings);

/** Elo de partidas para enseñar (redondeado, con «?» si es provisional). Se recalcula con el perfil. */
export const elo = computed<EloView>(() => {
  void profile.value; // dependencia: cambia con cada partida
  return store.elo();
});

/** Tema de tablero equipado. */
export const equippedTheme = computed<BoardTheme>(
  () => BOARD_THEMES[profile.value.equipped.theme] ?? BOARD_THEMES.neon,
);

/** Estilo del tablero: 'arena' (guerreros) o 'classic' (2D plano, para entrenar). */
export const boardStyle = computed(() => settings.value.boardStyle);

/** Colores del tablero clásico. */
export const classicPalette = computed<ClassicPalette>(() => CLASSIC_PALETTES[settings.value.classicPalette] ?? CLASSIC_PALETTES.madera);

const systemReducedMotion = signal(false);
if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
  const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
  systemReducedMotion.value = mq.matches;
  mq.addEventListener?.('change', (e) => {
    systemReducedMotion.value = e.matches;
  });
}

/** Menos movimiento: lo pide el sistema o el ajuste del juego. */
export const reducedMotion = computed<boolean>(() => settings.value.reducedMotion || systemReducedMotion.value);

// ── Audio ─────────────────────────────────────────────────────────────────────

export const audio = createAudio({
  volumes: { sfx: store.get().settings.sfxVolume, music: store.get().settings.musicVolume },
});

effect(() => {
  const s = settings.value;
  audio.setVolumes({ sfx: s.sfxVolume, music: s.musicVolume });
});

let audioHooksInstalled = false;

/** Instala el desbloqueo de audio en el primer toque y la pausa al ir a segundo plano. Llamar una vez. */
export function installAudioHooks(): void {
  if (audioHooksInstalled || typeof window === 'undefined') return;
  audioHooksInstalled = true;
  const unlock = (): void => {
    void audio.unlock().catch(() => undefined);
    if (audio.unlocked) {
      window.removeEventListener('pointerdown', unlock, true);
      window.removeEventListener('keydown', unlock, true);
    }
  };
  window.addEventListener('pointerdown', unlock, true);
  window.addEventListener('keydown', unlock, true);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) audio.suspend();
    else audio.resume();
  });
}

// ── Vibración ─────────────────────────────────────────────────────────────────

const HAPTICS = {
  tap: 8,
  select: 6,
  move: 12,
  capture: [14, 30, 22],
  check: [10, 40, 10, 40, 30],
  error: [30, 40, 30],
  win: [20, 50, 20, 50, 60],
  lose: [60, 80, 40],
  tactic: [8, 24, 16],
} as const;

export type HapticId = keyof typeof HAPTICS;

/** Vibración corta (si el teléfono lo permite y el ajuste está activo). iOS Safari no vibra. */
export function haptic(id: HapticId): void {
  if (!settings.value.haptics) return;
  try {
    const pattern = HAPTICS[id];
    navigator.vibrate?.(typeof pattern === 'number' ? pattern : [...pattern]);
  } catch {
    // sin soporte
  }
}

// ── Compartir ─────────────────────────────────────────────────────────────────

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch {
      return false;
    }
  }
}

/** Abre el menú de compartir del teléfono; si no existe, copia el enlace. */
export async function share(data: { title?: string; text?: string; url: string }): Promise<'shared' | 'copied' | 'cancelled' | 'failed'> {
  if (typeof navigator.share === 'function') {
    try {
      await navigator.share(data);
      return 'shared';
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return 'cancelled';
    }
  }
  return (await copyText(data.url)) ? 'copied' : 'failed';
}

// ── Pantalla encendida ────────────────────────────────────────────────────────

interface WakeLockSentinelLike {
  release(): Promise<void>;
}
let wakeWanted = false;
let wakeSentinel: WakeLockSentinelLike | null = null;

async function acquireWake(): Promise<void> {
  if (!wakeWanted || wakeSentinel || document.hidden) return;
  try {
    const wl = (navigator as Navigator & { wakeLock?: { request(type: 'screen'): Promise<WakeLockSentinelLike> } }).wakeLock;
    wakeSentinel = (await wl?.request('screen')) ?? null;
  } catch {
    wakeSentinel = null;
  }
}

/** Mantiene la pantalla encendida durante la partida. */
export function keepAwake(on: boolean): void {
  wakeWanted = on;
  if (on) {
    void acquireWake();
  } else if (wakeSentinel) {
    void wakeSentinel.release().catch(() => undefined);
    wakeSentinel = null;
  }
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) wakeSentinel = null;
    else void acquireWake();
  });
}

// ── Instalación (PWA) ─────────────────────────────────────────────────────────

interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}
let deferredInstall: InstallPromptEvent | null = null;

/** `true` cuando el navegador ofrece instalar la app (Android/escritorio con Chrome). */
export const canInstall = signal(false);

/** `true` si ya se abrió como app instalada. */
export const isStandalone =
  typeof window !== 'undefined' &&
  (window.matchMedia?.('(display-mode: standalone)').matches === true ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true);

/** iPhone/iPad en Safari sin instalar: hay que explicar «Compartir → Añadir a pantalla de inicio». */
export const needsIosInstallHint =
  typeof navigator !== 'undefined' &&
  /iphone|ipad|ipod/i.test(navigator.userAgent) &&
  !isStandalone;

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstall = e as InstallPromptEvent;
    canInstall.value = true;
  });
  window.addEventListener('appinstalled', () => {
    deferredInstall = null;
    canInstall.value = false;
  });
}

export async function promptInstall(): Promise<boolean> {
  const ev = deferredInstall;
  if (!ev) return false;
  deferredInstall = null;
  canInstall.value = false;
  try {
    await ev.prompt();
    return (await ev.userChoice).outcome === 'accepted';
  } catch {
    return false;
  }
}

// ── Avisos (toasts) ───────────────────────────────────────────────────────────

export type ToastTone = 'info' | 'good' | 'bad';
export interface ToastItem {
  id: number;
  text: string;
  tone: ToastTone;
}
export const toasts = signal<ToastItem[]>([]);
let toastSeq = 0;

/** Muestra un aviso breve en la parte superior. */
export function toast(text: string, tone: ToastTone = 'info', ms = 2600): void {
  const id = ++toastSeq;
  toasts.value = [...toasts.value.slice(-2), { id, text, tone }];
  setTimeout(() => {
    toasts.value = toasts.value.filter((t) => t.id !== id);
  }, ms);
}

// ───────────────────────── App nativa (APK) ─────────────────────────

/** Dirección pública del juego: la que se comparte cuando la app corre empaquetada (APK). */
export const PUBLIC_URL = 'https://dieschneiderg-lang.github.io/reyes-de-neon/';

/** true dentro del APK (WebView de Capacitor), donde `location` es una dirección interna. */
export function isNativeApp(): boolean {
  const cap = (globalThis as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  return cap?.isNativePlatform?.() === true;
}

/** Base para los enlaces de sala: en el APK la web pública; en el navegador, la página actual. */
export function shareBaseUrl(): string {
  return isNativeApp() ? PUBLIC_URL : window.location.href;
}
