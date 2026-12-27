/** Our firmware made from the maker's file, in the browser. Only our own bytes are in a recipe: the owner brings the maker's image,
 *  and it is checked by SHA-256 before, at every place that is changed, and after. Nothing comes out that isn't exactly the image it
 *  should be, and what the device's data protects (its own update mode, the way back) can't be changed at all.
 *
 *  The result may be longer than the maker's: what lies between is FF, as in erased flash, or the recipe's `fill`. `edits` put our bytes in place, also beyond the
 *  maker's end; `append` lays pieces one after another from `padTo` on, ours or copied from elsewhere in the maker's image. */
import { fromHex, same, sha256 } from "../files/bytes.js";

/** What must be there in the maker's image, by its sum. */
export interface Was {
  at: number;
  length: number;
  sha256: string;
}
export interface Edit {
  at: number;
  what?: string;
  /** what our bytes replace. It says where a wrong recipe goes wrong; the sums of the whole say it in any case */
  was?: Was;
  /** our bytes, hex */
  now: string;
}
export type Piece = string | { from: number; length: number; was: Was };
export interface Recipe {
  version: string;
  /** SHA-256 of the maker's image, and of ours */
  stock: string;
  result: string;
  /** ours is this long; left out: as long as the maker's */
  length?: number;
  /** the byte between the maker's end and our pieces; left out: FF */
  fill?: number;
  edits: readonly Edit[];
  append?: { padTo: number; pieces: readonly Piece[] };
}
export interface Rules {
  /** the maker's image's exact length */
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
  const length = r.length ?? rules.length;
  if (length < rules.length || r.append && (r.append.padTo < rules.length || r.append.padTo > length)) throw new RecipeError();
  const out = new Uint8Array(length).fill(r.fill ?? 0xff);
  out.set(from);
  const put = (at: number, bytes: Uint8Array, limit: number) => {
    const end = at + bytes.length;
    if (at < 0 || end > limit || rules.keep.some(([a, b]) => at < b && end > a)) throw new RecipeError();
    out.set(bytes, at);
  };
  const check = async (w: Was) => {
    if (w.at < 0 || w.at + w.length > from.length || (await sha256(from.subarray(w.at, w.at + w.length))) !== w.sha256) throw new RecipeError();
  };
  for (const e of r.edits) {
    const now = fromHex(e.now);
    if (e.was) await check(e.was);
    put(e.at, now, length);
  }
  let at = r.append?.padTo ?? length;
  for (const p of r.append?.pieces ?? []) {
    if (typeof p !== "string") {
      await check(p.was);
      if (p.from < p.was.at || p.from + p.length > p.was.at + p.was.length) throw new RecipeError(); // copied from what was checked
    }
    const bytes = typeof p === "string" ? fromHex(p) : from.slice(p.from, p.from + p.length);
    put(at, bytes, length);
    at += bytes.length;
  }
  if (at !== length || rules.keep.some(([a, b]) => !same(out.subarray(a, b), from.subarray(a, b))) || (await sha256(out)) !== r.result) throw new RecipeError();
  return out;
}
