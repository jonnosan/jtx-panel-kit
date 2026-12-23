/** The four-command SysEx monitor our firmwares share: ping, peek, poke, call. Pure functions, no I/O.
 *  Numbers are 7 bits a byte, low first; data is nibble pairs, high first. Header and limits belong to the device. */
import { checkFree, type FreeArea } from "./memory.js";

export const v7 = (n: number, k: number) => Array.from({ length: k }, (_, i) => Math.floor(n / 2 ** (7 * i)) & 127);
export const from7 = (b: ArrayLike<number>, at: number, k: number) => {
  let n = 0;
  for (let i = k - 1; i >= 0; i--) n = n * 128 + (b[at + i] ?? 0);
  return n;
};
export const nibbles = (d: ArrayLike<number>) => Array.from(d).flatMap((x) => [x >> 4, x & 15]);
export const fromNibbles = (b: ArrayLike<number>, at: number, n: number) => Uint8Array.from({ length: n }, (_, i) => ((b[at + 2 * i] ?? 0) << 4) | (b[at + 2 * i + 1] ?? 0));
export const sum7 = (d: ArrayLike<number>) => Array.from(d).reduce((a, x) => a + x, 0) & 127;

export type Request =
  | { op: "ping" }
  | { op: "peek"; address: number; length: number }
  | { op: "poke"; address: number; data: Uint8Array }
  | { op: "call"; address: number; args: number[] };
export type Reply =
  | { op: "ping"; info: number[] }
  | { op: "peek"; address: number; data: Uint8Array }
  | { op: "poke"; address: number; sum: number }
  | { op: "call"; result: number }
  | { op: "refused"; command: number };

const OPS = { ping: 0, peek: 1, poke: 2, call: 3 } as const;

export class Monitor {
  /** @param header from F0 on, @param max the most data bytes in one message, @param free where a poke may land (rule Q10);
   *  without it no poke is made at all */
  constructor(readonly header: readonly number[], readonly max: number, readonly free: readonly FreeArea[] = []) {}

  encode(r: Request): Uint8Array {
    const body =
      r.op === "ping" ? []
      : r.op === "peek" ? [...v7(r.address, 5), ...v7(r.length, 2)]
      : r.op === "poke" ? [...v7(r.address, 5), ...v7(r.data.length, 2), ...nibbles(r.data)]
      : [...v7(r.address, 5), ...r.args.flatMap((a) => v7(a, 5))];
    const n = r.op === "peek" ? r.length : r.op === "poke" ? r.data.length : 0;
    if (n > this.max) throw new RangeError(`${n} bytes: this unit takes at most ${this.max}`);
    if (r.op === "poke") checkFree(this.free, r.address, r.data.length);
    return Uint8Array.from([...this.header, OPS[r.op], ...body, 0xf7]);
  }

  private body(m: Uint8Array): Uint8Array | null {
    return this.header.every((b, i) => m[i] === b) && m[m.length - 1] === 0xf7 && m.length > this.header.length + 1 ? m.subarray(this.header.length, -1) : null;
  }

  decodeRequest(m: Uint8Array): Request | null {
    const b = this.body(m);
    if (!b) return null;
    const address = from7(b, 1, 5);
    const length = from7(b, 6, 2);
    if (b[0] === 0) return { op: "ping" };
    if (b[0] === 1 && b.length === 8) return { op: "peek", address, length };
    if (b[0] === 2 && b.length === 8 + 2 * length) return { op: "poke", address, data: fromNibbles(b, 8, length) };
    if (b[0] === 3 && b.length >= 6 && b.length <= 26 && (b.length - 1) % 5 === 0)
      return { op: "call", address, args: Array.from({ length: (b.length - 6) / 5 }, (_, i) => from7(b, 6 + 5 * i, 5)) };
    return null;
  }

  encodeReply(r: Reply): Uint8Array {
    const body =
      r.op === "ping" ? [0x40, ...r.info]
      : r.op === "peek" ? [0x41, ...v7(r.address, 5), ...v7(r.data.length, 2), ...nibbles(r.data)]
      : r.op === "poke" ? [0x42, ...v7(r.address, 5), r.sum]
      : r.op === "call" ? [0x43, ...v7(r.result, 5)]
      : [0x7f, r.command];
    return Uint8Array.from([...this.header, ...body, 0xf7]);
  }

  decodeReply(m: Uint8Array): Reply | null {
    const b = this.body(m);
    if (!b) return null;
    if (b[0] === 0x40) return { op: "ping", info: Array.from(b.subarray(1)) };
    if (b[0] === 0x41 && b.length >= 8 && b.length === 8 + 2 * from7(b, 6, 2)) return { op: "peek", address: from7(b, 1, 5), data: fromNibbles(b, 8, from7(b, 6, 2)) };
    if (b[0] === 0x42 && b.length === 7) return { op: "poke", address: from7(b, 1, 5), sum: b[6] ?? 0 };
    if (b[0] === 0x43 && b.length === 6) return { op: "call", result: from7(b, 1, 5) };
    if (b[0] === 0x7f && b.length === 2) return { op: "refused", command: b[1] ?? 0 };
    return null;
  }
}
