// Integración real: dos contextos de Chromium, WebRTC de verdad y PeerServer local.
// Uso: node scripts/peer-server.mjs & npx vite --port 5184 --strictPort & node dev/net/e2e.cjs (Playwright global).
const { chromium } = require('playwright');

const BASE = 'http://localhost:5184/dev/net.html?peerHost=localhost&peerPort=9184&peerPath=/&peerSecure=0';
const OPENING = ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'g8f6', 'd2d3', 'f8c5', 'e1g1', 'e8g8', 'c2c3', 'd7d6', 'a2a3', 'a7a6'];
const results = [];
const t0 = Date.now();
const el = () => ((Date.now() - t0) / 1000).toFixed(1) + 's';
function ok(name, cond, extra = '') {
  results.push({ name, ok: !!cond, extra });
  console.log(`${cond ? 'OK  ' : 'FAIL'} [${el()}] ${name} ${extra}`);
}

// Se inyecta antes de cargar la página: registra las RTCPeerConnection y permite «atascar» los
// canales de datos (se descartan los envíos) para simular un corte silencioso.
const INIT = () => {
  window.__pcs = [];
  window.__drop = false;
  const Orig = window.RTCPeerConnection;
  window.RTCPeerConnection = function (...args) {
    const pc = new Orig(...args);
    window.__pcs.push(pc);
    return pc;
  };
  window.RTCPeerConnection.prototype = Orig.prototype;
  const send = RTCDataChannel.prototype.send;
  RTCDataChannel.prototype.send = function (...args) {
    if (window.__drop) return;
    return send.apply(this, args);
  };
};

async function main() {
  const browser = await chromium.launch();
  const ctxA = await browser.newContext();
  const ctxB = await browser.newContext();
  await ctxA.addInitScript(INIT);
  await ctxB.addInitScript(INIT);
  const A = await ctxA.newPage();
  const B = await ctxB.newPage();
  for (const [p, n] of [[A, 'A'], [B, 'B']]) {
    p.on('pageerror', (e) => console.log(`[${n} pageerror]`, e.message));
    p.on('console', (m) => {
      if (m.type() === 'error' || m.type() === 'warning') console.log(`[${n} ${m.type()}]`, m.text().slice(0, 200));
    });
  }

  await A.goto(BASE + '&name=Ana&trophies=120');
  const tCreate = Date.now();
  const code = await A.evaluate(() => window.rdn.create('turbo'));
  ok('crear sala', /^[A-Z2-9]{5}$/.test(code), `código ${code} en ${Date.now() - tCreate} ms`);

  const link = await A.evaluate(() => document.getElementById('link').textContent);
  ok('link con #sala=', link.endsWith('#sala=' + code), link);

  const tJoin = Date.now();
  await B.goto(link.replace('name=', 'x=') + '');
  await B.evaluate(() => {}); // carga
  // B entra por el link (autojoin). Cambiamos el nombre para distinguirlos.
  await B.waitForFunction(() => window.rdn && window.rdn.net.status === 'connected', null, { timeout: 60_000 });
  await A.waitForFunction(() => window.rdn.game.gameId !== null, null, { timeout: 30_000 });
  await B.waitForFunction(() => window.rdn.game.gameId !== null, null, { timeout: 30_000 });
  ok('unirse por link (WebRTC)', true, `${Date.now() - tJoin} ms hasta conectado`);

  const ga = await A.evaluate(() => ({ ...window.rdn.game, opp: window.rdn.net.opponent, starts: window.rdn.log.filter((e) => e.type === 'start').map((e) => e.payload) }));
  const gb = await B.evaluate(() => ({ ...window.rdn.game, opp: window.rdn.net.opponent, starts: window.rdn.log.filter((e) => e.type === 'start').map((e) => e.payload) }));
  ok('misma partida y colores opuestos', ga.gameId === gb.gameId && ga.color !== gb.color, `A=${ga.color} B=${gb.color}`);
  ok('cuenta atrás sincronizada', ga.starts[0].startsInMs === 3000 && gb.starts[0].startsInMs <= 3000, `A ${ga.starts[0].startsInMs} ms, B ${gb.starts[0].startsInMs} ms`);
  ok('rival visto', ga.opp && gb.opp && gb.opp.name === 'Ana', `A ve ${JSON.stringify(ga.opp)}, B ve ${JSON.stringify(gb.opp)}`);
  await A.waitForTimeout(3200);

  const pages = { w: ga.color === 'w' ? A : B, b: ga.color === 'w' ? B : A };
  async function playPly(i) {
    const color = i % 2 === 0 ? 'w' : 'b';
    const mover = pages[color];
    const other = pages[color === 'w' ? 'b' : 'w'];
    const played = await mover.evaluate((u) => window.rdn.play(u), OPENING[i]);
    if (!played) throw new Error('no se pudo jugar ' + OPENING[i]);
    const t = Date.now();
    await other.waitForFunction((n) => window.rdn.game.moves.length === n, i + 1, { timeout: 90_000 });
    return Date.now() - t;
  }
  const lat = [];
  for (let i = 0; i < 10; i++) lat.push(await playPly(i));
  const ma = await A.evaluate(() => window.rdn.game.moves);
  const mb = await B.evaluate(() => window.rdn.game.moves);
  ok('10 jugadas intercambiadas', JSON.stringify(ma) === JSON.stringify(OPENING.slice(0, 10)) && JSON.stringify(ma) === JSON.stringify(mb), `entrega ${Math.min(...lat)}–${Math.max(...lat)} ms; rtt A=${await A.evaluate(() => window.rdn.net.latencyMs)} ms`);

  await A.evaluate(() => window.rdn.net.sendEmote('gg'));
  await B.waitForFunction(() => window.rdn.count('emote') === 1, null, { timeout: 10_000 });
  ok('emote', true);

  // ── Corte 1: se cierran de golpe las RTCPeerConnection del invitado ──
  const guest = (await A.evaluate(() => window.rdn.net.isHost)) ? B : A;
  const host = guest === A ? B : A;
  let ply = 10;
  const moverAfterCut = pages[ply % 2 === 0 ? 'w' : 'b'];
  let tCut = Date.now();
  await guest.evaluate(() => window.__pcs.forEach((pc) => pc.close()));
  await moverAfterCut.evaluate((u) => window.rdn.play(u), OPENING[ply]);
  await host.waitForFunction(() => window.rdn.log.some((e) => e.type === 'status' && e.payload.status === 'reconnecting'), null, { timeout: 20_000 }).catch(() => null);
  const sawReconnA = await host.evaluate(() => window.rdn.log.some((e) => e.type === 'status' && e.payload.status === 'reconnecting'));
  const otherPage = moverAfterCut === A ? B : A;
  await otherPage.waitForFunction((n) => window.rdn.game.moves.length === n && window.rdn.net.status === 'connected', ply + 1, { timeout: 90_000 });
  await host.waitForFunction(() => window.rdn.net.status === 'connected', null, { timeout: 30_000 });
  const how1 = await otherPage.evaluate(() => ({ resync: window.rdn.count('resync'), move: window.rdn.count('move') }));
  ok('corte duro (pc.close en el invitado) → reconecta y llega la jugada hecha durante el corte', true,
    `${Date.now() - tCut} ms; anfitrión pasó por reconnecting: ${sawReconnA}; receptor: ${JSON.stringify(how1)}`);
  ply++;

  // ── Corte 2: corte silencioso de 9 s (los canales descartan todo lo que se envía) ──
  tCut = Date.now();
  await A.evaluate(() => (window.__drop = true));
  await B.evaluate(() => (window.__drop = true));
  const mover2 = pages[ply % 2 === 0 ? 'w' : 'b'];
  await mover2.evaluate((u) => window.rdn.play(u), OPENING[ply]);
  await A.waitForFunction(() => window.rdn.net.status === 'reconnecting', null, { timeout: 20_000 });
  const tReconnecting = Date.now() - tCut;
  await A.waitForTimeout(Math.max(0, 9000 - (Date.now() - tCut)));
  await A.evaluate(() => (window.__drop = false));
  await B.evaluate(() => (window.__drop = false));
  const other2 = mover2 === A ? B : A;
  await other2.waitForFunction((n) => window.rdn.game.moves.length === n && window.rdn.net.status === 'connected', ply + 1, { timeout: 90_000 });
  await mover2.waitForFunction(() => window.rdn.net.status === 'connected', null, { timeout: 30_000 });
  const how2 = await other2.evaluate(() => ({ resync: window.rdn.count('resync'), move: window.rdn.count('move') }));
  ok('corte silencioso 9 s → reconnecting y vuelta con la jugada', true, `reconnecting a los ${tReconnecting} ms; conectado a los ${Date.now() - tCut} ms; receptor: ${JSON.stringify(how2)}`);
  ply++;

  // ── Corte 3: contexto del invitado offline 8 s ──
  tCut = Date.now();
  await (guest === A ? ctxA : ctxB).setOffline(true);
  await guest.waitForTimeout(8000);
  const st3 = await guest.evaluate(() => window.rdn.net.status);
  await (guest === A ? ctxA : ctxB).setOffline(false);
  await guest.waitForFunction(() => window.rdn.net.status === 'connected', null, { timeout: 90_000 });
  ok('contexto offline 8 s', true, `estado del invitado durante el corte: ${st3} (setOffline de Chromium no afecta a WebRTC); conectado a los ${Date.now() - tCut} ms`);
  await playPly(ply);
  ply++;
  const fa = await A.evaluate(() => window.rdn.game.moves);
  const fb = await B.evaluate(() => window.rdn.game.moves);
  ok('listas idénticas tras los cortes', JSON.stringify(fa) === JSON.stringify(fb) && fa.length === ply, `${fa.length} jugadas`);

  // ── Rendición y revancha ──
  await B.evaluate(() => window.rdn.resign());
  await A.waitForFunction(() => window.rdn.count('resign') === 1, null, { timeout: 15_000 });
  ok('rendición', true);
  const colorsBefore = [await A.evaluate(() => window.rdn.game.color), await B.evaluate(() => window.rdn.game.color)];
  await A.evaluate(() => window.rdn.net.offerRematch());
  await B.waitForFunction(() => window.rdn.count('rematchOffer') === 1, null, { timeout: 15_000 });
  await B.evaluate(() => window.rdn.net.offerRematch());
  await A.waitForFunction(() => window.rdn.count('start') === 2, null, { timeout: 15_000 });
  await B.waitForFunction(() => window.rdn.count('start') === 2, null, { timeout: 15_000 });
  const ra = await A.evaluate(() => window.rdn.game);
  const rb = await B.evaluate(() => window.rdn.game);
  ok('revancha con colores cambiados', ra.gameId === rb.gameId && ra.color === colorsBefore[1] && rb.color === colorsBefore[0] && ra.moves.length === 0, `antes A=${colorsBefore[0]} ahora A=${ra.color}`);

  // ── Tercero: sala llena ──
  const C = await (await browser.newContext()).newPage();
  await C.goto(BASE + '&name=Colado&autojoin=0');
  const third = await C.evaluate((c) => window.rdn.join(c).then(() => 'ok', (e) => e.code), code);
  ok('tercero → room-full', third === 'room-full', third);

  // ── leave ──
  await B.evaluate(() => window.rdn.net.leave());
  await A.waitForFunction(() => window.rdn.net.status === 'waiting', null, { timeout: 15_000 });
  ok('leave del invitado → anfitrión vuelve a esperar', true);

  // ── Sala inexistente y señalización inalcanzable ──
  let t = Date.now();
  const nf = await C.evaluate(() => window.rdn.join('ZZZZZ').then(() => ({ ok: true }), (e) => ({ code: e.code, message: e.message })));
  ok('sala inexistente → room-not-found', nf.code === 'room-not-found', `${Date.now() - t} ms · «${nf.message}»`);
  const D = await (await browser.newContext()).newPage();
  await D.goto(BASE.replace('peerPort=9184', 'peerPort=9199') + '&autojoin=0');
  t = Date.now();
  const su = await D.evaluate(() => window.rdn.create('bala').then(() => ({ ok: true }), (e) => ({ code: e.code, message: e.message })));
  ok('sin servidor de señalización → signal-unreachable', su.code === 'signal-unreachable', `${Date.now() - t} ms · «${su.message}»`);

  await browser.close();
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} OK en ${el()}`);
  process.exit(failed.length ? 1 : 0);
}

main().catch((err) => {
  console.error('ERROR', err && err.message ? err.message : err);
  process.exit(2);
});
