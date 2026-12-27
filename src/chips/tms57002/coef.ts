/** Coefficients of the TMS57002: numbers in real units (0.5, 800 Hz, 200 ms, -12 semitones) to the 32-bit words of its c() slots, and back into words.
 *  A coefficient is a signed fraction: 0x7FFFFFFF is just under 1, 0x80000000 is -1. What stands for a time or a frequency depends on the sample rate. */
import type { Kind, Kinds } from "../../soundcode/program.js";

/** The largest coefficient, used for 1. */
export const FULL = 0x7fffffff;
/** A signed fraction as a word; 1 and more give FULL. */
export function q31(x: number): number {
  if (!Number.isFinite(x)) throw new Error("not a number");
  if (x < -1) throw new Error(`${x} is below -1: a coefficient goes from -1 to 1`);
  return x >= 1 ? FULL : Math.min(FULL, Math.round(x * 2 ** 31)) >>> 0;
}
/** The fraction a word stands for. */
export const fraction = (w: number) => (w | 0) / 2 ** 31;
export const wordBytes = (w: number) => Uint8Array.of(w >>> 24, (w >>> 16) & 0xff, (w >>> 8) & 0xff, w & 0xff);
export const bytesWord = (b: ArrayLike<number>, at = 0) => (((b[at] as number) << 24) | ((b[at + 1] as number) << 16) | ((b[at + 2] as number) << 8) | (b[at + 3] as number)) >>> 0;

const above = (v: number, what: string) => {
  if (!(v > 0)) throw new Error(`${what} must be above 0`);
  return v;
};
function whole(v: number, what: string): number {
  if (!Number.isInteger(v) || v < 0 || v > 0xffffffff) throw new Error(`${what} must be a whole number from 0 to 4294967295`);
  return v;
}
const NOTES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
export const noteName = (v: number) => `${NOTES[((Math.round(v) % 12) + 12) % 12]}${Math.floor(v / 12) - 1}`;

/** The kinds of value at `rate` samples a second. Those that are fractions take a scale: a program that multiplies by 16 afterwards wants 1/16 of the
 *  number. Whole numbers take none, but for `oscHz`, whose program may count its phase in other steps. */
export function kindsAt(rate: number): Kinds {
  type About = Pick<Kind, "unit" | "travel" | "help"> & Partial<Kind>;
  const part = (unit: string, travel: Kind["travel"], help: string, of: (v: number) => number, more: Partial<Kind> = {}): Kind => ({ unit, travel, help, word: (v, scale) => q31(of(v) * scale), ...more });
  const count = (name: string, k: About, of: (v: number) => number): Kind => ({
    ...k, word: (v, scale) => {
      if (scale !== 1) throw new Error(`${name}: a whole number takes no scale`);
      return whole(of(v), name);
    },
  });
  const plain = (v: number) => String(Math.round(v));
  return {
    linear: part("", "linear", "the number itself, -1 to 1", (v) => v),
    exponential: part("", "exponential", "the number itself; the control moves by equal ratios", (v) => v),
    hz: part("Hz", "exponential", `one-pole filter coefficient, 1 - exp(-2 pi f / ${rate})`, (v) => 1 - Math.exp((-2 * Math.PI * above(v, "a frequency")) / rate)),
    decayMs: part("ms", "exponential", "the factor an envelope is multiplied by every sample to fall to 37 % in this time", (v) => Math.exp(-1000 / (above(v, "a time") * rate))),
    riseMs: part("ms", "exponential", "smoothing or glide: the part of the distance covered every sample to get 63 % there in this time; 0 = at once", (v) => (v === 0 ? 1 : 1 - Math.exp(-1000 / (above(v, "a time") * rate))), { zero: true }),
    semitones: part("semitones", "linear", "a frequency ratio, 2^(v / 12); scale it to stay below 1", (v) => 2 ** (v / 12)),
    db: part("dB", "linear", "a level, 0 dB = 1", (v) => 10 ** (v / 20)),
    oscHz: { unit: "Hz", travel: "exponential", help: `an oscillator's phase step a sample (v / ${rate} of a cycle)`, word: (v, scale) => whole(Math.round(((v * scale) / rate) * 2 ** 32), "oscHz") },
    note: count("note", { unit: "MIDI note", travel: "linear", help: "the phase step of a MIDI note", say: noteName, whole: true }, (v) => Math.round(((440 * 2 ** ((v - 69) / 12)) / rate) * 2 ** 32)),
    delayMs: count("delayMs", { unit: "ms", travel: "exponential", help: "a delay time as a number of samples" }, (v) => Math.round((v * rate) / 1000)),
    samples: count("samples", { unit: "samples", travel: "linear", help: "a whole number", say: plain, whole: true }, (v) => Math.round(v)),
    raw: count("raw", { unit: "", travel: "linear", help: "the 32-bit word itself", say: plain }, (v) => v),
  };
}
