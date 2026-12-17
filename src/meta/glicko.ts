/**
 * Glicko-2 (Mark Glickman, «Example of the Glicko-2 system», 2013), tal cual, en funciones puras.
 *
 * Como hace Lichess, cada partida es un periodo de rating de una sola partida: se actualiza al
 * terminar cada una. Entre partidas, la desviación (RD) crece con los días sin jugar: cuanto más
 * tiempo sin jugar, menos seguros estamos de tu nivel y más se mueve el rating en la siguiente.
 *
 * Unidades: rating y RD en la escala de siempre (1500 / 350); internamente, la de Glicko-2 (μ, φ).
 */

export interface GlickoRating {
  /** Rating en escala Elo (1500 de partida). */
  rating: number;
  /** Desviación del rating (incertidumbre). 350 = no sabemos nada. */
  rd: number;
  /** Volatilidad σ: cuánto se espera que fluctúe el nivel real. */
  vol: number;
}

export interface GlickoGame {
  /** Rating y RD del rival en el momento de la partida. */
  opponent: { rating: number; rd: number };
  /** 1 = victoria, 0,5 = tablas, 0 = derrota. */
  score: number;
}

export interface GlickoOptions {
  /** τ: limita cuánto puede cambiar la volatilidad. Lichess usa 0,75; el ejemplo del paper, 0,5. */
  tau?: number;
  minRd?: number;
  maxRd?: number;
  minRating?: number;
  maxRating?: number;
}

/** Valores iniciales (como Lichess salvo la volatilidad, que es la del paper). */
export const GLICKO_DEFAULT: Readonly<GlickoRating> = Object.freeze({ rating: 1500, rd: 350, vol: 0.06 });
export const GLICKO_TAU = 0.75;
/** Por debajo de esto el RD no baja: siempre queda algo de margen para moverse. */
export const GLICKO_MIN_RD = 45;
export const GLICKO_MAX_RD = 350;
export const GLICKO_MIN_RATING = 100;
export const GLICKO_MAX_RATING = 4000;
/** Volatilidad: límites de cordura (la real se mueve muy poco alrededor de 0,06). */
export const GLICKO_MIN_VOL = 0.01;
export const GLICKO_MAX_VOL = 0.2;
/**
 * Periodos de rating por día de inactividad para el crecimiento del RD. Es el valor de Lichess
 * (≈0,21436): con σ = 0,06, un RD de 60 vuelve a ~110 tras unos 4 meses sin jugar.
 */
export const RATING_PERIODS_PER_DAY = 0.21436;

/** Factor de conversión entre la escala Elo y la de Glicko-2. */
const SCALE = 173.7178;
const EPSILON = 0.000001;
const DAY_MS = 24 * 60 * 60 * 1000;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function finiteOr(value: number, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function g(phi: number): number {
  return 1 / Math.sqrt(1 + (3 * phi * phi) / (Math.PI * Math.PI));
}

function expectation(mu: number, muJ: number, phiJ: number): number {
  return 1 / (1 + Math.exp(-g(phiJ) * (mu - muJ)));
}

/** Puntuación esperada (0–1) de A contra B según Glicko (tiene en cuenta el RD del rival). */
export function expectedScore(a: { rating: number; rd: number }, b: { rating: number; rd: number }): number {
  return expectation((a.rating - 1500) / SCALE, (b.rating - 1500) / SCALE, b.rd / SCALE);
}

/** Paso 5 del paper: nueva volatilidad por el método de Illinois. */
function newVolatility(phi: number, sigma: number, delta: number, v: number, tau: number): number {
  const a = Math.log(sigma * sigma);
  const f = (x: number): number => {
    const ex = Math.exp(x);
    const num = ex * (delta * delta - phi * phi - v - ex);
    const den = 2 * (phi * phi + v + ex) ** 2;
    return num / den - (x - a) / (tau * tau);
  };
  let A = a;
  let B: number;
  if (delta * delta > phi * phi + v) {
    B = Math.log(delta * delta - phi * phi - v);
  } else {
    let k = 1;
    while (f(a - k * tau) < 0 && k < 1000) k++;
    B = a - k * tau;
  }
  let fA = f(A);
  let fB = f(B);
  for (let i = 0; i < 200 && Math.abs(B - A) > EPSILON; i++) {
    const C = A + ((A - B) * fA) / (fB - fA);
    const fC = f(C);
    if (fC * fB <= 0) {
      A = B;
      fA = fB;
    } else {
      fA /= 2;
    }
    B = C;
    fB = fC;
  }
  return Math.exp(A / 2);
}

/** Lleva cualquier entrada a un rating válido (nunca NaN, dentro de los límites). */
export function sanitizeGlicko(value: Partial<GlickoRating> | null | undefined, opts: GlickoOptions = {}): GlickoRating {
  const minRd = opts.minRd ?? GLICKO_MIN_RD;
  const maxRd = opts.maxRd ?? GLICKO_MAX_RD;
  return {
    rating: clamp(finiteOr(value?.rating as number, GLICKO_DEFAULT.rating), opts.minRating ?? GLICKO_MIN_RATING, opts.maxRating ?? GLICKO_MAX_RATING),
    rd: clamp(finiteOr(value?.rd as number, GLICKO_DEFAULT.rd), minRd, maxRd),
    vol: clamp(finiteOr(value?.vol as number, GLICKO_DEFAULT.vol), GLICKO_MIN_VOL, GLICKO_MAX_VOL),
  };
}

/**
 * Actualiza un rating tras un periodo con las partidas dadas (paso 1 a 8 del paper).
 * Sin partidas, solo crece el RD (paso 6). El resultado siempre es finito y está acotado.
 */
export function glickoUpdate(player: GlickoRating, games: readonly GlickoGame[], opts: GlickoOptions = {}): GlickoRating {
  const tau = opts.tau ?? GLICKO_TAU;
  const p = sanitizeGlicko(player, opts);
  const mu = (p.rating - 1500) / SCALE;
  const phi = p.rd / SCALE;
  const sigma = p.vol;

  const valid = games.filter(
    (game) =>
      Number.isFinite(game.score) &&
      Number.isFinite(game.opponent.rating) &&
      Number.isFinite(game.opponent.rd),
  );
  if (valid.length === 0) {
    return sanitizeGlicko({ rating: p.rating, rd: Math.sqrt(phi * phi + sigma * sigma) * SCALE, vol: sigma }, opts);
  }

  let vInv = 0;
  let sum = 0;
  for (const game of valid) {
    const muJ = (clamp(game.opponent.rating, GLICKO_MIN_RATING, GLICKO_MAX_RATING) - 1500) / SCALE;
    const phiJ = clamp(game.opponent.rd, 1, GLICKO_MAX_RD) / SCALE;
    const gJ = g(phiJ);
    const e = expectation(mu, muJ, phiJ);
    vInv += gJ * gJ * e * (1 - e);
    sum += gJ * (clamp(game.score, 0, 1) - e);
  }
  const v = 1 / vInv;
  const delta = v * sum;
  const sigmaNew = newVolatility(phi, sigma, delta, v, tau);
  const phiStar = Math.sqrt(phi * phi + sigmaNew * sigmaNew);
  const phiNew = 1 / Math.sqrt(1 / (phiStar * phiStar) + 1 / v);
  const muNew = mu + phiNew * phiNew * sum;

  const next = { rating: muNew * SCALE + 1500, rd: phiNew * SCALE, vol: sigmaNew };
  // Si algo hubiera salido mal (no debería), mejor no mover nada que guardar basura.
  if (!Number.isFinite(next.rating) || !Number.isFinite(next.rd) || !Number.isFinite(next.vol)) return p;
  return sanitizeGlicko(next, opts);
}

/** Actualización tras UNA partida (un periodo de rating de una partida, como Lichess). */
export function rateGame(
  player: GlickoRating,
  opponent: { rating: number; rd: number },
  score: number,
  opts?: GlickoOptions,
): GlickoRating {
  return glickoUpdate(player, [{ opponent, score }], opts);
}

/**
 * RD tras `elapsedMs` sin jugar: √(φ² + σ²·t) con t en periodos de rating, con tope en el máximo.
 * Un tiempo negativo o no finito no cambia nada.
 */
export function inflateRd(rd: number, vol: number, elapsedMs: number, maxRd: number = GLICKO_MAX_RD): number {
  const base = finiteOr(rd, GLICKO_DEFAULT.rd);
  if (!(elapsedMs > 0) || !Number.isFinite(elapsedMs)) return clamp(base, 0, maxRd);
  const periods = (elapsedMs / DAY_MS) * RATING_PERIODS_PER_DAY;
  const phi = base / SCALE;
  const sigma = finiteOr(vol, GLICKO_DEFAULT.vol);
  return Math.min(maxRd, Math.sqrt(phi * phi + sigma * sigma * periods) * SCALE);
}
