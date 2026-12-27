/** A pretend unit with a sound chip in it, for the loader and the Sound code tab: pieces into a waiting room, a start that takes only what is whole, a way
 *  back, coefficients, and one place that keeps a program through power-off. No device is like it. */
import type { Port } from "../src/core/port.js";
import { type Exchange, Session } from "../src/core/session.js";
import { LoadFault, type Runs, type Step, STOCK } from "../src/soundcode/loader.js";

const HEAD = [0xf0, 0x7d, 0x5c], PING = 0, PUT = 1, START = 2, BACK = 3, COEF = 4, READ = 5, KEEP = 6;
export type Fault = "lost" | "mute" | "wrong" | "refuse" | "cut" | "off";
const nibbles = (b: readonly number[]) => b.flatMap((x) => [x >> 4, x & 15]), bytes = (m: ArrayLike<number>) => Array.from({ length: (m.length - 5) >> 1 }, (_, i) => (m[4 + 2 * i] as number) * 16 + (m[5 + 2 * i] as number));
export const message = (op: number, data: readonly number[] = []) => Uint8Array.from([...HEAD, op, ...nibbles(data), 0xf7]);
const sum = (b: readonly number[]) => b.reduce((n, x) => (n * 3 + x) & 255, 7);
/** An answer: 1 and its data, or null: refused. */
const answer = (op: number) => (m: Uint8Array) => (m[3] === (op | 0x40) ? (([ok, ...d]) => (ok ? d : null))(bytes(m)) : undefined);

export class PretendChip implements Port {
  name = "Pretend chip";
  on = true;
  plays: "stock" | "silence" | number[] = "stock";
  room: number[] = [];
  kept: number[] = [9, 9, 9];
  coefs = new Map<number, number>();
  /** what came in, by its command, pings and data left out */
  heard: number[] = [];
  /** the fault at the n-th message from now on, pings not counted; "off" and "cut" also from outside, as a person would */
  fault: { at: number; is: Fault } | null = null;
  /** the page's cable: told when it breaks */
  cut: () => void = () => undefined;
  private ears = new Set<(m: Uint8Array) => void>();
  constructor(readonly ms = 1) {}
  listen(fn: (m: Uint8Array) => void) { this.ears.add(fn); return () => void this.ears.delete(fn); }
  close() {}
  power(on: boolean) { this.on = on; if (!on) this.room = []; else this.plays = "stock", this.coefs.clear(); }
  send(m: Uint8Array) {
    const op = m[3] as number, d = bytes(m);
    let is: Fault | null = null;
    if (op !== PING) {
      this.heard.push(op);
      if (this.fault && --this.fault.at === 0) (is = this.fault.is), (this.fault = null);
    }
    if (is === "off") this.power(false);
    if (is === "cut") queueMicrotask(() => this.cut());
    if (!this.on || is === "lost") return;
    const data = is === "refuse" ? null : this.take(op, is === "wrong" ? d.map((x, i) => (i === d.length - 1 ? x ^ 1 : x)) : d);
    if (is !== "mute") setTimeout(() => this.on && this.ears.forEach((e) => e(message(op | 0x40, data ? [1, ...data] : [0]))), this.ms);
  }
  private take(op: number, d: number[]): number[] | null {
    if (op === PUT) return this.room.splice(d[0] as number, d.length - 1, ...d.slice(1)), [sum(d)];
    if (op === START) return d[0] === this.room.length ? ((this.plays = this.room.slice()), []) : null;
    if (op === BACK) return (this.plays = "stock"), [];
    if (op === COEF) return this.coefs.set(d[0] as number, d[1] as number), [];
    if (op === READ) return this.kept.slice();
    if (op === KEEP) return (this.kept = d.slice()), [];
    return [];
  }
}
export const ping = { message: message(PING), match: (m: Uint8Array) => (answer(PING)(m) ? true : undefined) };
const ask = async (x: Exchange, op: number, d: readonly number[] = []) => {
  const r = await x(message(op, d), answer(op));
  if (!r) throw new LoadFault("The unit refused it.");
  return r;
};
export const PIECE = 4;
/** A program in: its pieces, each checked, then the switch-over, then its values. The stock sound comes back on a fault at the switch-over or after it. */
export function loadSteps(id: string, name: string, program: readonly number[], values: Iterable<readonly [number, number]> = []): Step<Exchange>[] {
  const pieces = Array.from({ length: Math.ceil(program.length / PIECE) }, (_, i) => [i * PIECE, ...program.slice(i * PIECE, (i + 1) * PIECE)]);
  return [
    { words: "Sending the program", weight: 8, run: (c) => c.pieces(pieces, async (p) => { if ((await ask(c.x, PUT, p))[0] !== sum(p)) throw new LoadFault("A piece came back wrong. Nothing was loaded."); }) },
    { words: "Starting it", leaves: { is: "ours", id, name }, run: async (c) => {
      c.undo({ words: "Going back to the stock sound", leaves: STOCK, run: async (d) => void (await ask(d.x, BACK)) });
      await ask(c.x, START, [program.length]);
      for (const [slot, v] of values) await ask(c.x, COEF, [slot, v]);
    } },
  ];
}
export const backSteps = (): Step<Exchange>[] => [{ words: "Going back to the stock sound", leaves: STOCK, run: async (c) => void (await ask(c.x, BACK)) }];
export const setCoef = (x: Exchange, slot: number, v: number) => ask(x, COEF, [slot, v]);
/** Kept in the unit: what was there is put back on any fault, and what plays isn't touched. */
export function keepSteps(program: readonly number[]): Step<Exchange>[] {
  return [
    { words: "Reading what is kept now", run: async (c) => {
      const was = await ask(c.x, READ);
      c.check();
      c.undo({ words: "Putting back what was there", run: async (d) => void (await ask(d.x, KEEP, was)) });
    } },
    { words: "Writing it", run: async (c) => void (await ask(c.x, KEEP, program)) },
    { words: "Reading it back", firm: true, run: async (c) => { if ((await ask(c.x, READ)).join() !== program.join()) throw new LoadFault("The unit doesn't hold what was written to it."); } },
  ];
}
/** The unit with a session as a page has one: long jobs alone, the cable that breaks and is back at once. */
export function plugged(chip = new PretendChip(), ms = 40) {
  const session = new Session(chip, ping, ms, undefined, { ownOnly: true });
  chip.cut = () => { session.unplugged(); session.recheck(); };
  return { chip, session };
}
export const sameRuns = (r: Runs, chip: PretendChip) => r.is === "unknown" || (r.is === "stock" ? chip.plays === "stock" : r.is === "ours" && Array.isArray(chip.plays));
