/**
 * Puppet: una instancia animada de un rig. Lleva el estado del clip en curso, la mezcla con el
 * anterior y las capas procedurales (respiración, parpadeo, mirada, inercia, aplastamiento,
 * destello), y calcula cada fotograma la matriz de mundo de cada hueso.
 *
 * Lógica pura: no dibuja ni toca el DOM (dibuja `render.ts`), así que se puede probar en Node.
 * El tiempo lo pone quien llama a `update(dtMs)`.
 */
import { approach, clamp, DEG, Rng, TAU } from '../util/math';
import {
  blendPose,
  CH_ALPHA,
  CH_ROT,
  CH_SX,
  CH_SY,
  CH_X,
  CH_Y,
  eventsBetween,
  POSE_STRIDE,
  sampleClip,
  type CompiledClip,
} from './clip';
import { clipOf, type CompiledRig } from './compile';

export interface PlayOptions {
  /** ms de mezcla desde la pose actual. Por defecto 100. 0 = corte seco. */
  blend?: number;
  /** Multiplicador de velocidad. */
  rate?: number;
  /** Reescala el clip para que dure exactamente estos ms (tiene preferencia sobre `rate`). */
  duration?: number;
  /** Fuerza bucle sí/no (por defecto, lo que diga el clip). */
  loop?: boolean;
  /** Fuerza quedarse en el último fotograma (por defecto, lo que diga el clip). */
  hold?: boolean;
  /** Instante normalizado en el que empieza (por defecto 0). */
  startAt?: number;
}

const BLINK_MS = 150;
const SQUASH_K = 300;
const SQUASH_C = 15;

export class Puppet {
  readonly rig: CompiledRig;

  /** Clip en curso (el compilado) y el nombre con el que se pidió. */
  clip: CompiledClip;
  clipName: string;
  /** Instante normalizado dentro del clip (0–1). */
  t = 0;
  rate = 1;
  loop: boolean;
  hold: boolean;
  /** Un clip sin bucle llegó al final. */
  ended = false;

  /** Clip de fondo al que se vuelve tras un clip sin bucle ('idle', 'ready', 'scared'…). */
  base = 'idle';
  /** ¿Está reproduciendo el clip de fondo? */
  inBase = true;

  /** Aviso de eventos de clip ('hit', 'step'…). Se llama al final de `update`. */
  onEvent: ((name: string, puppet: Puppet) => void) | null = null;

  /** Pose del clip (ya mezclada con el anterior), antes de las capas procedurales. */
  readonly pose: Float32Array;
  /** Pose final por hueso (clip + procedural). */
  readonly local: Float32Array;
  /** Matriz de mundo por hueso [a, b, c, d, e, f], en unidades del rig. */
  readonly world: Float32Array;
  /** Opacidad acumulada por hueso. */
  readonly alpha: Float32Array;

  /** Destello blanco de impacto (0–1); lo consume el render. */
  flashAmount = 0;

  private readonly from: Float32Array;
  private blendLeft = 0;
  private blendDur = 0;
  private evFrom = -1;
  private pendingReturn = false;
  private frozen = false;
  private stopLeft = 0;
  private readonly queue: string[] = [];

  private readonly rng: Rng;
  private wBreath = 1;
  private wLook = 1;
  private breathT: number;
  private blinkIn: number;
  private blinkT = -1;
  private lookExternal = false;
  private lookTX = 0;
  private lookTY = 0;
  private lookX = 0;
  private lookY = 0;
  private glanceIn: number;
  private glanceLeft = 0;
  private sq = 0;
  private sqV = 0;
  private flashDecay = 0;
  private velX = 0;
  private velY = 0;
  private prevRootX = 0;
  private prevRootY = 0;
  private readonly swayA: Float32Array;
  private readonly swayV: Float32Array;

  constructor(rig: CompiledRig, seed = 1) {
    this.rig = rig;
    const n = rig.bones.length;
    this.pose = new Float32Array(n * POSE_STRIDE);
    this.local = new Float32Array(n * POSE_STRIDE);
    this.from = new Float32Array(n * POSE_STRIDE);
    this.world = new Float32Array(n * 6);
    this.alpha = new Float32Array(n);
    this.swayA = new Float32Array(rig.sway.length);
    this.swayV = new Float32Array(rig.sway.length);
    this.rng = new Rng(seed * 2654435761);
    this.breathT = this.rng.next();
    this.blinkIn = this.rng.range(400, rig.blinkEvery[1]);
    this.glanceIn = this.rng.range(1500, 6000);
    this.clip = rig.idle;
    this.clipName = 'idle';
    this.loop = true;
    this.hold = false;
    this.update(0);
  }

  // ── Clips ─────────────────────────────────────────────────────────────────

  /** Reproduce un clip desde el principio, mezclando desde la pose actual. */
  play(name: string, opts: PlayOptions = {}): void {
    const clip = clipOf(this.rig, name);
    const blend = opts.blend ?? 100;
    if (blend > 0) {
      this.from.set(this.pose);
      this.blendLeft = this.blendDur = blend;
    } else {
      this.blendLeft = 0;
    }
    this.clip = clip;
    this.clipName = name;
    this.t = clamp(opts.startAt ?? 0, 0, 1);
    this.evFrom = this.t > 0 ? this.t : -1;
    this.rate = opts.duration !== undefined ? clip.duration / Math.max(1, opts.duration) : (opts.rate ?? 1);
    this.loop = opts.loop ?? clip.loop;
    this.hold = opts.hold ?? clip.hold;
    this.ended = false;
    this.frozen = false;
    this.pendingReturn = false;
    this.inBase = false;
  }

  /** Cambia el clip de fondo. Si estaba en el de fondo, pasa al nuevo con una mezcla suave. */
  setBase(name: string, blend = 140): void {
    if (this.base === name) return;
    this.base = name;
    if (this.inBase) this.toBase(blend);
  }

  /** Vuelve al clip de fondo. */
  toBase(blend = 120): void {
    if (this.inBase && this.clipName === this.base && !this.frozen) return;
    this.play(this.base, { blend });
    this.inBase = true;
  }

  /**
   * Congela al personaje en un instante exacto de un clip, sin capas procedurales.
   * Para capturas, tiras de fotogramas y tests.
   */
  freezeAt(name: string, t: number): void {
    this.play(name, { blend: 0, startAt: t });
    this.t = clamp(t, 0, 1);
    this.frozen = true;
    this.sq = this.sqV = 0;
    this.swayA.fill(0);
    this.swayV.fill(0);
    this.lookX = this.lookY = 0;
    this.blinkT = -1;
    this.update(0);
  }

  /** Detiene el clip unos ms (el «hit-stop» que da peso a un impacto). */
  hitStop(ms: number): void {
    this.stopLeft = Math.max(this.stopLeft, ms);
  }

  /** Duración real (ms) del clip en curso con su velocidad actual. */
  get clipDuration(): number {
    return this.clip.duration / (this.rate || 1);
  }

  // ── Capas procedurales: entradas ──────────────────────────────────────────

  /** Mira hacia un punto: x, y en [−1, 1] (x positiva = hacia DELANTE del rig, y positiva = abajo). */
  lookAt(x: number, y: number): void {
    this.lookExternal = true;
    this.lookTX = clamp(x, -1, 1);
    this.lookTY = clamp(y, -1, 1);
  }

  /** Deja de mirar a un punto concreto: vuelve a las miradas sueltas aleatorias. */
  lookFree(): void {
    if (!this.lookExternal) return;
    this.lookExternal = false;
    this.lookTX = this.lookTY = 0;
  }

  /** Aplasta (positivo: más ancho y bajo) o estira (negativo); un muelle lo devuelve rebotando. */
  squash(amount: number): void {
    this.sq = clamp(this.sq + amount, -0.35, 0.45);
  }

  /** Destello blanco de impacto que se apaga en `ms`. */
  flash(strength = 1, ms = 170): void {
    this.flashAmount = clamp(strength, 0, 1);
    this.flashDecay = this.flashAmount / Math.max(1, ms);
  }

  /** Empujón a los huesos con inercia (grados/segundo). */
  kick(impulse: number): void {
    for (let i = 0; i < this.swayV.length; i++) this.swayV[i] += impulse;
  }

  /** Velocidad del personaje en unidades del rig por segundo (x positiva = hacia delante). Mueve la inercia. */
  setMotion(vx: number, vy: number): void {
    this.velX = vx;
    this.velY = vy;
  }

  // ── Consultas ─────────────────────────────────────────────────────────────

  /** Altura (unidades) a la que el clip tiene levantado al personaje del suelo: para encoger la sombra. */
  get hop(): number {
    return Math.max(0, -this.local[CH_Y]);
  }

  /** Haciendo algo más que respirar: otro clip, mezcla, destello, aplastamiento o inercia en marcha. */
  get busy(): boolean {
    if (this.clip !== this.rig.idle || this.blendLeft > 0 || this.flashAmount > 0 || this.frozen) return true;
    if (this.sq !== 0 || this.sqV !== 0) return true;
    for (let i = 0; i < this.swayA.length; i++) {
      if (Math.abs(this.swayA[i]) > 0.3 || Math.abs(this.swayV[i]) > 3) return true;
    }
    return false;
  }

  /**
   * En reposo absoluto (no `busy` y sin un vistazo a medio camino): la arena puede pintarlo desde
   * caché. Un vistazo no es «acción» (no sube los fps), pero se pinta en vivo para que sea suave.
   */
  get calm(): boolean {
    if (this.busy) return false;
    return Math.abs(this.lookX - this.lookTX) <= 0.04 && Math.abs(this.lookY - this.lookTY) <= 0.04;
  }

  /** ¿Tiene los ojos a medio parpadeo? (La caché de reposo se refresca al momento.) */
  get blinking(): boolean {
    return this.blinkT >= 0;
  }

  /** Posición actual de un ancla en unidades del rig. Devuelve false (y el centro del cuerpo) si no existe. */
  anchor(name: string, out: { x: number; y: number }): boolean {
    const a = this.rig.anchors.get(name);
    if (!a) {
      out.x = 0;
      out.y = -this.rig.height * 0.5;
      return false;
    }
    const w = this.world;
    const o = a.bone * 6;
    out.x = w[o] * a.x + w[o + 2] * a.y + w[o + 4];
    out.y = w[o + 1] * a.x + w[o + 3] * a.y + w[o + 5];
    return true;
  }

  // ── Avance ────────────────────────────────────────────────────────────────

  update(dtMs: number): void {
    const dt = Math.max(0, dtMs);
    let clipDt = dt;
    if (this.stopLeft > 0) {
      const used = Math.min(this.stopLeft, dt);
      this.stopLeft -= used;
      clipDt -= used;
    }
    if (!this.frozen && !this.ended) this.advanceClip(clipDt);

    sampleClip(this.clip, this.t, this.pose);
    if (this.blendLeft > 0) {
      this.blendLeft -= dt;
      if (this.blendLeft > 0) {
        const k = 1 - this.blendLeft / this.blendDur;
        blendPose(this.from, this.pose, k * k * (3 - 2 * k), this.pose);
      }
    }

    this.applyProcedural(dt);
    this.computeWorld();

    if (this.flashAmount > 0) this.flashAmount = Math.max(0, this.flashAmount - this.flashDecay * dt);

    if (this.pendingReturn) {
      this.pendingReturn = false;
      this.play(this.base, { blend: 130 });
      this.inBase = true;
    }
    if (this.queue.length > 0) {
      const cb = this.onEvent;
      // Copia: un oyente puede lanzar otro clip (y con él más eventos).
      const names = this.queue.splice(0, this.queue.length);
      if (cb) for (const name of names) cb(name, this);
    }
  }

  private pushEvent = (name: string): void => {
    this.queue.push(name);
  };

  private advanceClip(dt: number): void {
    const clip = this.clip;
    let cur = this.t + (dt * this.rate) / clip.duration;
    if (cur < 1) {
      if (clip.events.length > 0) eventsBetween(clip, this.evFrom, cur, this.pushEvent);
      this.evFrom = cur;
      this.t = cur;
      return;
    }
    if (clip.events.length > 0) eventsBetween(clip, this.evFrom, 1, this.pushEvent);
    if (this.loop) {
      cur -= Math.floor(cur);
      if (clip.events.length > 0) eventsBetween(clip, -1, cur, this.pushEvent);
      this.evFrom = cur;
      this.t = cur;
    } else {
      this.t = 1;
      this.evFrom = 1;
      this.ended = true;
      if (!this.hold) this.pendingReturn = true;
    }
  }

  private applyProcedural(dt: number): void {
    const local = this.local;
    local.set(this.pose);
    if (this.frozen) return;

    const rig = this.rig;
    const clip = this.clip;
    const dts = dt / 1000;
    this.wBreath = approach(this.wBreath, clip.breath, 12, dts);
    this.wLook = approach(this.wLook, clip.look, 12, dts);

    // Respiración.
    if (rig.breath.length > 0) {
      this.breathT = (this.breathT + dt / rig.breathPeriod) % 1;
      for (let i = 0; i < rig.breath.length; i++) {
        const b = rig.breath[i];
        const s = Math.sin((this.breathT + b.phase) * TAU) * this.wBreath;
        const o = b.bone * POSE_STRIDE;
        local[o + CH_ROT] += b.rot * s;
        local[o + CH_X] += b.x * s;
        local[o + CH_Y] += b.y * s;
        local[o + CH_SX] *= 1 + b.sx * s;
        local[o + CH_SY] *= 1 + b.sy * s;
      }
    }

    // Parpadeo.
    if (rig.blinkBones.length > 0) {
      if (this.blinkT < 0 && clip.blink) {
        this.blinkIn -= dt;
        if (this.blinkIn <= 0) {
          this.blinkT = 0;
          // De vez en cuando, parpadeo doble.
          this.blinkIn = this.rng.next() < 0.18 ? 260 : this.rng.range(rig.blinkEvery[0], rig.blinkEvery[1]);
        }
      }
      if (this.blinkT >= 0) {
        const bt = this.blinkT;
        const open = bt < 50 ? 1 - (bt / 50) * 0.9 : bt < 80 ? 0.1 : 0.1 + ((bt - 80) / (BLINK_MS - 80)) * 0.9;
        for (let i = 0; i < rig.blinkBones.length; i++) local[rig.blinkBones[i] * POSE_STRIDE + CH_SY] *= open;
        this.blinkT = bt + dt >= BLINK_MS ? -1 : bt + dt;
      }
    }

    // Mirada.
    if (rig.look.length > 0) {
      if (!this.lookExternal) {
        if (this.glanceLeft > 0) {
          this.glanceLeft -= dt;
          if (this.glanceLeft <= 0) {
            this.lookTX = this.lookTY = 0;
            this.glanceIn = this.rng.range(1800, 6500);
          }
        } else {
          this.glanceIn -= dt;
          if (this.glanceIn <= 0) {
            this.lookTX = this.rng.range(-1, 1);
            this.lookTY = this.rng.range(-0.5, 0.6);
            this.glanceLeft = this.rng.range(500, 1500);
          }
        }
      }
      this.lookX = approach(this.lookX, this.lookTX, 9, dts);
      this.lookY = approach(this.lookY, this.lookTY, 9, dts);
      const lx = this.lookX * this.wLook;
      const ly = this.lookY * this.wLook;
      for (let i = 0; i < rig.look.length; i++) {
        const l = rig.look[i];
        const o = l.bone * POSE_STRIDE;
        local[o + CH_X] += l.x * lx;
        local[o + CH_Y] += l.y * ly;
        local[o + CH_ROT] += l.rot * lx;
      }
    }

    // Muelles (pasos cortos para que no exploten con un dt grande).
    const steps = dt > 18 ? Math.ceil(dt / 16) : 1;
    const h = dts / steps;

    // Aplastamiento / estiramiento sobre 'root'.
    if (this.sq !== 0 || this.sqV !== 0) {
      for (let s = 0; s < steps; s++) {
        this.sqV += (-SQUASH_K * this.sq - SQUASH_C * this.sqV) * h;
        this.sq += this.sqV * h;
      }
      if (Math.abs(this.sq) < 0.002 && Math.abs(this.sqV) < 0.02) this.sq = this.sqV = 0;
      local[CH_SX] *= 1 + this.sq;
      local[CH_SY] *= 1 - this.sq;
    }

    // Inercia de los huesos colgantes.
    if (rig.sway.length > 0) {
      let vx = this.velX;
      let vy = this.velY;
      if (dts > 0) {
        // El propio clip también mueve a 'root' (embestidas, saltitos): cuenta como velocidad.
        vx += clamp((this.pose[CH_X] - this.prevRootX) / dts, -900, 900);
        vy += clamp((this.pose[CH_Y] - this.prevRootY) / dts, -900, 900);
      }
      this.prevRootX = this.pose[CH_X];
      this.prevRootY = this.pose[CH_Y];
      for (let i = 0; i < rig.sway.length; i++) {
        const sw = rig.sway[i];
        const target = clamp((-vx * sw.amount - vy * sw.lift) / 100, -sw.max, sw.max);
        let a = this.swayA[i];
        let v = this.swayV[i];
        for (let s = 0; s < steps; s++) {
          v += (sw.stiffness * (target - a) - sw.damping * v) * h;
          a += v * h;
        }
        a = clamp(a, -sw.max * 1.5, sw.max * 1.5);
        this.swayA[i] = a;
        this.swayV[i] = v;
        local[sw.bone * POSE_STRIDE + CH_ROT] += a;
      }
    }
  }

  private computeWorld(): void {
    const bones = this.rig.bones;
    const local = this.local;
    const world = this.world;
    const alpha = this.alpha;
    for (let i = 0; i < bones.length; i++) {
      const bone = bones[i];
      const o = i * POSE_STRIDE;
      const r = local[o + CH_ROT] * DEG;
      const cos = Math.cos(r);
      const sin = Math.sin(r);
      const sx = local[o + CH_SX];
      const sy = local[o + CH_SY];
      const la = cos * sx;
      const lb = sin * sx;
      const lc = -sin * sy;
      const ld = cos * sy;
      const le = bone.restX + local[o + CH_X];
      const lf = bone.restY + local[o + CH_Y];
      const w = i * 6;
      if (bone.parent < 0) {
        world[w] = la;
        world[w + 1] = lb;
        world[w + 2] = lc;
        world[w + 3] = ld;
        world[w + 4] = le;
        world[w + 5] = lf;
        alpha[i] = local[o + CH_ALPHA];
      } else {
        const p = bone.parent * 6;
        const pa = world[p];
        const pb = world[p + 1];
        const pc = world[p + 2];
        const pd = world[p + 3];
        world[w] = pa * la + pc * lb;
        world[w + 1] = pb * la + pd * lb;
        world[w + 2] = pa * lc + pc * ld;
        world[w + 3] = pb * lc + pd * ld;
        world[w + 4] = pa * le + pc * lf + world[p + 4];
        world[w + 5] = pb * le + pd * lf + world[p + 5];
        alpha[i] = alpha[bone.parent] * local[o + CH_ALPHA];
      }
    }
  }
}
