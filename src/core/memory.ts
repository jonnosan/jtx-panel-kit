/** Rule Q10: a unit may be poked only in memory its data file lists as proven free, each stretch with how that was proved.
 *  The device app supplies the list; `Monitor` checks it before a poke is made into bytes, so no path can get past it. */

export interface FreeArea {
  /** first byte */
  from: number;
  /** one past the last byte */
  to: number;
  /** how it was shown to be free, in words */
  proof: string;
}

export class NotFree extends RangeError {
  constructor(readonly address: number, readonly length: number) {
    super(`poke 0x${address.toString(16)} (+${length}) is outside the memory proven free: refused, nothing sent`);
    this.name = "NotFree";
  }
}

/** The area that holds all of `length` bytes at `address`, or null. */
export const freeAreaOf = (free: readonly FreeArea[], address: number, length: number) =>
  free.find((a) => address >= a.from && address + Math.max(1, length) <= a.to) ?? null;

/** Throws NotFree unless all of the bytes lie inside one listed area. */
export function checkFree(free: readonly FreeArea[], address: number, length: number) {
  if (!Number.isInteger(address) || !Number.isInteger(length) || length < 0 || !freeAreaOf(free, address, length)) throw new NotFree(address, length);
}

/** A data file's list, as numbers or "0x…" strings, checked: each stretch non-empty, none overlapping, each with a proof. */
export function freeList(raw: readonly { from: number | string; to: number | string; proof: string }[]): FreeArea[] {
  const n = (v: number | string) => (typeof v === "number" ? v : Number(v));
  const out = raw.map((a) => ({ from: n(a.from), to: n(a.to), proof: a.proof }));
  out.forEach((a, i) => {
    if (!(a.to > a.from) || !a.proof.trim()) throw new RangeError(`free area ${i}: empty, or no proof`);
    if (out.some((b, j) => j !== i && a.from < b.to && b.from < a.to)) throw new RangeError(`free area ${i} overlaps another`);
  });
  return out;
}
