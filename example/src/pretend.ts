/** DEVICE FILE: how long the maker's file is, and files of our own in its place, for the pretend unit and the tests. Never a maker's bytes here.
 *  `npm run recipe` runs this in Node as it is, so it imports nothing, and has no TypeScript in it but types. */

/** The maker's file has exactly so many bytes. How long ours is, the recipe says: longer, or the same where the change is made in place. */
export const STOCK = 64 * 256;

/** Noise of our own. */
export function pretendFile(length = STOCK, seed = 7): Uint8Array<ArrayBuffer> {
  let s = seed;
  return Uint8Array.from({ length }, () => (s = (Math.imul(s, 1103515245) + 12345) >>> 0) >>> 24);
}
