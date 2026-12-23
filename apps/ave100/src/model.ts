/** The page's one source of truth: which unit, does it answer, what it last said, and what a hand is changing just now. */
import { useEffect, useReducer } from "preact/hooks";
import { Log } from "../../../src/core/log.js";
import { Poller } from "../../../src/core/poller.js";
import { tap } from "../../../src/core/port.js";
import { Session } from "../../../src/core/session.js";
import type { Action, Control } from "../../../src/view/types.js";
import { FULL, RECORDER, act, allOff, control, describer, note, percent, ping, read, readLights, readState, type PanelState } from "./device.js";
import { Singer } from "./sound.js";
import { DemoUnit } from "./unit.js";

export const VERSION = "mock-up 1, 23 Dec 2026";
type Topic = "lights" | "state";

/** Shown while no unit answers: every knob down, no light, the switches at their middle or left. */
const REST = new Uint8Array(180);
REST.set([0, 1, 0, 6, 0, 1]);

export class Model {
  unit: DemoUnit | null = null;
  session: Session | null = null;
  private poller: Poller | null = null;
  lights: Uint8Array = new Uint8Array(84);
  bytes: Uint8Array = REST.slice();
  log = new Log(describer());
  message = "";
  /** what the hand says, until a reading that began after the unit took it */
  private hands = new Map<string, { v: number; settled: number }>();
  private readings = 0;
  private ears: Record<Topic, Set<() => void>> = { lights: new Set(), state: new Set() };
  readonly singer = new Singer(() => (this.unit && (this.linked || this.unit.power !== "midi") ? this.state : null), () => this.unit?.target ?? -1, (n) => this.unit?.level(n));

  on(t: Topic, fn: () => void) {
    this.ears[t].add(fn);
    return () => void this.ears[t].delete(fn);
  }
  tell(t: Topic = "state") {
    for (const e of [...this.ears[t]]) e();
  }
  get linked() {
    return this.session?.status.phase === "ready";
  }
  get state(): PanelState {
    return read(this.bytes);
  }

  start(firmware: "original" | "ours") {
    this.stop();
    const u = new DemoUnit(firmware);
    u.start();
    this.unit = u;
    this.link();
  }
  private link() {
    const u = this.unit;
    if (!u) return;
    const s = new Session(tap(u, (d, m) => this.log.add(d, m)), ping);
    this.session = s;
    s.subscribe((now) => {
      if (now.phase === "silent") {
        this.lights = new Uint8Array(84); // what it showed last may not be so any more
        this.bytes = REST.slice();
        this.tell("lights");
      }
      this.tell();
    });
    this.poller = new Poller(
      s,
      [
        { every: 1, job: async (x) => {
          this.lights = await readLights(x);
          this.tell("lights");
        } },
        { every: 3, job: async (x) => {
          const began = ++this.readings;
          const b = await readState(x);
          const changed = b.some((v, i) => v !== this.bytes[i] && (i < 0x14 || i > 0x15));
          this.bytes = b;
          let freed = false;
          for (const [k, h] of this.hands) if (began > h.settled) freed = this.hands.delete(k) || freed;
          if (changed || freed) this.tell();
        } },
      ],
      { gapMs: 25, retryMs: 1000, paused: () => document.hidden },
    );
    this.tell();
  }
  stop() {
    this.allNotesOff();
    this.singer.stop();
    this.poller?.stop();
    this.session?.close();
    this.unit?.close();
    this.unit = this.session = this.poller = null;
    this.lights = new Uint8Array(84);
    this.bytes = REST.slice();
    this.hands.clear();
    this.tell("lights");
    this.tell();
  }

  value(c: Control): number {
    const h = this.hands.get(c.id);
    if (h) return h.v;
    const s = this.bytes;
    if (c.kind === "knob") return (s[c.state] ?? 0) | ((s[c.state + 1] ?? 0) << 8);
    return c.kind === "switch" || c.kind === "pad" ? (s[c.state] ?? 0) : 0;
  }
  act(id: string, a: Action) {
    const s = this.session;
    if (!s || !this.linked) return;
    if (a.do === "set") this.hands.set(id, { v: a.value, settled: Infinity });
    const mine = this.hands.get(id);
    act(s, id, a, this.bytes)
      .then(() => mine && (mine.settled = this.readings))
      .catch(() => {
        this.hands.delete(id);
        this.message = "The unit did not answer, so that change may not have arrived. It was not sent again.";
        this.tell();
        setTimeout(() => ((this.message = ""), this.tell()), 5000);
      });
    this.tell();
    this.tell("lights");
  }
  say(c: Control): string {
    const s = this.state;
    if (c.kind === "knob") return percent(this.value(c));
    if (c.kind === "pad") return this.value(c) ? "on" : "off";
    if (c.id === "feedback") return s.feedback ? `level ${s.feedback} of 3` : "off";
    if (c.id === "recorder") return RECORDER[s.recorder] ?? "";
    if (c.kind === "switch") {
      const v = this.value(c);
      return c.positions.find((p) => p.value === v)?.label || ({ doubling: "unison", mode: "KeyLearn", accidental: "natural" }[c.id] ?? "");
    }
    return "";
  }
  playing = new Set<number>();
  note(n: number, on: boolean) {
    if (!this.linked || this.playing.has(n) === on) return;
    if (on) this.playing.add(n);
    else this.playing.delete(n);
    this.session?.port.send(note(n, on));
    this.tell();
  }
  allNotesOff() {
    this.playing.clear();
    if (this.linked) this.session?.port.send(allOff);
    this.tell();
  }
  guide(on: boolean) {
    this.act("mode", { do: "set", value: on ? 1 : 0 });
    this.act("scale", { do: "set", value: on ? 1 : 0 });
  }
}
export const FULL_VALUE = FULL;
export const byId = control;

/** Draw again when that part of the model changes. */
export function useModel(m: Model, t: Topic = "state") {
  const [, again] = useReducer((n: number) => n + 1, 0);
  useEffect(() => m.on(t, () => again(0)), [m, t]);
}
