/** Genera src/stage/play/fixtures/sample-game.json (ejecutar con `node dev/stage/make-fixture.mjs`; Node ≥ 22.18 entiende el .ts importado). */
import { writeFileSync } from 'node:fs';
const { buildRecords, SAMPLE_SANS } = await import('./sample-game.ts');

const url = new URL('../../src/stage/play/fixtures/sample-game.json', import.meta.url);
writeFileSync(url, JSON.stringify(buildRecords(SAMPLE_SANS), null, 1) + '\n');
console.log('escrito', url.pathname);
