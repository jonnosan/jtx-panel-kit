/** The demo unit: a model of an SR-18 on V2.07 behind the monitor, for trying the page with no hardware. It holds none of
 *  Alesis's code. What it models, and only that: the screen buffer (24 bytes) and the run flag, the free SDRAM gap where the
 *  writer goes, and the writer's key calls. PLAY sets the run flag and STOP clears it; INC and DEC step a pattern number on its
 *  screen; every key is logged. Its screen text is a model, not the unit's layout. Calling the writer when it is not in RAM
 *  crashes it, as it crashes the unit: it answers nothing until it is switched off and on. */
import { Simulator, answerMonitor } from "../../../src/core/simulator.js";
import { AT, OP_CALL, WRITER, keyName, monitor } from "./device.js";

const GAP = { from: 0x1f35b8, to: 0x200000 };
const PANEL = { from: AT.screen, to: AT.running + 1 };
const LOOP_MS = 5;
const BEAT_LOOPS = 100; // 500 ms a beat: 120 BPM

export interface Heard {
  at: number;
  code: number;
  down: boolean;
}

export class DemoUnit extends Simulator {
  readonly name = "Demo unit";
  on = true;
  crashed = false;
  pattern = 0;
  heard: Heard[] = [];
  private gap = new Uint8Array(GAP.to - GAP.from);
  private panel = new Uint8Array(PANEL.to - PANEL.from);
  private loops = 0;
  private beat = 0;
  private ears2 = new Set<() => void>();

  constructor() {
    super(LOOP_MS, { queue: 16 }); // MIDI comes in through a buffer: a poke and a call sent at once are both taken
    this.draw();
  }
  /** told when it hears a key or changes power */
  onChange(fn: () => void) {
    this.ears2.add(fn);
    return () => void this.ears2.delete(fn);
  }
  private tell() {
    for (const e of [...this.ears2]) e();
  }
  get running() {
    return this.panel[AT.running - PANEL.from] !== 0;
  }
  switchOff() {
    this.on = false;
    this.faults.silent = true;
    this.tell();
  }
  /** RAM is lost: the writer has to be loaded again. */
  switchOn() {
    this.on = true;
    this.crashed = false;
    this.faults.silent = false;
    this.gap.fill(0);
    this.setRunning(false);
    this.tell();
  }

  protected loop() {
    if (!this.on || this.crashed || !this.running) return;
    if (++this.loops % BEAT_LOOPS === 0) {
      this.beat = (this.beat % 4) + 1;
      this.draw();
    }
  }
  protected short() {
    // notes and controllers: the demo makes no sound
  }
  protected answer(m: Uint8Array) {
    if (!this.on || this.crashed) return null;
    return answerMonitor(monitor, m, {
      info: [1, 0x4d],
      memory: (a, n) => (a >= GAP.from && a + n <= GAP.to ? this.gap.subarray(a - GAP.from, a - GAP.from + n) : a >= PANEL.from && a + n <= PANEL.to ? this.panel.subarray(a - PANEL.from, a - PANEL.from + n) : null),
      call: (a) => (a === AT.writer ? this.runWriter() : null),
    });
  }

  private runWriter(): number | null {
    const at = AT.writer - GAP.from;
    if (!WRITER.every((b, i) => this.gap[at + i] === b)) {
      this.crashed = true; // jumping into whatever is there
      this.faults.silent = true;
      this.tell();
      return null;
    }
    const p = new DataView(this.gap.buffer, AT.params - GAP.from, 16);
    const [op, fn, kind, code] = [0, 4, 8, 12].map((o) => p.getUint32(o, true)) as [number, number, number, number];
    if (op !== OP_CALL || fn !== AT.broadcast || (kind !== AT.keyDown && kind !== AT.keyUp)) return 0;
    this.key(code, kind === AT.keyDown);
    return 0;
  }
  private key(code: number, down: boolean) {
    this.heard.unshift({ at: Date.now(), code, down });
    this.heard.length = Math.min(this.heard.length, 12);
    if (down) {
      if (code === 20) this.setRunning(true);
      if (code === 19) this.setRunning(false);
      if (code === 16 && !this.running) this.pattern = (this.pattern + 1) % 100;
      if (code === 8 && !this.running) this.pattern = (this.pattern + 99) % 100;
      this.draw();
    }
    this.tell();
  }
  private setRunning(on: boolean) {
    this.panel[AT.running - PANEL.from] = on ? 1 : 0;
    this.beat = 1;
    this.loops = 0;
    this.draw();
  }
  private draw() {
    const n = String(this.pattern).padStart(2, "0");
    const text = (this.running ? `PLAYING  BEAT ${this.beat}`.padEnd(16) + `PTN ${n}` : `PATTERN ${n}`.padEnd(16) + "DEMO").padEnd(24, " ");
    for (let i = 0; i < 24; i++) this.panel[AT.screen - PANEL.from + i] = text.charCodeAt(i);
  }
  /** What it heard, for the page. */
  heardText() {
    return this.heard.map((h) => `${keyName(h.code)} ${h.down ? "down" : "up"}`);
  }
}
