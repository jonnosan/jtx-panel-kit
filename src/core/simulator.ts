/** A simulated unit as a Port. It works in loops, as the real ones do: one command is taken per loop and the reply comes after
 *  the loop. A unit that holds one command at a time (`queue` 1, the default) drops one that arrives while another waits, with
 *  no error; a unit with an input buffer holds up to `queue` and drops past that. `faults` makes it misbehave on purpose. */
import { type Port, tellAll } from "./port.js";
import type { Monitor, Reply, Request } from "./monitor.js";
import { every } from "./timer.js";

export abstract class Simulator implements Port {
  abstract readonly name: string;
  readonly faults = { silent: false, dropped: 0 };
  private waiting: Uint8Array[] = [];
  private ears = new Set<(m: Uint8Array) => void>();
  private timer: (() => void) | null = null;

  constructor(private readonly loopMs: number, private readonly o: { queue?: number } = {}) {}

  /** One pass of the unit's main loop. */
  protected abstract loop(): void;
  /** What the unit says to a whole SysEx message, or null: it says nothing (not for it, or no firmware of ours). `answerMonitor` below does it for the
   *  four-command monitor; for commands of its own see core/frames. */
  protected abstract answer(message: Uint8Array): Uint8Array | null;
  /** Notes and controllers: they act at once. */
  protected abstract short(message: Uint8Array): void;

  send(m: Uint8Array, _at?: number) {
    if (this.faults.silent) return;
    if (m[0] !== 0xf0) return this.short(m);
    if (this.waiting.length >= (this.o.queue ?? 1)) this.faults.dropped++;
    else this.waiting.push(m.slice());
  }
  listen(fn: (m: Uint8Array) => void) {
    this.ears.add(fn);
    return () => void this.ears.delete(fn);
  }
  step(times = 1) {
    for (let i = 0; i < times; i++) {
      this.loop();
      const m = this.waiting.shift();
      if (!m) continue;
      const reply = this.answer(m);
      if (reply && !this.faults.silent) tellAll(this.ears, reply);
    }
  }
  start() {
    let last = performance.now();
    this.timer ??= every(() => {
      const n = Math.min(20, Math.floor((performance.now() - last) / this.loopMs));
      last = n === 20 ? performance.now() : last + n * this.loopMs;
      this.step(n);
    }, this.loopMs);
  }
  close() {
    this.timer?.();
    this.timer = null;
  }
}

/** The four-command monitor over a stretch of memory and a table of routines. */
export function answerMonitor(monitor: Monitor, message: Uint8Array, unit: { info: number[]; memory(address: number, length: number): Uint8Array | null; call(address: number, args: number[]): number | null }): Uint8Array | null {
  if (!monitor.header.every((b, i) => message[i] === b)) return null;
  const r: Request | null = monitor.decodeRequest(message);
  const refused: Reply = { op: "refused", command: message[monitor.header.length] ?? 0 };
  let reply: Reply = refused;
  if (r?.op === "ping") reply = { op: "ping", info: unit.info };
  else if (r?.op === "peek") {
    const d = r.length <= monitor.max ? unit.memory(r.address, r.length) : null;
    if (d) reply = { op: "peek", address: r.address, data: d.slice() };
  } else if (r?.op === "poke") {
    const d = unit.memory(r.address, r.data.length);
    if (d) {
      d.set(r.data);
      reply = { op: "poke", address: r.address, sum: r.data.reduce((a, x) => a + x, 0) & 127 };
    }
  } else if (r?.op === "call") {
    const v = unit.call(r.address, r.args);
    if (v !== null) reply = { op: "call", result: v };
  }
  return monitor.encodeReply(reply);
}
