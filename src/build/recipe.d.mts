import type { Recipe } from "../install/recipe.js";
export interface Allowed {
  /** a share (0.08) of the maker's bytes that is knowingly let into the recipe, and so made public */
  makersBytes?: number;
}
export interface Share { bytes: number; of: number; share: number; most: { at: number; bytes: number }; worst: { at: number; bytes: number } }
export declare function makeRecipe(maker: Uint8Array, ours: Uint8Array, version: string, allowed?: Allowed): Recipe;
/** how many of our bytes in a recipe stand in the maker's file too, in pieces of 8 or more */
export declare function makersShare(maker: Uint8Array, recipe: Recipe): Share;
export declare function percent(share: number): string;
/** "--makers-bytes 8%", taken out of a script's arguments */
export declare function allowedIn(args: string[]): Allowed;
/** the share in words, for a script to print */
export declare function shareWords(maker: Uint8Array, recipe: Recipe, allowed?: Allowed): string;
