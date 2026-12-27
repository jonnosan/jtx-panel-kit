/** Small things done to bytes. */
export function crc32(d: ArrayLike<number>): number {
  let c = 0xffffffff;
  for (let i = 0; i < d.length; i++) {
    c ^= d[i] ?? 0;
    for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
  }
  return (c ^ 0xffffffff) >>> 0;
}
export const same = (a: ArrayLike<number>, b: ArrayLike<number>) => {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
};
export const sha256 = async (bytes: Uint8Array): Promise<string> => {
  if (!globalThis.crypto?.subtle) throw new Error("This browser can't check files here: open the page by its https address");
  const sum = await crypto.subtle.digest("SHA-256", new Uint8Array(bytes));
  return toHex(new Uint8Array(sum));
};
export const toHex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
export function fromHex(hex: string): Uint8Array {
  if (hex.length % 2 || /[^0-9a-f]/.test(hex)) throw new Error("The page's own data is damaged: load it again");
  return Uint8Array.from({ length: hex.length / 2 }, (_, i) => parseInt(hex.slice(i * 2, i * 2 + 2), 16));
}
