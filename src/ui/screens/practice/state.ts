// Servicios de la práctica: progreso guardado (reactivo), banco de ejercicios y su índice.
import { signal } from '@preact/signals';
import { PracticeStore, PuzzleBank, createFetchLoader, isPuzzleThemeId, type PracticeState, type PuzzleIndex, type PuzzleThemeId } from '../../../practice';

export const practiceStore = new PracticeStore();

/** Progreso reactivo: léelo con `practice.value`. */
export const practice = signal<PracticeState>(practiceStore.get());
practiceStore.subscribe((s) => {
  practice.value = s;
});

export const bank = new PuzzleBank(createFetchLoader());

/** Índice de ejercicios (cantidades por tema y total); null hasta que llega. */
export const puzzleIndex = signal<PuzzleIndex | null>(null);
export const indexError = signal(false);

export function loadIndex(): void {
  indexError.value = false;
  bank
    .index()
    .then((idx) => {
      puzzleIndex.value = idx;
      // Los trozos alrededor de tu nivel, ya en camino.
      bank.prefetch(practiceStore.get().rating);
    })
    .catch(() => {
      indexError.value = true;
    });
}

export function asTheme(x: string | null): PuzzleThemeId | null {
  return x !== null && isPuzzleThemeId(x) ? x : null;
}

/** Número con separador de miles a la española (26.786). */
export function fmtInt(n: number): string {
  const s = String(Math.round(n));
  if (Math.abs(n) < 10000) return s;
  return s.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}
