/**
 * «Baraja»: el juego de instrumentos que toca una canción. Cada estado de música tiene la
 * suya; al cambiar de estado se cruzan dos barajas con un fundido.
 *
 * Pensada para gastar poca CPU en un móvil: los instrumentos son monofónicos y PERSISTENTES
 * (ocho osciladores y una fuente de ruido que no se paran nunca) y cada nota es solo
 * automatización de parámetros —tono, filtro y volumen—. No se crean nodos por nota, salvo los
 * dos del bombo, para que su pegada sea siempre igual. El eco es una línea de retardo con
 * realimentación: nada de reverbs por convolución.
 *
 *   bajo (sierra + seno) → paso bajo → ampli ─┐
 *   arpegio → paso bajo → ampli ──────────────┼→ mezcla → fundido de entrada → fundido de salida → destino
 *   melodía (+vibrato) → paso bajo → ampli ───┤        ↑
 *   colchón (3 sierras) → paso bajo → ampli ──┤        └ eco ← envíos de arpegio y melodía
 *   ruido → charles / caja ; bombo ───────────┘
 */
import { noiseBuffer } from '../kit';
import { hz } from '../notes';
import type { NoteEvent, Song } from './songs';
import { stepSeconds } from './songs';

const PAD_DETUNE = [-6, 5, 0];

export class Deck {
  readonly song: Song;
  /** Segundos por paso. */
  readonly stepDur: number;

  private readonly ctx: BaseAudioContext;
  private readonly nodes: AudioNode[] = [];
  private readonly sources: AudioScheduledSourceNode[] = [];
  private readonly kicks = new Map<OscillatorNode, GainNode>();

  private readonly mix: GainNode;
  private readonly fadeInGain: GainNode;
  private readonly fadeOutGain: GainNode;
  private readonly drums: GainNode;

  private readonly bassOsc: OscillatorNode;
  private readonly bassSub: OscillatorNode;
  private readonly bassFilter: BiquadFilterNode;
  private readonly bassAmp: GainNode;

  private readonly arpOsc: OscillatorNode;
  private readonly arpFilter: BiquadFilterNode;
  private readonly arpAmp: GainNode;

  private readonly leadOsc: OscillatorNode;
  private readonly leadFilter: BiquadFilterNode;
  private readonly leadAmp: GainNode;

  private readonly padOscs: OscillatorNode[] = [];
  private readonly padFilter: BiquadFilterNode;
  private readonly padAmp: GainNode;

  private readonly hatAmp: GainNode;
  private readonly snareAmp: GainNode;
  private readonly snareBodyAmp: GainNode;

  private disposed = false;

  constructor(ctx: BaseAudioContext, dest: AudioNode, song: Song) {
    this.ctx = ctx;
    this.song = song;
    this.stepDur = stepSeconds(song);
    const p = song.patch;

    this.mix = this.gain(p.level);
    this.fadeInGain = this.gain(0);
    this.fadeOutGain = this.gain(1);
    this.mix.connect(this.fadeInGain);
    this.fadeInGain.connect(this.fadeOutGain);
    this.fadeOutGain.connect(dest);

    // Eco con realimentación, sincronizado al tempo.
    const echoIn = this.gain(1);
    const delay = this.track(ctx.createDelay(1));
    delay.delayTime.value = Math.min(0.95, p.echo.steps * this.stepDur);
    const damp = this.filter('lowpass', p.echo.tone, 0.6);
    const feedback = this.gain(Math.min(0.8, p.echo.feedback));
    echoIn.connect(delay);
    delay.connect(damp);
    damp.connect(feedback);
    feedback.connect(delay);
    damp.connect(this.mix);

    // Bajo: sierra con un seno debajo que le da cuerpo.
    this.bassOsc = this.osc(p.bass.wave, 110);
    this.bassSub = this.osc('sine', 110);
    this.bassFilter = this.filter('lowpass', p.bass.cutoff[0], 1.4);
    this.bassAmp = this.gain(0);
    const subLevel = this.gain(p.bass.sub);
    this.bassOsc.connect(this.bassFilter);
    this.bassFilter.connect(this.bassAmp);
    this.bassSub.connect(subLevel);
    subLevel.connect(this.bassAmp);
    this.bassAmp.connect(this.mix);

    // Arpegio.
    this.arpOsc = this.osc(p.arp.wave, 440);
    this.arpFilter = this.filter('lowpass', p.arp.cutoff[0], 2);
    this.arpAmp = this.gain(0);
    this.arpOsc.connect(this.arpFilter);
    this.arpFilter.connect(this.arpAmp);
    this.toMix(this.arpAmp, p.arp.pan);
    this.send(this.arpAmp, echoIn, p.arp.echo);

    // Melodía, con un vibrato suave siempre en marcha.
    this.leadOsc = this.osc(p.lead.wave, 440);
    const vibrato = this.osc('sine', 5.2);
    const vibratoDepth = this.gain(p.lead.vibrato);
    vibrato.connect(vibratoDepth);
    vibratoDepth.connect(this.leadOsc.detune);
    this.leadFilter = this.filter('lowpass', p.lead.cutoff, 0.9);
    this.leadAmp = this.gain(0);
    this.leadOsc.connect(this.leadFilter);
    this.leadFilter.connect(this.leadAmp);
    this.toMix(this.leadAmp, p.lead.pan);
    this.send(this.leadAmp, echoIn, p.lead.echo);

    // Colchón: tres sierras ligeramente desafinadas entre sí.
    this.padFilter = this.filter('lowpass', p.pad.cutoff, 0.7);
    this.padAmp = this.gain(0);
    for (const detune of PAD_DETUNE) {
      const osc = this.osc('sawtooth', 220);
      osc.detune.value = detune;
      osc.connect(this.padFilter);
      this.padOscs.push(osc);
    }
    this.padFilter.connect(this.padAmp);
    this.padAmp.connect(this.mix);

    // Percusión: una sola fuente de ruido para charles y caja.
    this.drums = this.gain(1);
    this.drums.connect(this.mix);
    const noise = this.track(ctx.createBufferSource());
    noise.buffer = noiseBuffer(ctx);
    noise.loop = true;
    noise.start();
    this.sources.push(noise);
    const hatFilter = this.filter('highpass', 7500, 0.8);
    this.hatAmp = this.gain(0);
    noise.connect(hatFilter);
    hatFilter.connect(this.hatAmp);
    this.toMix(this.hatAmp, 0.2, this.drums);
    const snareFilter = this.filter('bandpass', 1900, 0.7);
    this.snareAmp = this.gain(0);
    noise.connect(snareFilter);
    snareFilter.connect(this.snareAmp);
    this.snareAmp.connect(this.drums);
    const snareBody = this.osc('triangle', 188);
    this.snareBodyAmp = this.gain(0);
    snareBody.connect(this.snareBodyAmp);
    this.snareBodyAmp.connect(this.drums);
  }

  /** Programa una nota en la hora `time` del reloj de audio. */
  play(ev: NoteEvent, time: number): void {
    if (this.disposed) return;
    const p = this.song.patch;
    const gate = Math.max(0.03, ev.steps * this.stepDur);
    const t = Math.max(0, time);
    switch (ev.lane) {
      case 'bass': {
        const f = hz(ev.notes[0]!);
        this.bassOsc.frequency.setValueAtTime(f, t);
        this.bassSub.frequency.setValueAtTime(f, t);
        const [lo, hi] = p.bass.cutoff;
        this.bassFilter.frequency.setValueAtTime(lo * (hi / lo) ** ev.bright, t);
        this.bassFilter.frequency.exponentialRampToValueAtTime(lo, t + Math.min(gate, 0.22));
        gateEnv(this.bassAmp.gain, t, gate, p.bass.level * ev.vel, 0.005, 0.09, 0.75, 0.04);
        break;
      }
      case 'arp': {
        this.arpOsc.frequency.setValueAtTime(hz(ev.notes[0]!), t);
        const [lo, hi] = p.arp.cutoff;
        this.arpFilter.frequency.setValueAtTime(lo * (hi / lo) ** Math.min(1, ev.bright), t);
        this.arpFilter.frequency.exponentialRampToValueAtTime(lo, t + Math.min(gate, 0.14));
        gateEnv(this.arpAmp.gain, t, gate, p.arp.level * ev.vel, 0.004, 0.07, 0.45, 0.03);
        break;
      }
      case 'lead': {
        this.leadOsc.frequency.setValueAtTime(hz(ev.notes[0]!), t);
        this.leadFilter.frequency.setValueAtTime(p.lead.cutoff * (0.6 + 0.6 * ev.bright), t);
        gateEnv(this.leadAmp.gain, t, gate, p.lead.level * ev.vel, 0.015, 0.12, 0.8, 0.07);
        break;
      }
      case 'pad': {
        for (let i = 0; i < this.padOscs.length; i++) {
          const note = ev.notes[i % ev.notes.length]!;
          this.padOscs[i]!.frequency.setValueAtTime(hz(note), t);
        }
        this.padFilter.frequency.setValueAtTime(p.pad.cutoff * (0.6 + 0.8 * ev.bright), t);
        gateEnv(this.padAmp.gain, t, gate, p.pad.level * ev.vel, Math.min(p.pad.attack, gate * 0.35), 0, 1, Math.min(0.4, gate * 0.3));
        break;
      }
      case 'kick':
        this.kick(t, p.drums.kick * ev.vel);
        break;
      case 'snare': {
        const len = Math.min(0.13, gate - 0.006);
        percEnv(this.snareAmp.gain, t, len, p.drums.snare * ev.vel);
        percEnv(this.snareBodyAmp.gain, t, Math.min(0.07, len), p.drums.snare * ev.vel * 0.9);
        break;
      }
      case 'hat': {
        const len = ev.open ? Math.min(0.9, gate - 0.006) : Math.min(0.045, gate - 0.006);
        percEnv(this.hatAmp.gain, t, len, p.drums.hat * ev.vel, ev.open ? 0.02 : 0.01);
        break;
      }
    }
  }

  /** Fundido de entrada: de 0 a 1 en `dur` segundos a partir de `at`, con curva de potencia constante. */
  fadeIn(at: number, dur: number): void {
    const g = this.fadeInGain.gain;
    g.setValueAtTime(0, at);
    g.linearRampToValueAtTime(Math.SQRT1_2, at + dur / 2);
    g.linearRampToValueAtTime(1, at + dur);
  }

  /** Fundido de salida. Va en su propio nodo: no interfiere con un fundido de entrada a medias. */
  fadeOut(at: number, dur: number): void {
    const g = this.fadeOutGain.gain;
    g.setValueAtTime(1, at);
    g.linearRampToValueAtTime(Math.SQRT1_2, at + dur / 2);
    g.linearRampToValueAtTime(0, at + dur);
  }

  /** Para las fuentes y desconecta todos los nodos. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const src of [...this.sources, ...this.kicks.keys()]) {
      src.onended = null;
      try {
        src.stop();
      } catch {
        // Ya estaba parada.
      }
    }
    for (const [osc, amp] of this.kicks) {
      osc.disconnect();
      amp.disconnect();
    }
    this.kicks.clear();
    for (const node of this.nodes) {
      try {
        node.disconnect();
      } catch {
        // Ya estaba desconectado.
      }
    }
    this.nodes.length = 0;
    this.sources.length = 0;
  }

  /** Número de nodos persistentes de la baraja (para diagnóstico). */
  get nodeCount(): number {
    return this.nodes.length;
  }

  // ── Interno ─────────────────────────────────────────────────────────────────────────

  private track<T extends AudioNode>(node: T): T {
    this.nodes.push(node);
    return node;
  }

  private gain(value: number): GainNode {
    const g = this.track(this.ctx.createGain());
    g.gain.value = value;
    return g;
  }

  private filter(type: BiquadFilterType, f: number, q: number): BiquadFilterNode {
    const node = this.track(this.ctx.createBiquadFilter());
    node.type = type;
    node.frequency.value = f;
    node.Q.value = q;
    return node;
  }

  /** Oscilador persistente: arranca ya y suena (en silencio, tras su ampli) hasta que se cierra la baraja. */
  private osc(type: OscillatorType, f: number): OscillatorNode {
    const node = this.track(this.ctx.createOscillator());
    node.type = type;
    node.frequency.value = f;
    node.start();
    this.sources.push(node);
    return node;
  }

  /** Conecta a la mezcla, con panorama si el navegador lo permite. */
  private toMix(node: AudioNode, pan: number, dest: AudioNode = this.mix): void {
    if (pan !== 0 && typeof this.ctx.createStereoPanner === 'function') {
      const panner = this.track(this.ctx.createStereoPanner());
      panner.pan.value = pan;
      node.connect(panner);
      panner.connect(dest);
    } else {
      node.connect(dest);
    }
  }

  private send(node: AudioNode, echoIn: AudioNode, amount: number): void {
    if (amount <= 0) return;
    const g = this.gain(amount);
    node.connect(g);
    g.connect(echoIn);
  }

  /** Bombo: seno que cae de tono. Es el único instrumento que crea nodos por golpe. */
  private kick(t: number, level: number): void {
    const osc = this.ctx.createOscillator();
    const amp = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(165, t);
    osc.frequency.exponentialRampToValueAtTime(50, t + 0.07);
    amp.gain.value = 0;
    percEnv(amp.gain, t, 0.22, level);
    osc.connect(amp);
    amp.connect(this.drums);
    osc.start(t);
    osc.stop(t + 0.24);
    this.kicks.set(osc, amp);
    osc.onended = () => {
      this.kicks.delete(osc);
      osc.disconnect();
      amp.disconnect();
    };
  }
}

/**
 * Envolvente de nota con puerta: ataque, caída a un nivel sostenido y relajación, todo dentro
 * de `gate`. Empieza y acaba en cero, así que la nota siguiente de la misma pista puede empezar
 * justo después sin clic.
 */
export function gateEnv(p: AudioParam, t: number, gate: number, peak: number, attack: number, decay: number, sustain: number, release: number): void {
  const a = Math.max(0.003, Math.min(attack, gate * 0.3));
  const r = Math.max(0.005, Math.min(release, gate * 0.4));
  const d = Math.min(decay, Math.max(0, gate - a - r));
  p.setValueAtTime(0, t);
  p.linearRampToValueAtTime(peak, t + a);
  if (d > 0) p.linearRampToValueAtTime(peak * sustain, t + a + d);
  const level = d > 0 ? peak * sustain : peak;
  p.setValueAtTime(level, Math.max(t + a + d, t + gate - r));
  p.linearRampToValueAtTime(0, Math.max(t + a + d + r, t + gate));
}

/** Envolvente percusiva: ataque de 3 ms y caída exponencial en `len` segundos. Acaba en cero. */
export function percEnv(p: AudioParam, t: number, len: number, peak: number, floor = 0.01): void {
  const d = Math.max(0.02, len);
  p.setValueAtTime(0, t);
  p.linearRampToValueAtTime(peak, t + 0.003);
  p.exponentialRampToValueAtTime(Math.max(1e-5, peak * floor), t + d - 0.006);
  p.linearRampToValueAtTime(0, t + d);
}
