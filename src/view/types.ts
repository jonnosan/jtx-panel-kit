/** The facts of a front panel, as data. Positions are in the drawing's own units; meanings and rules stay in the device's code. */
import type { RawKeyRules } from "../core/keys.js";

export interface Light {
  /** indexes in the unit's light list (a colour each) */
  lights?: number[];
  /** or: the name of a light that has a brightness, 0 to 1 (the panel's `lamps`); its colour is `lampColor` */
  lamp?: string;
  lampColor?: string;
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
  /** the label's size, if not the largest that fits */
  labelSize?: number;
  /** what a screen reader says, if not the label */
  name?: string;
  /** printed small in the top right corner (a pad's note) */
  corner?: string;
  /** the corner's print in the top left instead, and its size */
  cornerLeft?: boolean;
  cornerSize?: number;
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
/** A knob that turns without end and can be pressed: turned in steps, clicked, or held down (and turned while held). Its codes
 *  are the device's; `rules.wheels[id]` holds the turning ones for core/keys.ts. */
export interface Encoder extends Light {
  kind: "encoder"; id: string; label: string; x: number; y: number; r: number;
  inc: number; dec: number;
  /** the code of its press; without it the knob only turns */
  click?: number;
  /** drag (up or right) in screen pixels for one step */
  stepPx: number;
  /** how far the drawing turns for one step */
  stepDeg: number;
  /** what a screen reader says, if not the label */
  name?: string;
  untested?: boolean;
}
/** A pixel screen of any size: `palette[n]` is the colour of shade n, 0 the background (core/pixels.ts). */
export interface PixelScreen { kind: "pixels"; id: string; label: string; x: number; y: number; w: number; h: number; width: number; height: number; palette: string[]; hint?: string }
/** A flat pad for a finger: x to the right and y upwards, 0 to `max` each. */
export interface Touch { kind: "touch"; id: string; label: string; x: number; y: number; w: number; h: number; max: number; hint?: string; untested?: boolean }
export type Control = Knob | Button | Switch | Pad | Fixed | Key | Wheel | Screen | Encoder | PixelScreen | Touch;
export interface PanelText { x: number; y: number; text: string; size?: number; anchor?: "start" | "middle" | "end"; on?: "dark" | "light"; heavy?: boolean; /** its own colour, if not the drawing's */ fill?: string }
/** What is only drawn. A "lamp" is a round light that belongs to no control: give it a `lamp` (or `lights`), as a control has, and it lights; with a
 *  `label` a screen reader says it, and whether it is lit. */
export interface Shape extends Light {
  x: number; y: number; w: number; h: number; r: number;
  look: "body" | "band" | "well" | "outline" | "lamp" | "strip";
  /** its own colour (a "strip" of colour behind a legend) */
  fill?: string;
  label?: string;
}
export interface PanelData {
  device: string;
  view: [number, number, number, number];
  shapes: Shape[];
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
  | { do: "turn"; steps: number }
  | { do: "slide"; x: number; y: number }
  | { do: "lift" };
