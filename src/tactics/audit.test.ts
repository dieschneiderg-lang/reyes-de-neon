/// <reference types="node" />
/**
 * Auditoría manual (no corre por defecto): juega cientos de partidas y vuelca cada evento
 * detectado con su posición, para revisar a mano la tasa de aciertos de cada id.
 *
 *   TACTICS_AUDIT=1 npx vitest run src/tactics/audit.test.ts
 *
 * Deja el volcado en $TACTICS_AUDIT_OUT (por defecto /tmp/tactics-audit.txt).
 */
import { writeFileSync } from 'node:fs';
import process from 'node:process';
import { describe, it } from 'vitest';
import { TACTIC_IDS } from '../shared/tactics';
import type { TacticEvent, TacticId } from '../shared/tactics';
import { syntheticGame } from './testkit';

function fmt(e: TacticEvent): string {
  const parts = [`${e.id}(${e.intensity})`, `by=${e.by}`];
  if (e.actor) parts.push(`a=${e.actor}`);
  if (e.partner) parts.push(`p=${e.partner}`);
  if (e.targets.length > 0) parts.push(`t=${e.targets.join(',')}`);
  if (e.through) parts.push(`thr=${e.through.join(',')}`);
  if (e.lines) parts.push(`l=${e.lines.map((l) => `${l.from}>${l.to}`).join(',')}`);
  return parts.join(' ');
}

describe.skipIf(!process.env.TACTICS_AUDIT)('tactics: auditoría', () => {
  it('vuelca los eventos de cientos de partidas', () => {
    const games = Number(process.env.TACTICS_AUDIT_GAMES ?? 240);
    const byId = new Map<TacticId, string[]>();
    for (const id of TACTIC_IDS) byId.set(id, []);
    for (let g = 0; g < games; g++) {
      const mode = g % 3 === 0 ? 'random' : 'greedy';
      const steps = syntheticGame(1000 + g, mode);
      for (const s of steps) {
        for (const e of s.events) {
          byId.get(e.id)?.push(`[g${g} ${mode}] ${s.ctx.fenBefore} | ${s.move.san} | ${fmt(e)} | all=${s.ids.join(',')}`);
        }
      }
    }
    const out: string[] = [];
    for (const id of TACTIC_IDS) out.push(`== ${id}: ${byId.get(id)?.length ?? 0}`);
    for (const id of TACTIC_IDS) {
      out.push(`\n######## ${id}`);
      out.push(...(byId.get(id) ?? []));
    }
    writeFileSync(process.env.TACTICS_AUDIT_OUT ?? '/tmp/tactics-audit.txt', out.join('\n'));
  });
});
