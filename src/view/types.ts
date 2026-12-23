/** The facts of a front panel, as data. Positions are in the drawing's own units; meanings and rules stay in the device's code. */
import type { RawKeyRules } from "../core/keys.js";

export interface Light {
  /** indexes in the unit's light list */
  lights?: number[];
}
export interface Knob extends Light { kind: "knob"; id: string; label: string; x: number; y: number; r: number; cc: number; state: number }
export interface Button extends Light { kind: "button"; id: string; label: string; shape: "key" | "ring"; x: number; y: number; press: number; double?: number; long?: number; untested?: boolean }
export interface Switch { kind: "switch"; id: string; label: string; x: number; y: number; state: number; positions: { value: number; label: string }[]; /** event for each move, "from>to" or "*>to" */ moves: Record<string, number> }
export interface Pad extends Light { kind: "pad"; id: string; label: string; x: number; y: number; size: number; cc: number; state: number }
/** Drawn, but out of the page's reach. */
export interface Fixed extends Light { kind: "fixed"; id: string; label: string; x: number; y: number; r: number; why: string }
/** A key that goes down and up (and may be held, if `rules.latchable` lists its code). Centre and size. */
export interface Key extends Light {
  kind: "key"; id: string; code: number;
  /** as printed; "\n" breaks the line */
  label: string;
  /** printed smaller under the label */
  sub?: string;
  /** what a screen reader says, if not the label */
  name?: string;
  /** printed small in the top right corner (a pad's note) */
  corner?: string;
  x: number; y: number; w: number; h: number;
  look?: "key" | "pad";
  arrow?: "up" | "down";
  hint?: string;
  untested?: boolean;
}
/** A data wheel: an endless encoder, turned in steps (rules.wheel says which codes). */
export interface Wheel { kind: "wheel"; id: string; label: string; x: number; y: number; r: number; /** degrees of drag for one step */ stepDeg: number; /** wheel travel in pixels for one step */ stepPx: number; untested?: boolean }
/** A text screen: monospace rows from a value the page reads from the unit. */
export interface Screen { kind: "screen"; id: string; label: string; x: number; y: number; w: number; h: number; rows: number; cols: number; /** a note for its tooltip */ hint?: string }
export type Control = Knob | Button | Switch | Pad | Fixed | Key | Wheel | Screen;
export interface PanelText { x: number; y: number; text: string; size?: number; anchor?: "start" | "middle" | "end"; on?: "dark" | "light"; heavy?: boolean }
export interface PanelData {
  device: string;
  view: [number, number, number, number];
  shapes: { x: number; y: number; w: number; h: number; r: number; look: "body" | "band" | "well" | "outline" | "lamp" }[];
  texts: PanelText[];
  controls: Control[];
  /** which codes are refused (with why), which can be held, the wheel's codes (core/keys.ts) */
  rules?: RawKeyRules;
}
export type Action =
  | { do: "set"; value: number }
  | { do: "press" | "double" | "long" }
  | { do: "down"; latch?: boolean }
  | { do: "up" }
  | { do: "turn"; steps: number };
