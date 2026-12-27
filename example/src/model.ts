/** What the page knows of the unit, and what a hand on the page does to it. The connection, the log and the demo unit are the kit's (core/unit). What it
 *  sends is device.ts's. */
import { useLive } from "jtx-panel-kit/app/live";
import { Hands } from "jtx-panel-kit/core/hands";
import { keyRules, Keys } from "jtx-panel-kit/core/keys";
import type { MidiAccessLike } from "jtx-panel-kit/core/midi";
import { HeldNotes } from "jtx-panel-kit/core/notes";
import { Pacer } from "jtx-panel-kit/core/pace";
import { Poller } from "jtx-panel-kit/core/poller";
import type { Port } from "jtx-panel-kit/core/port";
import { Session } from "jtx-panel-kit/core/session";
import { UnitModel } from "jtx-panel-kit/core/unit";
import { actOn } from "jtx-panel-kit/view/act";
import type { Control } from "jtx-panel-kit/view/types";
import { DemoUnit } from "./demo.js";
import { CHANNEL, describe, type Face, featuresOf, GAP_MS, keySender, knobMessage, lampLit, panel, ping, PORT, readFace, TIMEOUT_MS, valueWords } from "./device.js";

const RULES = keyRules(panel.rules);

export class Model extends UnitModel<"face"> {
  /** what the unit showed last, or null: not read yet */
  face: Face | null = null;
  keys: Keys | null = null;
  build: number | null = null;
  readonly notes = new HeldNotes((m) => this.sendNow(m), () => CHANNEL, () => this.tell());
  /** the knobs that a hand is turning */
  private readonly hands = new Hands<string>();
  private readonly knobs = new Pacer<string>({
    gapMs: GAP_MS,
    send: (id, v) => {
      const c = panel.controls.find((k) => k.id === id);
      if (c?.kind === "knob") this.sendNow(knobMessage(c.cc, v));
      this.hands.sent(id, v);
    },
  });

  constructor(midi?: () => Promise<MidiAccessLike>) {
    super({ name: "example-panel", describe, ports: PORT, midi });
  }
  get unit() { return this.link.demo as DemoUnit | null; }
  get firmware() { return this.build === null ? null : `our build ${this.build}`; }
  override get strange() { return this.build !== null && !featuresOf(this.build); }
  /** What the panel shows is the unit's just now. */
  get live() { return this.linked && !!this.face; }

  protected sessionOver(port: Port) {
    return new Session<number>(port, ping, TIMEOUT_MS, undefined, { refused: RULES.refused, heard: (build) => { this.build = build; } });
  }
  protected demoUnit(stock: boolean) { return new DemoUnit(stock); }
  /** What waits for no answer goes past the queue. False: there was nobody to send it to. */
  private sendNow(m: Uint8Array) {
    if (!this.session || this.link.ports && this.link.ports.link !== "open") return false;
    this.session.port.send(m);
    return true;
  }
  protected begin(s: Session) {
    const keys = (this.keys = new Keys(s, keySender((m) => this.sendNow(m)), RULES));
    const offs = [keys.subscribe(() => this.tell("face")), s.subscribe(({ phase }) => { if (phase !== "ready" && this.face) this.forget(); })];
    // a hidden tab looks less often, and asks nothing while a port is away
    const poller = new Poller(s, [{ every: 1, job: async (x) => {
      if (this.strange) return;
      const n = this.hands.reading(), face = await readFace(x);
      this.hands.read(n);
      const first = !this.face;
      this.face = face;
      this.tell("face");
      if (first) this.tell();
    } }], { gapMs: 60, retryMs: 1000, paused: () => !!globalThis.document?.hidden || (!!this.link.ports && this.link.ports.link !== "open") });
    return () => {
      poller.stop();
      for (const off of offs) off();
      keys.dispose();
      this.keys = null;
      this.build = null;
      this.forget();
    };
  }
  /** What it showed last may not be so any more. */
  private forget() {
    this.face = null;
    this.hands.drop();
    this.knobs.clear();
    this.notes.letGo(); // needs no answer: it still goes out if the port is there
    this.tell("face");
    this.tell();
  }
  letGo() {
    this.notes.letGo();
    this.keys?.releaseAll("Let go of everything.");
  }
  letGoAtOnce() {
    this.notes.letGo();
    this.keys?.releaseAtOnce();
  }

  // ---- the drawn panel
  value(c: Control): number {
    return c.kind === "knob" ? (this.hands.get(c.id) ?? this.face?.knobs[c.state - 2] ?? 0) : 0;
  }
  /** where a control stands, in words */
  told(c: Control) { return c.kind === "knob" ? (this.live ? valueWords(c.id, this.value(c)) : "not read") : ""; }
  lamp(name: string) { return this.live && lampLit(this.face, name) ? 1 : 0; }
  readonly act = actOn(panel, () => (this.live ? this.keys : null), (c, a) => {
    if (c.kind !== "knob" || a.do !== "set") return false;
    const why = this.session?.busy.holds("controls");
    if (why) return this.say(`Not now: ${why}.`), true;
    const v = Math.round(a.value);
    this.hands.set(c.id, v);
    this.knobs.set(c.id, v);
    this.tell("face");
    return true;
  });
}
/** Draw again when that part of the model changes. */
export const useModel = (m: Model, topic: "state" | "face" = "state") => useLive((again) => m.on(topic, again), [m, topic]);
