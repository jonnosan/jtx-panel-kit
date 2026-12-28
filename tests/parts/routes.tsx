/** The example's page with another road into the unit (tests/routes.ts), for tests/parts.py: ?road=sysex over the page's own MIDI connection, ?road=last, where the
 *  last blocks rewrite the unit's update mode, or ?road=running, a unit whose original firmware answers too, that is written to while it runs and must stay on after a break
 *  (silent: as if it said nothing meanwhile). The MIDI is a pretend one that this page makes itself: the browser's is never asked. ms: between two messages or
 *  blocks; die: the unit stops answering at that block; build: the unit says it has this one; ours: ours
 *  is on it already; older: its first firmware is an older build of ours, not the maker's; knows: the route can tell that another one ran;
 *  bad: every block goes in and the check at the end fails, by the plan's `finish`, or (own) by a sender's own reading back, or (throws) the end only breaks off; title: the route's
 *  own words for the step that finds the unit; two: a Firmware tab of the page's own, with a second route beside the first. */
import { CLAIMS } from "../../example/src/claims.js";
import { DemoUnit } from "../../example/src/demo.js";
import { monitor, NEWEST } from "../../example/src/device.js";
import { Model } from "../../example/src/model.js";
import { AtTheUnit, Front, Under } from "../../example/src/views/Front.js";
import { Play } from "../../example/src/views/Play.js";
import { INSTALL, WORDS } from "../../example/src/words.js";
import { Firmware } from "../../src/app/Firmware.js";
import { startPanel } from "../../src/app/panel.js";
import { Installer, type Route } from "../../src/install/installer.js";
import { WireError } from "../../src/install/wire.js";
import { FakeMidi } from "../../src/testing/fakemidi.js";
import { isUpdate, lastPartRoute, RunningUnit, runningRoute, sysexRoute } from "../routes.js";
import "../../src/style/base.css";
import "../../src/style/panel.css";

const q = new URLSearchParams(location.search), num = (k: string, or: number) => (q.has(k) ? Number(q.get(k)) : or);
const running = q.get("road") === "running";
/** With either firmware it answers: the original one as build 1, which the page knows. */
class Either extends DemoUnit {
  constructor(public original: boolean) { super(false); }
  protected override answer(m: Uint8Array) {
    const a = super.answer(m), r = a && monitor.decodeReply(a);
    return this.original && r && r.op === "ping" ? monitor.encodeReply({ op: "ping", info: [1] }) : a;
  }
}
class EitherModel extends Model {
  override get ours() { return this.build === null ? null : q.has("older") || this.build === NEWEST; }
  override get newest() { return this.build === null ? null : this.build === NEWEST; }
  override get firmware() { return this.build === 1 && !q.has("older") ? "the maker's 1.0" : super.firmware; }
  protected override demoUnit(stock: boolean) { return new Either(stock); }
}
const midi = new FakeMidi(), box = new RunningUnit(), unit = running ? new Either(true) : new DemoUnit(), heard: string[] = [];
midi.plug("a", "Example Box"), midi.plug("b", "Something else");
const out = midi.outs.get("a")!, held = [midi.ins.get("a")!, out] as const;
out.send = (m) => (heard.push([...m].map((b) => b.toString(16).padStart(2, "0")).join("")), isUpdate(m) ? void setTimeout(() => { const a = box.hears(m); if (a) held[0].feed(a); }, 1) : box.runs === "original" || box.runs === "ours" ? unit.send(Uint8Array.from(m)) : undefined);
unit.listen((m) => held[0].feed([...m]));
unit.start();
if (q.has("ours")) (box.runs = "ours"), box.flash.forEach((_, i) => (box.flash[i] = (i * 5 + 1) & 127)), unit instanceof Either && (unit.original = false);
const model = running ? new EitherModel(async () => midi) : new Model(async () => midi);
/** its owner's hand on its switch */
const power = (on: boolean) => { on ? box.on() : box.off(); if (unit instanceof Either) unit.original = box.runs === "original"; };
let build: number | null = null;
if (q.has("build")) Object.defineProperty(model, "build", { get: () => build && num("build", 0), set: (b: number | null) => void (build = b) });
const finish = async () => { if (q.get("bad") === "throws") throw new WireError("The cable came out."); return q.has("bad") ? "It doesn't read back right." : null; };
const more = { answersWhenWhole: q.has("whole"), ...(q.has("title") ? { findTitle: q.get("title")! } : {}) };
/** a sender that reads back by itself, and says how far that got */
const readsBack = (r: Route<any>): Route<any> => (q.get("bad") !== "own" ? r : { ...r, send: async (...a) => { const end = await r.send(...a); return end.is === "failed" && end.unsound ? { ...end, confirmed: 2 } : end; } });
const installer: Installer<any> = q.get("road") === "sysex" ? new Installer(sysexRoute(() => model.link, { waitMs: num("ms", 60), lastMs: num("ms", 60) }, more))
  : running ? new Installer(readsBack(runningRoute(() => model.link, { blockMs: num("ms", 60), finish }, { silent: q.has("silent"), ranOther: () => q.has("knows"), ...more, answersWhenWhole: false }))) : new Installer(readsBack(lastPartRoute({ blockMs: num("ms", 60), dieAt: () => num("die", Infinity), finish }, more)));
Object.assign(window, { __page: { heard, model, installer, box, power, plug: (on: boolean) => { if (!on) return midi.unplug("a"); midi.ins.set("a", held[0]), midi.outs.set("a", held[1]), midi.ears.forEach((e) => e({})); } } });
// a device's own words have a unit switched off in some places: where it must stay on they may not be seen
const OFF = "Switch it off and on";
const words = !running ? WORDS : { ...WORDS, originalAnswers: true, play: "Meters", causes: [<><b>Has it hung?</b> {OFF}.</>, "Is it switched on?"] };
const install = !running ? INSTALL : { ...INSTALL, find: ["The unit can stay as it is, switched on."], broken: ["Look at its cables."], took: [`${OFF}. Its display shows 1.0+ for a second.`], tookBack: <p>{OFF}. Its display shows 1.0.</p>, troubles: [["Nothing", OFF]] as const,
  sending: { ...INSTALL.sending, done: `Everything is written. ${OFF}.`, offAnyway: "If it was switched off all the same and its display stays dark, it is in its update mode: do these steps again." } };
const second = new Installer(lastPartRoute());
const Two = () => <>{[installer, second].map((f, i) => <div id={`route-${i}`} key={i}><Firmware m={model} f={f} w={{ ...install, troubles: [["Nothing", OFF]] }} claims={CLAIMS} device="Example Box" report={() => ({ repo: "jonnosan/example-panel", page: "test", firmware: "" })} source="#" /></div>)}</>;
startPanel({ ...(q.has("two") ? { Firmware: Two } : {}), model, words, claims: CLAIMS, repo: "jonnosan/example-panel", wiki: "example-box", build: "test", Front, Under, Play, AtTheUnit, brief: (m) => m.face?.text ?? "", install: { installer, words: install, claims: CLAIMS } });
