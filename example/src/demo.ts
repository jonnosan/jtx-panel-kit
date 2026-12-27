/** DEVICE FILE: the pretend unit. With our firmware or, as a stock one, with the maker's; and in update mode, to practise an install on.
 *
 *  Make this one first and make it honest: it answers as slowly as the unit, drops what the unit drops and fails as the unit fails, because everything
 *  else on the page is built and tested on it. Where the maker's code runs in an emulator, hold this to recorded answers (the skill make-web-panel, B3).
 *  If the device makes sound, the demo unit should too (web-editor W2): Web Audio, begun by the owner's click. */
import { answerMonitor, Simulator } from "jtx-panel-kit/core/simulator";
import { sleep } from "jtx-panel-kit/core/timer";
import { type Wire, WireError } from "jtx-panel-kit/install/wire";
import { AT, BLOCK, COLS, DEVICE_ID, monitor, NEWEST, PORT_NAME, sumOf, valueWords } from "./device.js";

const NAMES = ["Slow tide", "Tin whistle", "Copper", "Low road", "Paper bell", "Night bus", "Gravel", "First light"];
const KNOBS = ["TONE", "DRIVE", "ECHO", "LEVEL"];

export class DemoUnit extends Simulator {
  readonly name = PORT_NAME;
  /** notes sounding now */
  readonly sounding = new Set<number>();
  /** keys that are down now */
  readonly down = new Set<number>();
  private readonly face = new Uint8Array(AT.faceLength).fill(0x20);
  private readonly knobs = Uint8Array.of(64, 20, 0, 90);
  private program = 0;
  private playing = false;
  private turned = 0;
  private loops = 0;

  /** @param stock with the maker's own firmware: it plays notes and takes controllers, and never answers this page */
  constructor(readonly stock = false) {
    super(2, { queue: 4 });
    this.draw();
  }
  private draw() {
    const id = KNOBS[this.turned] ?? "", v = this.knobs[this.turned] ?? 0;
    const lines = [`${String(this.program + 1).padStart(2, "0")} ${NAMES[this.program]}`, this.down.has(1) ? "MODE: no modes" : this.playing ? "playing" : `${id} ${valueWords(id.toLowerCase(), v)}`];
    this.face.set([...lines.map((l) => l.padEnd(COLS / 2)).join("")].map((c) => c.charCodeAt(0)));
    this.face[COLS] = this.program;
    this.face[COLS + 1] = (this.down.has(2) ? 1 : 0) | (this.playing && this.loops % 250 < 125 ? 2 : 0);
    this.face.set(this.knobs, COLS + 2);
  }
  protected loop() {
    this.loops++;
    if (this.playing) this.draw();
  }
  protected short(m: Uint8Array) {
    const [status = 0, a = 0, v = 0] = m;
    if (status === 0x90 && v) this.sounding.add(a);
    else if (status === 0x90 || status === 0x80) this.sounding.delete(a);
    else if (status === 0xb0 && a >= 20 && a < 24) this.turn(a - 20, v);
  }
  protected answer(m: Uint8Array) {
    if (this.stock) return null;
    return answerMonitor(monitor, m, {
      info: [NEWEST],
      memory: (at, length) => (at === AT.face && length === AT.faceLength ? this.face : null),
      call: (at, [code = 0]) => (at === AT.down ? this.key(code, true) : at === AT.up ? this.key(code, false) : null),
    });
  }
  private key(code: number, down: boolean) {
    if (down) this.down.add(code);
    else this.down.delete(code);
    if (down && (code === 3 || code === 4)) this.program = (this.program + (code === 4 ? 1 : NAMES.length - 1)) % NAMES.length;
    if (down && code === 5) this.playing = !this.playing;
    this.draw();
    return 0;
  }
  /** Somebody at the unit turns a knob. */
  turn(knob: number, value: number) {
    this.turned = knob;
    this.knobs[knob] = value;
    this.draw();
  }
}

/** The "maker's file" of an invented maker: noise of our own. A real page has nothing of the kind: its pretend unit gets pretend files (`pretendImages`),
 *  and the maker's file comes from its owner. */
export function pretendMaker(): Uint8Array {
  let s = 7;
  return Uint8Array.from({ length: 64 * BLOCK }, () => (s = (Math.imul(s, 1103515245) + 12345) >>> 0) >>> 24);
}

/** The pretend unit in update mode. `faults`: what goes wrong, counted in blocks from 0. */
export class DemoUpdate implements Wire {
  readonly flash: number[] = [];
  started = false;
  finished = false;
  private queue: Uint8Array[] = [];
  private gone = false;
  constructor(private readonly faults: { goneAt?: number; silentAt?: number; noAt?: number; other?: boolean } = {}, private readonly paceMs = 25) {}
  private there() {
    if (this.gone) throw new WireError("The unit was unplugged or switched off.");
  }
  async send(m: Uint8Array) {
    this.there();
    const n = (m[1] ?? 0) | ((m[2] ?? 0) << 8);
    if (m[0] === 1) this.queue.push(Uint8Array.of(0x81, ...(this.faults.other ? [9, 9] : DEVICE_ID)));
    if (m[0] === 2) (this.started = true), (this.flash.length = 0), this.queue.push(Uint8Array.of(0x82, 1));
    if (m[0] === 3) {
      if (n === this.faults.goneAt) return void (this.gone = true);
      const d = m.subarray(3, 3 + BLOCK), good = this.started && n * BLOCK === this.flash.length && sumOf(d) === m[3 + BLOCK] && n !== this.faults.noAt;
      if (good) this.flash.push(...d);
      if (n !== this.faults.silentAt) this.queue.push(Uint8Array.of(0x83, m[1] ?? 0, m[2] ?? 0, good ? 1 : 0));
    }
    if (m[0] === 4) (this.finished = true), this.queue.push(Uint8Array.of(0x84, 1));
  }
  async receive() {
    if (this.paceMs) await sleep(this.paceMs);
    this.there();
    return this.queue.shift() ?? null;
  }
  async close() {}
}
