// Archivo temporal de exploración (se borra antes de entregar).
import { readFileSync, writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { play, playGame } from './testkit';
import type { Step } from './testkit';

function fmt(step: Step): string {
  const evs = step.events.map((e) => {
    const parts = [`${e.id}(${e.intensity})`];
    if (e.actor) parts.push(`a=${e.actor}`);
    if (e.partner) parts.push(`p=${e.partner}`);
    if (e.targets.length) parts.push(`t=${e.targets.join(',')}`);
    if (e.through) parts.push(`thr=${e.through.join(',')}`);
    if (e.lines) parts.push(`l=${e.lines.map((l) => l.from + '>' + l.to).join(',')}`);
    if (e.by !== step.move.color) parts.push(`by=${e.by}`);
    return parts.join(' ');
  });
  return `${step.move.ply}.${step.move.san}: ${evs.length ? evs.join(' ; ') : '-'}`;
}

it('scratch', () => {
  const lines = readFileSync('/tmp/tactics/cases.txt', 'utf8').split('\n');
  const out: string[] = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) {
      out.push(line);
      continue;
    }
    try {
      const [head, tail] = line.split('|').map((x) => x.trim());
      if (head === 'GAME') {
        const steps = playGame(tail);
        for (const s of steps) if (s.events.length) out.push('   ' + fmt(s));
      } else if (head.startsWith('ALL ')) {
        const steps = play(head.slice(4), tail.split(/\s+/));
        for (const s of steps) out.push('   ' + fmt(s));
      } else {
        const steps = play(head, tail.split(/\s+/));
        out.push(fmt(steps[steps.length - 1]) + '    <= ' + line);
      }
    } catch (err) {
      out.push(`ERROR ${(err as Error).message}   <= ${line}`);
    }
  }
  writeFileSync('/tmp/tactics/out.txt', out.join('\n') + '\n');
});
