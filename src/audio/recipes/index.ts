/**
 * Tabla de recetas: una por cada SfxId. El tipo `Record<SfxId, Recipe>` hace que el proyecto
 * no compile si a algún identificador le falta su receta.
 */
import type { SfxId } from '../../shared/sfx';
import { ARENA } from './arena';
import { EVENTS } from './events';
import { INTERFACE } from './interface';
import { PIECES } from './pieces';
import { SOCIAL } from './social';
import type { Recipe } from './types';

export type { Recipe } from './types';

export const RECIPES: Record<SfxId, Recipe> = {
  ...INTERFACE,
  ...PIECES,
  ...ARENA,
  ...EVENTS,
  ...SOCIAL,
};
