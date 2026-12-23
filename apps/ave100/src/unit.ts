/** The demo unit: a model of the AVE-100's panel behind the four commands. Rules are those of gear/ave-100.md (read from the
 *  firmware, checked in an emulator). It holds none of Audota's code. It can start on the original firmware, which has no MIDI. */
import { Simulator, answerMonitor } from "../../../src/core/simulator.js";
import { AT, FULL, GUIDE_CHANNEL, PING_INFO, monitor, u16 } from "./device.js";

const RAM = 0x20000000;
const S = AT.state - RAM;
const HOLD = 200; // loops of 10 ms
type RGB = readonly [number, number, number];
const OFF: RGB = [0, 0, 0], RED: RGB = [255, 0, 0], GREEN: RGB = [0, 255, 0], BLUE: RGB = [0, 0, 255], YELLOW: RGB = [255, 242, 0], ORANGE: RGB = [255, 48, 0];
interface Lamp { c: RGB; blink: number }

export type Power = "off" | "sound card" | "midi" | "update" | "dark";

export class DemoUnit extends Simulator {
  readonly name = "Demo unit";
  power: Power = "off";
  /** kept through power-off, as on the unit */
  firmware: "original" | "ours" | "broken";
  private midiMode: boolean;
  private mem = new Uint8Array(0x40000);
  private table: Lamp[] = Array.from({ length: 28 }, () => ({ c: OFF, blink: 0 }));
  private phase = new Uint16Array(28);
  private held: number[] = [];
  private lastNote = -1;
  private age = HOLD;
  private tick = 0;
  private wrapDark = 0;
  private armed = [true, true];

  constructor(firmware: "original" | "ours" = "ours", midi = firmware === "ours") {
    super(10);
    this.firmware = firmware;
    this.midiMode = midi;
    this.mem.set([0, 1, 1, 6, 0, 1, 0], S);
    this.switchOn();
  }

  switchOff() {
    this.power = "off";
    this.held = [];
    this.mem.fill(0, AT.lights - RAM, AT.lights - RAM + 84);
  }
  /** @param keys held at power-on */
  switchOn(keys: "none" | "D + A" | "Anti-Feedback + Recorder" = "none") {
    const kept = this.mem.slice(S + 3, S + 7);
    this.mem.fill(0);
    for (let n = 0; n < 28; n++) this.mem[AT.table - RAM + 0x48 * n] = n;
    this.mem.set([0, 1, 0, kept[0] ?? 6, 0, 1, kept[3] ?? 0, 0, 0, 1, 1], S);
    this.mem[S + 0xae] = this.mem[S + 0xaf] = 1;
    this.word(0x18, 2660);
    this.word(0x1a, 1230);
    this.word(0x1c, 900);
    this.word(0x1e, 1430);
    this.word(0x28, FULL);
    this.raw = [2660, 1230, 900, 1430];
    if (keys === "Anti-Feedback + Recorder") this.power = "update";
    else if (this.firmware === "broken") this.power = "dark";
    else {
      if (keys === "D + A" && this.firmware === "ours") this.midiMode = !this.midiMode;
      this.power = this.firmware === "ours" && this.midiMode ? "midi" : "sound card";
    }
  }
  private raw = [0, 0, 0, 0];
  private word(at: number, v?: number) {
    if (v !== undefined) {
      this.mem[S + at] = v & 255;
      this.mem[S + at + 1] = v >> 8;
    }
    return u16(this.mem, S + at);
  }
  private get(at: number) {
    return this.mem[S + at] ?? 0;
  }
  private put(at: number, v: number) {
    this.mem[S + at] = v;
  }
  /** 0 silent, 1 good, 2 high, 3 too high: the sound the demo singer makes */
  level(n: number) {
    this.put(8, n);
  }
  get guide() {
    return this.power === "midi" && this.get(0) === 1 && this.get(4) === 1;
  }
  /** the note the voice should follow, or -1 */
  get target() {
    return this.held.length || this.age < HOLD ? this.lastNote : -1;
  }
  /** Somebody at the box turns a knob or presses a button there. */
  byHand(what: { knob: number; value: number } | { event: number }) {
    if ("event" in what) this.event(what.event);
    else this.turn(what.knob, what.value);
  }

  protected answer(m: Uint8Array) {
    if (this.power !== "midi") return null;
    return answerMonitor(monitor, m, {
      info: PING_INFO,
      memory: (a, n) => (a >= RAM && a + n <= RAM + this.mem.length ? this.mem.subarray(a - RAM, a - RAM + n) : null),
      call: (a, args) => {
        const p = (args[0] ?? 0) - RAM;
        if (p < 0 || p >= this.mem.length) return null;
        if (a === AT.button) this.event(this.mem[p] ?? 0);
        else if (a === AT.turn) this.turn(this.mem[p + 2] ?? 0, u16(this.mem, p));
        else return null;
        return 0;
      },
    });
  }
  protected short(m: Uint8Array) {
    if (this.power !== "midi" || ((m[0] ?? 0) & 15) !== GUIDE_CHANNEL - 1) return;
    const kind = (m[0] ?? 0) >> 4, n = m[1] ?? 0;
    const had = this.held.length;
    if (kind === 8 || kind === 9) {
      this.held = this.held.filter((k) => k !== n);
      if (kind === 9 && m[2]) this.held.push(n);
      if (this.held.length) this.lastNote = this.held[this.held.length - 1] ?? -1;
      else if (had) this.age = 0;
    } else if (kind === 11 && (n === 123 || n === 120)) {
      this.held = [];
      this.age = HOLD;
    }
  }

  private event(n: number) {
    if (n <= 6) {
      if (this.get(4) !== 1) this.put(3, 6 - n);
      else if (!this.guide && [0, 10].includes(this.get(0xf))) {
        this.put(0xf, 1);
        this.tick = 0;
      }
    }
    if (n === 7) this.put(6, (this.get(6) + 1) % 4);
    const r = this.get(0xb);
    if (n === 8) {
      this.put(0xb, [1, 2, 3, 2, 2][r] ?? 0);
      if (r === 0) (this.word(0x14, 0), this.word(0x16, 0));
      if (r === 1) (this.word(0x16, Math.max(1, this.word(0x14))), this.word(0x14, 0));
    }
    if (n === 0x1f && (r === 2 || r === 3)) this.put(0xb, 4);
    if (n === 0x1e && r >= 2) this.put(0xb, 0);
    const set: Record<number, [number, number, number?]> = {
      0x09: [0, 1], 0x14: [0, 0], 0x0a: [2, 0], 0x15: [2, 1], 0x0e: [1, 0], 0x0f: [1, 2], 0x18: [1, 1, 0], 0x19: [1, 1, 2],
      0x10: [5, 0], 0x11: [5, 2], 0x1a: [5, 1, 0], 0x1b: [5, 1, 2], 0x0c: [4, 2], 0x0d: [4, 0], 0x16: [4, 1, 0], 0x17: [4, 1, 2],
    };
    const s = set[n];
    if (!s || (s[2] !== undefined && this.get(s[0]) !== s[2])) return;
    this.put(s[0], s[1]);
    if (s[0] === 4) this.put(0xf, s[1] === 1 ? 0 : 10);
  }
  private turn(cc: number, v: number) {
    if (cc <= 3) {
      const at = [0x18, 0x1c, 0x1a, 0x1e][cc] ?? 0x18;
      this.raw[(at - 0x18) / 2] = v;
      return void this.word(at, v);
    }
    const i = cc - 4;
    if (i !== 0 && i !== 1) return;
    if (this.get(0xac + i)) {
      const part = Math.max(0, Math.min(1, (v - 1500) / 2000)); // momentary: by pressure
      if (i === 1) this.word(0x28, Math.round(part * FULL));
      else {
        this.word(0x18, Math.round((this.raw[0] ?? 0) * part));
        this.word(0x1a, Math.round((this.raw[1] ?? 0) * part));
      }
      return;
    }
    if (v >= 3500 && this.armed[i]) {
      this.armed[i] = false;
      const on = this.get(0xae + i) ? 0 : 1;
      this.put(0xae + i, on);
      this.put(9 + i, on);
      if (i === 1) this.word(0x28, on ? FULL : 0);
    } else if (v <= 2000) this.armed[i] = true;
  }

  protected loop() {
    if (this.power === "off" || this.power === "dark" || this.power === "update") return;
    this.tick++;
    // the lights' driver runs before the drawing, so a change shows two loops later
    const f = AT.lights - RAM;
    this.table.forEach((l, n) => {
      const dark = l.blink > 0 && (this.phase[n] = ((this.phase[n] ?? 0) + 1) % (2 * l.blink)) >= l.blink;
      for (let k = 0; k < 3; k++) this.mem[f + 3 * n + k] = dark ? 0 : (l.c[k as 0 | 1 | 2] ?? 0);
    });
    if (!this.held.length && this.age < HOLD) this.age++;
    const k = this.get(0xf);
    if (this.get(4) === 1 && !this.guide && k >= 1 && k <= 9 && this.tick % 50 === 0) {
      this.put(0xf, k + 1);
      if (k === 8) (this.put(0x10, 9), this.put(0x11, 1)); // the demo singer sings in A minor
    }
    const r = this.get(0xb);
    if (r >= 1 && r <= 3 && this.tick % 10 === 0) {
      const p = this.word(0x14) + 1;
      if (r === 1) {
        this.word(0x14, p);
        if (p >= 0x294) (this.word(0x16, p), this.word(0x14, 0), this.put(0xb, 2));
      } else if (p >= this.word(0x16)) (this.word(0x14, 0), (this.wrapDark = 20));
      else this.word(0x14, p);
    }
    if (this.wrapDark) this.wrapDark--;
    this.draw();
  }
  private lamp(n: number, c: RGB, blink = 0) {
    const l = this.table[n];
    if (l && l.blink !== blink) this.phase[n] = 0;
    this.table[n] = { c, blink };
  }
  private draw() {
    const part = (c: RGB, p: number): RGB => [Math.floor(c[0] * p), Math.floor(c[1] * p), Math.floor(c[2] * p)];
    const pitch = this.get(9), fx = this.get(10) ? this.word(0x28) / FULL : 0;
    ([[YELLOW, 0x18, pitch], [[86, 240, 244], 0x1a, pitch], [[64, 171, 0], 0x1c, fx], [[137, 45, 203], 0x1e, fx]] as [RGB, number, number][]).forEach(([c, at, on], i) => {
      for (let j = 0; j < 4; j++) this.lamp(4 * i + j, part(c, (this.word(at) / FULL) * on));
    });
    const keys: { c: RGB; blink: number }[] = Array.from({ length: 7 }, () => ({ c: OFF, blink: 0 }));
    const show = (semitone: number, c: RGB, blink = 0) => {
      const names = [0, 2, 4, 5, 7, 9, 11];
      names.forEach((s, i) => {
        if (s === semitone || (!names.includes(semitone) && Math.abs(s - semitone) === 1)) keys[i] = { c, blink };
      });
    };
    const mode = this.get(4), k = this.get(0xf);
    if (this.guide) {
      if (this.target >= 0) show(this.target % 12, this.held.length ? ORANGE : BLUE);
    } else if (mode !== 1) keys[6 - this.get(3)] = { c: mode === 2 ? BLUE : ORANGE, blink: 0 };
    else if (k === 0) keys.fill({ c: RED, blink: 25 });
    else if (k === 1) keys[0] = { c: RED, blink: 15 };
    else if (k <= 8) for (let i = 0; i < k - 1; i++) keys[i] = { c: RED, blink: 0 };
    else show(this.get(0x10), this.get(0x11) ? BLUE : ORANGE, k === 9 ? 10 : 0);
    keys.forEach((l, i) => this.lamp(0x16 - i, l.c, l.blink));
    this.lamp(0x17, pitch ? BLUE : OFF);
    this.lamp(0x1a, part([255, 74, 16], fx));
    this.lamp(0x18, [OFF, YELLOW, ORANGE, RED][this.get(6)] ?? OFF);
    const r = this.get(0xb);
    this.lamp(0x19, r === 1 || r === 3 ? RED : r === 2 ? (this.wrapDark ? OFF : GREEN) : r === 4 ? BLUE : OFF, r === 4 ? 40 : 0);
    this.lamp(0x1b, [OFF, GREEN, YELLOW, RED][this.get(8)] ?? OFF);
  }

  /** Take a firmware image in update mode. Cancelling half-way leaves a unit that doesn't start, but update mode still works. */
  async install(which: "original" | "ours", o: { progress: (part: number) => void; cancelled: () => boolean; ms?: number }) {
    if (this.power !== "update") throw new Error("The unit is not in update mode");
    this.firmware = "broken";
    for (let i = 1; i <= 50; i++) {
      await new Promise((r) => setTimeout(r, (o.ms ?? 6000) / 50));
      if (o.cancelled()) throw new Error("Stopped half-way");
      o.progress(i / 50);
    }
    this.firmware = which;
    this.midiMode = false;
  }
}
