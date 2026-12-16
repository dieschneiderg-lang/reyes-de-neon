import type { Kit } from '../kit';

/** Una receta construye, con el kit, todos los nodos de un efecto ya programados en el tiempo. */
export type Recipe = (k: Kit) => void;
