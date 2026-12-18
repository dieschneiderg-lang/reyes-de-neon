/**
 * Política de mezcla de repasos con ejercicios nuevos.
 *
 *  - Modo «Al azar» (`mixed`): cada `REVIEW_EVERY` ejercicios, uno es un repaso vencido (si hay alguno).
 *    Ejemplo con 1 de cada 4: nuevo, nuevo, nuevo, REPASO, nuevo, nuevo, nuevo, REPASO…
 *    Si no hay repasos vencidos se sirve un nuevo y el contador sigue (el siguiente hueco vuelve a probar).
 *  - Modo «Solo repasos» (`reviews`): solo vencidos; cuando se acaban, `done`.
 *  - Modo por tema (`new`): nunca repasos (el jugador eligió un tema concreto).
 *
 * Puro: quien llama guarda el `ReviewMixer` (por sesión de práctica, en memoria) y consulta el store.
 */

export const REVIEW_EVERY = 4;

export type PracticeMode = 'mixed' | 'reviews' | 'new';

export type NextSource = { kind: 'review'; gi: number } | { kind: 'new' } | { kind: 'done' };

export class ReviewMixer {
  /** Ejercicios servidos desde el último repaso. */
  private sinceReview = 0;

  constructor(
    readonly mode: PracticeMode,
    private readonly every: number = REVIEW_EVERY,
  ) {}

  /**
   * Decide de dónde sale el siguiente ejercicio.
   * @param nextDue el siguiente repaso vencido (PracticeStore.nextDueReview(exclude)), o null.
   */
  next(nextDue: number | null): NextSource {
    if (this.mode === 'reviews') return nextDue === null ? { kind: 'done' } : { kind: 'review', gi: nextDue };
    if (this.mode === 'mixed' && nextDue !== null && this.sinceReview >= this.every - 1) {
      this.sinceReview = 0;
      return { kind: 'review', gi: nextDue };
    }
    this.sinceReview++;
    return { kind: 'new' };
  }
}
