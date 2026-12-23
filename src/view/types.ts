/** The facts of a front panel, as data. Positions are in the drawing's own units; meanings and rules stay in the device's code. */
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
export type Control = Knob | Button | Switch | Pad | Fixed;
export interface PanelText { x: number; y: number; text: string; size?: number; anchor?: "start" | "middle" | "end"; on?: "dark" | "light"; heavy?: boolean }
export interface PanelData {
  device: string;
  view: [number, number, number, number];
  shapes: { x: number; y: number; w: number; h: number; r: number; look: "body" | "band" | "well" | "outline" }[];
  texts: PanelText[];
  controls: Control[];
}
export type Action =
  | { do: "set"; value: number }
  | { do: "press" | "double" | "long" }
  | { do: "down" | "up" };
