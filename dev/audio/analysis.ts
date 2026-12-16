/**
 * Análisis de señal para medir los sonidos sin oírlos. Funciones puras sobre Float32Array:
 * se usan en el navegador (dev/audio/measure.html) y en los tests.
 */

export interface SignalStats {
  /** Segundos hasta el último instante por encima del umbral de silencio (−50 dB bajo el pico). */
  effective: number;
  /** Segundos hasta el primer instante audible. */
  onset: number;
  peak: number;
  /** RMS sobre la parte efectiva, en dBFS. */
  rmsDb: number;
  nan: number;
  /** Centroide espectral medio (Hz), ponderado por energía. */
  centroid: number;
}

export function toMono(channels: readonly Float32Array[]): Float32Array {
  const n = channels[0]!.length;
  const out = new Float32Array(n);
  for (const ch of channels) for (let i = 0; i < n; i++) out[i]! += ch[i]! / channels.length;
  return out;
}

/** FFT radix-2 en sitio. `re` e `im` deben medir una potencia de 2. */
export function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j]!, re[i]!];
      [im[i], im[j]] = [im[j]!, im[i]!];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k;
        const b = a + len / 2;
        const tr = re[b]! * cr - im[b]! * ci;
        const ti = re[b]! * ci + im[b]! * cr;
        re[b] = re[a]! - tr;
        im[b] = im[a]! - ti;
        re[a]! += tr;
        im[a]! += ti;
        const nr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = nr;
      }
    }
  }
}

/** Centroide espectral medio de una señal (ventanas de 2048 con Hann, solape 50 %). */
export function spectralCentroid(x: Float32Array, sampleRate: number, from = 0, to = x.length): number {
  const size = 2048;
  const re = new Float64Array(size);
  const im = new Float64Array(size);
  let num = 0;
  let den = 0;
  for (let start = from; start < to; start += size / 2) {
    let energy = 0;
    for (let i = 0; i < size; i++) {
      const s = start + i < to ? x[start + i]! : 0;
      const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (size - 1));
      re[i] = s * w;
      im[i] = 0;
      energy += s * s;
    }
    if (energy < 1e-9) continue;
    fft(re, im);
    for (let k = 1; k < size / 2; k++) {
      const mag2 = re[k]! * re[k]! + im[k]! * im[k]!;
      num += ((k * sampleRate) / size) * mag2;
      den += mag2;
    }
  }
  return den > 0 ? num / den : 0;
}

export function analyze(channels: readonly Float32Array[], sampleRate: number): SignalStats {
  const x = toMono(channels);
  let peak = 0;
  let nan = 0;
  for (const ch of channels) {
    for (let i = 0; i < ch.length; i++) {
      const v = ch[i]!;
      if (!Number.isFinite(v)) nan++;
      else peak = Math.max(peak, Math.abs(v));
    }
  }
  const threshold = Math.max(1e-5, peak * 0.00316);
  let first = -1;
  let last = -1;
  for (let i = 0; i < x.length; i++) {
    if (Math.abs(x[i]!) > threshold) {
      if (first < 0) first = i;
      last = i;
    }
  }
  if (first < 0) return { effective: 0, onset: 0, peak, rmsDb: -Infinity, nan, centroid: 0 };
  let sum = 0;
  for (let i = first; i <= last; i++) sum += x[i]! * x[i]!;
  const rms = Math.sqrt(sum / (last - first + 1));
  return {
    effective: (last + 1) / sampleRate,
    onset: first / sampleRate,
    peak,
    rmsDb: 20 * Math.log10(Math.max(rms, 1e-9)),
    nan,
    centroid: spectralCentroid(x, sampleRate, first, last + 1),
  };
}

/** Correlación normalizada (−1…1) entre dos señales alineadas en su primer instante audible. */
export function correlation(a: Float32Array, b: Float32Array, sampleRate: number): number {
  const n = Math.min(a.length, b.length, Math.floor(sampleRate * 1.2));
  let ab = 0;
  let aa = 0;
  let bb = 0;
  for (let i = 0; i < n; i++) {
    ab += a[i]! * b[i]!;
    aa += a[i]! * a[i]!;
    bb += b[i]! * b[i]!;
  }
  return aa > 0 && bb > 0 ? ab / Math.sqrt(aa * bb) : 0;
}

/** Recorta el silencio inicial para alinear sonidos que arrancan a destiempo. */
export function trimStart(x: Float32Array, sampleRate: number): Float32Array {
  let peak = 0;
  for (let i = 0; i < x.length; i++) peak = Math.max(peak, Math.abs(x[i]!));
  const th = peak * 0.00316;
  let i = 0;
  while (i < x.length && Math.abs(x[i]!) <= th) i++;
  return x.subarray(Math.max(0, i - Math.floor(sampleRate * 0.001)));
}

/** Envolvente de energía en dB por ventanas de `frame` segundos. */
export function envelope(x: Float32Array, sampleRate: number, frame = 0.01): Float64Array {
  const n = Math.floor(sampleRate * frame);
  const out = new Float64Array(Math.floor(x.length / n));
  for (let f = 0; f < out.length; f++) {
    let s = 0;
    for (let i = 0; i < n; i++) s += x[f * n + i]! ** 2;
    out[f] = Math.sqrt(s / n);
  }
  return out;
}

export interface RhythmStats {
  /** Ataques por segundo (subidas bruscas de la envolvente). */
  onsetsPerSecond: number;
  /** Variación de la envolvente (desviación / media): 0 = tono plano sin ritmo. */
  modulation: number;
  /** RMS por compás: mínimo y máximo, en dBFS. */
  barRmsDb: [number, number];
}

export function rhythm(x: Float32Array, sampleRate: number, barSeconds: number, from: number, to: number): RhythmStats {
  const env = envelope(x, sampleRate, 0.01);
  const a = Math.floor(from / 0.01);
  const b = Math.min(env.length, Math.floor(to / 0.01));
  let mean = 0;
  for (let i = a; i < b; i++) mean += env[i]!;
  mean /= Math.max(1, b - a);
  let varSum = 0;
  let onsets = 0;
  let cooldown = 0;
  for (let i = a + 1; i < b; i++) {
    varSum += (env[i]! - mean) ** 2;
    if (cooldown > 0) cooldown--;
    if (cooldown === 0 && env[i]! > env[i - 1]! * 1.5 && env[i]! > mean * 0.6) {
      onsets++;
      cooldown = 4;
    }
  }
  const modulation = Math.sqrt(varSum / Math.max(1, b - a)) / Math.max(mean, 1e-9);
  let lo = Infinity;
  let hi = -Infinity;
  for (let t = from; t + barSeconds <= to; t += barSeconds) {
    let s = 0;
    const i0 = Math.floor(t * sampleRate);
    const i1 = Math.floor((t + barSeconds) * sampleRate);
    for (let i = i0; i < i1; i++) s += x[i]! ** 2;
    const db = 10 * Math.log10(Math.max(s / (i1 - i0), 1e-18));
    lo = Math.min(lo, db);
    hi = Math.max(hi, db);
  }
  return { onsetsPerSecond: onsets / Math.max(1e-9, to - from), modulation, barRmsDb: [lo, hi] };
}
