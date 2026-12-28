/** Ways into a unit that the example doesn't have, whole, for the tests and the page tests/parts/routes.tsx: a firmware that goes as SysEx over the page's own
 *  MIDI connection to a unit that says nothing meanwhile, one whose last blocks rewrite the unit's own update mode, and one that
 *  takes blocks over MIDI while it runs, answers each, and must stay on after a break; and a unit whose "OK" can be false (`HastyUnit`). All of it is invented. */
import type { Link } from "../src/core/link.js";
import { sha256 } from "../src/files/bytes.js";
import type { Images, Route } from "../src/install/installer.js";
import { sendBlocks, sendTimed, type Stream } from "../src/install/send.js";
import type { Line } from "../src/core/line.js";
import { lineWire, type Wire, WireError } from "../src/install/wire.js";

export const PARTS = 6;
const image = async (seed: number) => { const bytes = Uint8Array.from({ length: PARTS }, (_, i) => (i * 5 + seed) & 127); return { bytes, sum: await sha256(bytes) }; };
/** any file will do: what is made from it is ours */
export const images = async (): Promise<Images> => ({ on: await image(1), off: await image(2) });
/** One message of the firmware. The sixth completes it: only then does the unit write. */
export const message = (n: number, b: number) => Uint8Array.of(0xf0, 0x7d, 0x55, n, b, 0xf7);

export interface Unit {
  /** what stands between two messages, ms */
  waitMs?: number;
  /** ms it writes after the last one */
  lastMs?: number;
}
/** SysEx, a given time apart, over the connection that the page has anyway. */
export const sysexRoute = (link: () => Link, { waitMs = 5, lastMs = 20 }: Unit = {}, more: Partial<Route<Stream>> = {}): Route<Stream> => ({
  name: "sysex-unit", midi: true, silent: true,
  blocks: () => PARTS, mostBytes: 1 << 16, images, pretendImages: images,
  // it writes once it has everything: until then nothing has changed, and from then on its power must stay on
  firstWritten: PARTS - 1, keepOnFrom: () => PARTS - 1,
  cant: () => null,
  open: async () => link().stream(),
  pretend: (_way, pull) => { let n = 0; return { send: () => void n++, lost: () => (pull && n > PARTS / 2 ? "The pretend cable was pulled." : null) }; },
  greet: async () => null, // it can't be asked
  send: (to, { bytes, sum }, watch) => sendTimed(to, bytes, { allowed: [sum], messages: (b) => Array.from(b, (x, n) => message(n, x)), waitMs: (n) => (n < PARTS - 1 ? waitMs : lastMs), firstWritten: Infinity, keepOnAtEnd: true }, watch),
  close: () => undefined,
  again: "Switch it on with both arrow keys held.",
  ...more,
});

/** Blocks with answers. The unit stops answering at block `dieAt`; from block `keepOnFrom` on it rewrites its update mode. */
export const lastPartRoute = (o: { dieAt?: () => number; blockMs?: number; keepOnFrom?: number; finish?: () => Promise<string | null> } = {}, more: Partial<Route<Wire>> = {}): Route<Wire> => {
  const { dieAt = () => Infinity, blockMs = 1, keepOnFrom = PARTS - 1, finish = async () => null } = o;
  const wire = (at: number): Wire => { let n = -1; return { send: async () => { if (n >= at) throw new WireError("closed"); }, receive: async () => (await new Promise((r) => setTimeout(r, blockMs)), n++ >= at ? null : Uint8Array.of(1)), close: async () => undefined }; };
  return {
    name: "last-part-unit", blocks: () => PARTS, mostBytes: 1 << 16, images, pretendImages: images, firstWritten: 0, keepOnFrom, cant: () => null,
    open: async () => wire(dieAt()), pretend: (_way, pull) => wire(pull ? PARTS - 1 : Infinity), greet: async () => null,
    send: (w, { bytes, sum }, watch) => sendBlocks(w, bytes, { allowed: [sum], ready: async () => null, start: Uint8Array.of(0xaa), startMs: 50, blocks: PARTS, block: (b, n) => [b.slice(n, n + 1)], blockMs: () => 50, refusal: () => null, silent: "The unit stopped answering.", firstWritten: 0, keepOnFrom, pauseMs: 0, finish }, watch),
    close: (w) => w.close(), again: "Switch it on with SHIFT held.", ...more,
  };
};

/** The pretend unit of the third way. It runs from its memory, so writing its flash changes nothing until it is switched off and on; then it starts what the
 *  flash holds if that is whole, and its update mode if not. Either firmware, and the update mode, says who it is and takes blocks. */
export class RunningUnit {
  runs: "original" | "ours" | "update mode" | "nothing" = "original";
  readonly flash = Array.from({ length: PARTS }, (_, i) => (i * 5 + 2) & 127);
  /** blocks written, in their order */
  readonly written: number[] = [];
  /** times that its power was cut */
  cuts = 0;
  hears(m: ArrayLike<number>): number[] | null {
    if (this.runs === "nothing" || m[1] !== 0x7d) return null;
    if (m[2] === 0x66) return [0xf0, 0x7d, 0x67, ["original", "ours", "update mode"].indexOf(this.runs), 0xf7];
    if (m[2] !== 0x68) return null;
    this.flash[m[3]!] = m[4]!, this.written.push(m[3]!);
    return [0xf0, 0x7d, 0x69, m[3]!, 0xf7];
  }
  off() { this.runs = "nothing", this.cuts++; }
  on() { const is = (seed: number) => this.flash.every((b, i) => b === ((i * 5 + seed) & 127)); this.runs = is(1) ? "ours" : is(2) ? "original" : "update mode"; }
}
/** what of a message is this way's, and not the page's own talk with the unit */
export const isUpdate = (m: ArrayLike<number>) => m[1] === 0x7d && m[2]! >= 0x66 && m[2]! <= 0x69;
const WHO = Uint8Array.of(0xf0, 0x7d, 0x66, 0xf7);
/** the line to one that stands beside the page, to practise on; its cable is pulled at block `goneAt` */
function lineTo(u: RunningUnit, blockMs: number, goneAt = Infinity): Line {
  let q: { at: number; m: Uint8Array }[] = [];
  const lost = () => (u.written.length >= goneAt ? "The pretend cable was pulled." : null), whole = () => { const w = lost(); if (w) throw new Error(w); };
  return {
    lost, drain: () => void (q = []), close: () => undefined,
    send: (m) => { whole(); const a = u.hears(m); if (a) q.push({ at: performance.now(), m: Uint8Array.from(a) }); },
    receive: async (ms) => { await new Promise((r) => setTimeout(r, q.length ? blockMs : Math.min(ms, 50))); whole(); return q.shift() ?? null; },
  };
}
export const runningRoute = (link: () => Link, { blockMs = 5, answerMs = 300, finish = async () => null }: { blockMs?: number; answerMs?: number; finish?: () => Promise<string | null> } = {}, more: Partial<Route<Wire>> = {}): Route<Wire> => {
  const ask = async (w: Wire) => { await w.send(WHO); return (await w.receive(answerMs))?.[2] === 0x67 ? null : "The unit doesn't answer."; };
  const wire = (l: Line | null) => l && lineWire(l, isUpdate);
  return {
    name: "running-unit", midi: true, stayOn: true, blocks: () => PARTS, mostBytes: 1 << 16, images, pretendImages: images, firstWritten: 0, cant: () => null,
    open: async () => wire(link().line()), pretend: (_way, pull) => wire(lineTo(new RunningUnit(), blockMs, pull ? PARTS / 2 : Infinity))!, greet: ask,
    send: (w, { bytes, sum }, watch) => sendBlocks(w, bytes, { allowed: [sum], ready: ask, start: WHO, startMs: answerMs, blocks: PARTS, block: (b, n) => [Uint8Array.of(0xf0, 0x7d, 0x68, n, b[n]!, 0xf7)], blockMs: () => answerMs, refusal: (a, to) => (to === "start" || a[3] === to ? null : "The unit said no."), silent: "The unit stopped answering.", firstWritten: 0, pauseMs: blockMs, finish }, watch),
    close: (w) => w.close(), again: "Keep the unit switched on.", ...more,
  };
};

/** Messages in a block of the next one. */
export const PIECES = 4;
export const piece = (block: number, n: number, b: number) => Uint8Array.of(0xf0, 0x7d, 0x70, block, n, b, 0xf7);
/** A unit that says OK to a block of four messages also when one of them was lost: then it has written nothing, and says it at once. A block that it writes takes
 *  it much longer, and that is all that tells the two apart. */
export class HastyUnit {
  static readonly WRITE_MS = 75;
  static readonly FALSE_MS = 3;
  readonly flash = new Map<number, number[]>();
  falseOks = 0;
  private got = new Map<number, number>();
  /** `lost`: this message never arrives. `reply`: an answer, `ms` from now */
  constructor(private readonly o: { lost?(m: Uint8Array): boolean; reply(ms: number, answer: number[], isFalse: boolean): void }) {}
  hears(m: Uint8Array) {
    if (m[2] !== 0x70 || this.o.lost?.(m)) return;
    this.got.set(m[4]!, m[5]!);
    if (m[4] !== PIECES - 1) return;
    const whole = this.got.size === PIECES;
    if (whole) this.flash.set(m[3]!, Array.from({ length: PIECES }, (_, i) => this.got.get(i)!));
    else this.falseOks++;
    this.got.clear();
    this.o.reply(whole ? HastyUnit.WRITE_MS : HastyUnit.FALSE_MS, [0xf0, 0x7d, 0x71, m[3]!, 0xf7], !whole);
  }
}
/** A sender for it. How soon a false OK comes is measured first, with a block that is short of a message on purpose; an OK that comes about as soon is
 *  none, and the block goes out again. Returns the blocks that went out more than once. */
export async function sendToHasty(line: Line, blocks: readonly (readonly number[])[]): Promise<number[]> {
  const send = async (block: number, from = 0) => {
    for (let i = from; i < PIECES - 1; i++) line.send(piece(block, i, blocks[block]![i]!));
    line.drain();
    const at = performance.now();
    line.send(piece(block, PIECES - 1, blocks[block]![PIECES - 1]!));
    const got = await line.receive(1000);
    if (got?.m[2] !== 0x71 || got.m[3] !== block) throw new Error("no answer");
    return got.at - at;
  };
  const soon = await send(0, 1), again: number[] = [];
  for (let b = 0; b < blocks.length; b++)
    for (let tries = 0; (await send(b)) <= soon + 25; ) {
      again.push(b);
      if (++tries > 2) throw new Error(`block ${b} doesn't go in`);
    }
  return again;
}
