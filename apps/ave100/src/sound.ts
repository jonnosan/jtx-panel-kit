/** What the demo unit sounds like: a singer made of oscillators and filters, and our own imitation of the effects. None of it
 *  is a recording or Audota's code. The singer's pitch is known, so "correction" moves the pitch and needs no detection. */
import type { PanelState } from "./device.js";
import { FULL } from "./device.js";

// note, beats, cents off, vowel: a tune in A minor, sung a bit out
const TUNE: [number, number, number, number][] = [
  [57, 1, -38, 0], [60, 1, 34, 1], [62, 1, -30, 0], [64, 2, 42, 2], [62, 0.5, -20, 1], [60, 0.5, 30, 1], [59, 2, -44, 0], [0, 1, 0, 0],
  [57, 1, 28, 1], [60, 1, -36, 0], [64, 1, 32, 2], [67, 2, -46, 0], [65, 0.5, 38, 1], [64, 0.5, -25, 2], [62, 1, 36, 0], [57, 2, -30, 1], [0, 1, 0, 0],
];
const VOWELS = [[800, 1150, 2900], [450, 800, 2830], [400, 1700, 2600]] as const;
const BEAT = 60 / 92;
const LENGTH = TUNE.reduce((a, n) => a + n[1], 0) * BEAT;
const hz = (m: number) => 440 * 2 ** ((m - 69) / 12);
const SCALES = { major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10] };

/** The pitch the voice should have: the nearest note of the key, any semitone, or the guide's in the nearest octave. */
export function targetOf(sung: number, s: PanelState, guide: number): number | null {
  if (s.guide) {
    if (guide < 0) return null;
    return guide + 12 * Math.round((sung - guide) / 12);
  }
  if (s.chromatic) return Math.round(sung);
  const scale = s.minor ? SCALES.minor : SCALES.major;
  let best = Math.round(sung), gap = 99;
  for (let m = Math.floor(sung) - 2; m <= sung + 3; m++)
    if (scale.includes((((m - s.root) % 12) + 12) % 12) && Math.abs(m - sung) < gap) (gap = Math.abs(m - sung)), (best = m);
  return best;
}
/** The other voice: a third above, or below, inside the key. */
export function harmonyOf(note: number, s: PanelState): number {
  if (s.doubling === 1) return note;
  const scale = s.minor ? SCALES.minor : SCALES.major;
  const inKey = (m: number) => scale.includes((((m - s.root) % 12) + 12) % 12);
  let m = Math.round(note), left = 2;
  const step = s.doubling === 0 ? 1 : -1;
  while (left) if (inKey((m += step))) left--;
  return m;
}
export interface Trace { t: number; sung: number | null; heard: number | null }

export class Singer {
  private ctx: AudioContext | null = null;
  private nodes: Record<string, GainNode> = {};
  private osc: OscillatorNode[] = [];
  private formants: BiquadFilterNode[] = [];
  private timer: ReturnType<typeof setInterval> | null = null;
  private t0 = 0;
  private heard = 60;
  trace: Trace[] = [];
  playing = false;
  plain = false;
  private vol = 0.45;

  constructor(private readonly state: () => PanelState | null, private readonly guide: () => number, private readonly level: (n: number) => void) {}

  set volume(v: number) {
    this.vol = v;
    if (this.ctx) this.nodes.out?.gain.setTargetAtTime(v * v * 1.5, this.ctx.currentTime, 0.02);
  }
  get volume() {
    return this.vol;
  }

  private build() {
    const c = new AudioContext();
    this.ctx = c;
    const g = (v: number, to?: AudioNode) => {
      const n = c.createGain();
      n.gain.value = v;
      if (to) n.connect(to);
      return n;
    };
    const limit = c.createDynamicsCompressor();
    limit.connect(c.destination);
    const out = g(this.vol ** 2 * 1.5, limit);
    const amp = g(0, out);
    const harmonyAmp = g(1, amp);
    const mouth = g(1);
    this.formants = [0, 1, 2].map((i) => {
      const f = c.createBiquadFilter();
      f.type = "bandpass";
      f.Q.value = 7 + 3 * i;
      mouth.connect(f);
      f.connect(g([1.5, 0.9, 0.35][i] ?? 1, harmonyAmp));
      return f;
    });
    const soft = c.createBiquadFilter();
    soft.type = "lowpass";
    soft.frequency.value = 700;
    mouth.connect(soft);
    soft.connect(g(0.35, harmonyAmp));
    const second = g(0, mouth);
    this.osc = [0, 1].map((i) => {
      const o = c.createOscillator();
      o.type = "sawtooth";
      o.connect(i ? second : mouth);
      o.start();
      return o;
    });
    const delay = c.createDelay(1);
    delay.delayTime.value = 0.4;
    const echoIn = g(0, delay);
    amp.connect(echoIn);
    delay.connect(g(0.42, delay));
    delay.connect(g(0.8, out));
    const room = c.createConvolver();
    const n = Math.floor(c.sampleRate * 2.2);
    const ir = c.createBuffer(2, n, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 3.2;
    }
    room.buffer = ir;
    const roomIn = g(0, room);
    amp.connect(roomIn);
    room.connect(g(0.5, out));
    this.nodes = { out, amp, second, echoIn, roomIn };
  }

  /** Only from a click: browsers start sound on nothing less. */
  async play() {
    if (!this.ctx) this.build();
    await this.ctx?.resume();
    this.t0 = (this.ctx?.currentTime ?? 0) + 0.05;
    this.trace = [];
    this.playing = true;
    this.timer ??= setInterval(() => this.step(), 20);
  }
  stop() {
    this.playing = false;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.level(0);
    const c = this.ctx;
    if (c) {
      this.nodes.amp?.gain.setTargetAtTime(0, c.currentTime, 0.04);
      setTimeout(() => !this.playing && void c.suspend(), 2600); // let the echo end
    }
  }

  private step() {
    const c = this.ctx, s = this.state();
    if (!c || !s) return;
    const now = c.currentTime, t = (((now - this.t0) % LENGTH) + LENGTH) % LENGTH;
    let at = 0, note = TUNE[0] as (typeof TUNE)[0], into = 0;
    for (const n of TUNE) {
      if (t < at + n[1] * BEAT) {
        note = n;
        into = t - at;
        break;
      }
      at += n[1] * BEAT;
    }
    const long = note[1] * BEAT;
    const singing = note[0] > 0 && into < long - 0.07;
    const sung = note[0] + note[2] / 100 - 0.9 * Math.exp(-into / 0.05) + (into > 0.25 ? 0.22 * Math.sin(2 * Math.PI * 5.4 * into) : 0);
    const target = !this.plain && s.pitch && s.tune > 0 ? targetOf(sung, s, this.guide()) : null;
    const pull = s.guide ? 1 : s.tune / FULL;
    const want = target === null ? sung : sung + (target - sung) * Math.min(1, pull * 1.15);
    const speed = target === null ? 1 : 0.12 + 0.88 * pull ** 2;
    this.heard += (want - this.heard) * speed;
    if (into < 0.03) this.heard = want;
    const set = (p: AudioParam | undefined, v: number, tau: number) => p?.setTargetAtTime(v, now, tau);
    set(this.osc[0]?.frequency, hz(this.heard), 0.006);
    set(this.osc[1]?.frequency, hz(harmonyOf(this.heard, s)) * (s.doubling === 1 ? 1.006 : 1), 0.01);
    set(this.nodes.second?.gain, !this.plain && s.pitch ? 0.95 * (s.harmony / FULL) : 0, 0.03);
    set(this.nodes.amp?.gain, singing ? 0.5 : 0, singing ? 0.03 : 0.05);
    const fx = this.plain || !s.effects ? 0 : s.amount / FULL;
    set(this.nodes.echoIn?.gain, 0.8 * fx * (s.echo / FULL), 0.03);
    set(this.nodes.roomIn?.gain, 0.16 * fx * (s.reverb / FULL), 0.03);
    const v = VOWELS[note[3]] ?? VOWELS[0];
    this.formants.forEach((f, i) => set(f.frequency, v[i] ?? 1000, 0.04));
    this.level(singing ? (note[0] >= 67 && into > 0.2 && into < 0.6 ? 2 : 1) : 0);
    this.trace.push({ t: now, sung: singing ? sung : null, heard: singing ? this.heard : null });
    if (this.trace.length > 330) this.trace.shift();
  }
}
