import type { MidiAccessLike, MidiInputLike, MidiMessageLike, MidiOutputLike } from "../core/midi.js";

/** A browser's MIDI, by hand: ports can be plugged, unplugged and made to refuse to open. */
export class FakeMidi implements MidiAccessLike {
  /** `at`: the time the browser says it came (its `timeStamp`), for a page that gets round to it later */
  ins = new Map<string, MidiInputLike & { state: string; feed(d: number[], at?: number): void }>();
  outs = new Map<string, MidiOutputLike & { state: string; got: { d: number[]; at?: number }[]; refuse: boolean }>();
  ears = new Set<(e: unknown) => void>();
  inputs = { forEach: (f: (p: MidiInputLike) => void) => this.ins.forEach((p) => f(p)), get: (id: string) => this.ins.get(id) };
  outputs = { forEach: (f: (p: MidiOutputLike) => void) => this.outs.forEach((p) => f(p)), get: (id: string) => this.outs.get(id) };
  addEventListener(_t: "statechange", f: (e: unknown) => void) {
    this.ears.add(f);
  }
  removeEventListener(_t: "statechange", f: (e: unknown) => void) {
    this.ears.delete(f);
  }
  plug(id: string, name: string) {
    const fns = new Set<(e: MidiMessageLike) => void>();
    this.ins.set(id, {
      id, name, state: "connected",
      addEventListener: (_t, f) => void fns.add(f), removeEventListener: (_t, f) => void fns.delete(f),
      feed: (d, at) => fns.forEach((f) => f({ data: Uint8Array.from(d), ...(at !== undefined ? { timeStamp: at } : {}) })),
    });
    const out = { id, name, state: "connected", got: [] as { d: number[]; at?: number }[], refuse: false,
      open: async () => { if (out.refuse) throw new Error("in use"); },
      send: (d: number[] | Uint8Array, at?: number) => void out.got.push({ d: Array.from(d), ...(at !== undefined ? { at } : {}) }) };
    this.outs.set(id, out);
    this.ears.forEach((e) => e({}));
  }
  unplug(id: string) {
    this.ins.delete(id);
    this.outs.delete(id);
    this.ears.forEach((e) => e({}));
  }
}
