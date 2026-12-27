/** What went over the cable. The device's `describe` says what each message means in words, and how it is kept:
 *
 *  - `poll`: regular polling, counted and not kept unless `all` is set;
 *  - `group`: the bulk of a long job (a transfer, loading code): a run of messages of one group is one counting line, so it
 *    can't push the other lines out;
 *  - `hidden`: only that many leading bytes are kept (the header): the rest is file or firmware contents.
 *
 *  Bounded by bytes: the oldest go first. Of a long message the start and the size stay. */
import type { Direction } from "./port.js";

export interface Entry {
  n: number;
  time: number;
  dir: Direction;
  /** the start of the message, at most KEEP bytes */
  bytes: Uint8Array;
  size: number;
  text: string;
  poll: boolean;
  /** a counting line: its group's name and how many messages it stands for */
  group?: string;
  count: number;
}
export interface Meaning {
  text: string;
  poll?: boolean;
  group?: string;
  hidden?: number;
}
export type Describe = (dir: Direction, m: Uint8Array) => Meaning;
const KEEP = 80;

export class Log {
  entries: Entry[] = [];
  /** keep the regular polling too, from now on */
  all = false;
  private held = 0;
  pollCount = 0;
  private n = 0;
  private listeners = new Set<() => void>();
  constructor(private readonly describe: Describe, readonly maxBytes = 12_000) {}

  /** @param d what it means, for what doesn't come over the MIDI port (a firmware on its way over USB) */
  add(dir: Direction, m: Uint8Array, d: Meaning = this.describe(dir, m)) {
    if (d.poll) this.pollCount++;
    if (d.poll && !this.all) return;
    const last = this.entries[this.entries.length - 1];
    if (d.group && last?.group === d.group) {
      last.count++;
      last.size += m.length;
      last.time = Date.now();
      last.text = `${d.group}: ${last.count} messages, ${last.size.toLocaleString("en")} bytes`;
      return this.tell(false);
    }
    const keep = Math.min(KEEP, d.hidden ?? KEEP);
    const e: Entry = {
      n: ++this.n, time: Date.now(), dir, bytes: m.slice(0, keep), size: m.length, text: d.text || "unknown", poll: d.poll ?? false, count: 1,
      ...(d.group ? { group: d.group } : {}),
    };
    if (d.group) e.text = `${d.group}: 1 message, ${m.length} bytes (${e.text})`;
    this.entries.push(e);
    this.held += e.bytes.length;
    while (this.held > this.maxBytes && this.entries.length > 1) this.held -= this.entries.shift()?.bytes.length ?? this.held;
    this.tell(e.poll);
  }
  clear() {
    this.entries = [];
    this.held = 0;
    this.pollCount = 0;
    this.tell(false);
  }
  /** bytes kept just now */
  get size() {
    return this.held;
  }
  subscribe(fn: () => void) {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  }
  private tell(poll: boolean) {
    if (!poll) for (const l of this.listeners) l();
  }
}

export const hex = (e: { bytes: Uint8Array; size: number }, max = Infinity) => {
  const n = Math.min(max, e.bytes.length);
  return Array.from(e.bytes.subarray(0, n), (x) => x.toString(16).toUpperCase().padStart(2, "0")).join(" ") + (n < e.size ? ` … (${e.size} bytes)` : "");
};
