/**
 * Coreografías de las 50 tácticas. La Stage llama a installChoreographies() al crearse (una sola
 * vez por página, sin más efectos que rellenar el registro de play/choreography.ts):
 *   1. las genéricas por categoría (./defaults.ts, capa 'default');
 *   2. las propias de cada grupo (capa 'defined', pisan a las genéricas):
 *        ./especiales-jaques.ts  'especial' y 'jaque'
 *        ./mates.ts              'mate' + 'ahogado'
 *        ./ataques-lineas.ts     'ataque' y 'linea'
 *        ./material-estilo.ts    'material', 'peon', 'final' (menos ahogado) y 'estilo'
 * registerChoreography() (API pública) sigue pisándolo todo, se llame antes o después.
 */
import { registerDefaults } from './defaults';
import { register as registerAtaquesLineas } from './ataques-lineas';
import { register as registerEspecialesJaques } from './especiales-jaques';
import { register as registerMaterialEstilo } from './material-estilo';
import { register as registerMates } from './mates';

let installed = false;

export function installChoreographies(): void {
  if (installed) return;
  installed = true;
  registerDefaults();
  for (const register of [registerEspecialesJaques, registerMates, registerAtaquesLineas, registerMaterialEstilo]) {
    try {
      register();
    } catch (err) {
      // Un grupo roto no deja sin coreografías a los demás (sus tácticas siguen con la genérica).
      console.warn('[stage] un grupo de coreografías no se pudo registrar', err);
    }
  }
}

export { defaultChoreography } from './defaults';
