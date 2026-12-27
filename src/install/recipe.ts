/** Our firmware made from the maker's file, in the browser. Only our own bytes are in a recipe: the owner brings the maker's image,
 *  and it is checked by SHA-256 before, at every place that is changed, and after. Nothing comes out that isn't exactly the image it
 *  should be, and what the device's data protects (its own update mode, the way back) can't be changed at all. */
import { fromHex, same, sha256 } from "../files/bytes.js";

export interface Edit {
  at: number;
  what: string;
  /** what must be there before, by its sum */
  was: { at: number; length: number; sha256: string };
  /** our bytes, hex */
  now: string;
}
export interface Recipe {
  version: string;
  /** SHA-256 of the maker's image, and of ours */
  stock: string;
  result: string;
  edits: readonly Edit[];
}
export interface Rules {
  /** the image's exact length */
  length: number;
  /** [from, to) that must stay the maker's */
  keep: readonly (readonly [number, number])[];
}
export class RecipeError extends Error {
  override name = "RecipeError";
  constructor() {
    super("The page's own data doesn't fit the file: nothing was made. Load the page again.");
  }
}
export async function build(stock: Uint8Array, r: Recipe, rules: Rules): Promise<Uint8Array> {
  const from = new Uint8Array(stock); // a copy: what is checked is what is used
  if (from.length !== rules.length || (await sha256(from)) !== r.stock) throw new RecipeError();
  const out = new Uint8Array(from);
  for (const e of r.edits) {
    const now = fromHex(e.now), end = e.at + now.length;
    if (e.at < 0 || end > rules.length || rules.keep.some(([a, b]) => e.at < b && end > a)) throw new RecipeError();
    if ((await sha256(from.subarray(e.was.at, e.was.at + e.was.length))) !== e.was.sha256) throw new RecipeError();
    out.set(now, e.at);
  }
  if (rules.keep.some(([a, b]) => !same(out.subarray(a, b), from.subarray(a, b))) || (await sha256(out)) !== r.result) throw new RecipeError();
  return out;
}
