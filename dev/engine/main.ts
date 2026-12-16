/** Página de prueba manual del motor: usa BotEngine con un Web Worker real. */
import { BotEngine } from '../../src/engine';

declare global {
  interface Window {
    /** Ganchos para el script de Playwright (scripts/…/check.cjs). */
    devEngine: { bot: BotEngine; BotEngine: typeof BotEngine };
  }
}

const out = document.getElementById('out') as HTMLPreElement;
const levelSelect = document.getElementById('level') as HTMLSelectElement;
const bot = new BotEngine();
window.devEngine = { bot, BotEngine };

const log = (text: string): void => {
  out.textContent = text;
};

document.getElementById('think')?.addEventListener('click', () => {
  const level = Number(levelSelect.value) as 1 | 2 | 3 | 4;
  log('pensando…');
  bot
    .think({ moves: ['e2e4', 'e7e5'], level, clockMs: 60_000, incMs: 0 })
    .then((r) => log(JSON.stringify(r, null, 2)))
    .catch((e: Error) => log(`${e.name}: ${e.message}`));
});

document.getElementById('long')?.addEventListener('click', () => {
  log('pensando…');
  bot
    .think({ moves: [], level: 4, clockMs: 180_000, incMs: 0 })
    .then((r) => log(JSON.stringify(r)))
    .catch((e: Error) => log(`${e.name}: ${e.message}`));
  setTimeout(() => bot.cancel(), 150);
});
