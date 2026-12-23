/** What went over the cable. The device's `describe` says what each message means and whether it is regular polling, which is
 *  counted and not kept unless asked for. Bounded by bytes: the oldest go first. Of a long message the start and the size stay. */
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
}
export type Describe = (dir: Direction, m: Uint8Array) => { text: string; poll?: boolean };

const KEEP = 80;

export class Log {
  entries: Entry[] = [];
  /** keep the regular polling too, from now on */
  all = false;
  private held = 0;
  pollCount = 0;
  private n = 0;
  private listeners = new Set<() => void>();
  constructor(private readonly describe: Describe, private readonly maxBytes = 12_000) {}

  add(dir: Direction, m: Uint8Array) {
    const d = this.describe(dir, m);
    if (d.poll) this.pollCount++;
    if (d.poll && !this.all) return;
    const e: Entry = { n: ++this.n, time: Date.now(), dir, bytes: m.slice(0, KEEP), size: m.length, text: d.text || "unknown", poll: d.poll ?? false };
    this.entries.push(e);
    this.held += e.bytes.length;
    while (this.held > this.maxBytes) this.held -= this.entries.shift()?.bytes.length ?? this.held;
    if (!e.poll) for (const l of this.listeners) l();
  }
  clear() {
    this.entries = [];
    this.held = 0;
    this.pollCount = 0;
    for (const l of this.listeners) l();
  }
  subscribe(fn: () => void) {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  }
}
export const hex = (e: { bytes: Uint8Array; size: number }, max = Infinity) => {
  const n = Math.min(max, e.bytes.length);
  return Array.from(e.bytes.subarray(0, n), (x) => x.toString(16).toUpperCase().padStart(2, "0")).join(" ") + (n < e.size ? ` … (${e.size} bytes)` : "");
};
