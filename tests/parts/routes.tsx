/** The example's page with another road into the unit (tests/routes.ts), for tests/parts.py: ?road=sysex over the page's own MIDI connection, or ?road=last, where the
 *  last blocks rewrite the unit's update mode. The MIDI is a pretend one that this page makes itself: the browser's is never asked. ms: between two messages or
 *  blocks; die: the unit stops answering at that block; build: the unit says it has this one. */
import { CLAIMS } from "../../example/src/claims.js";
import { DemoUnit } from "../../example/src/demo.js";
import { Model } from "../../example/src/model.js";
import { AtTheUnit, Front, Under } from "../../example/src/views/Front.js";
import { Play } from "../../example/src/views/Play.js";
import { INSTALL, WORDS } from "../../example/src/words.js";
import { startPanel } from "../../src/app/panel.js";
import { Installer } from "../../src/install/installer.js";
import { FakeMidi } from "../../src/testing/fakemidi.js";
import { lastPartRoute, sysexRoute } from "../routes.js";
import "../../src/style/base.css";
import "../../src/style/panel.css";

const q = new URLSearchParams(location.search), num = (k: string, or: number) => (q.has(k) ? Number(q.get(k)) : or);
const midi = new FakeMidi(), unit = new DemoUnit(), heard: string[] = [];
midi.plug("a", "Example Box"), midi.plug("b", "Something else");
const out = midi.outs.get("a")!, held = [midi.ins.get("a")!, out] as const;
out.send = (m) => (heard.push([...m].map((b) => b.toString(16).padStart(2, "0")).join("")), unit.send(Uint8Array.from(m)));
unit.listen((m) => held[0].feed([...m]));
unit.start();
const model = new Model(async () => midi);
let build: number | null = null;
if (q.has("build")) Object.defineProperty(model, "build", { get: () => build && num("build", 0), set: (b: number | null) => void (build = b) });
const more = { answersWhenWhole: q.has("whole") };
const installer: Installer<any> = q.get("road") === "sysex" ? new Installer(sysexRoute(() => model.link, { waitMs: num("ms", 60), lastMs: num("ms", 60) }, more)) : new Installer(lastPartRoute({ blockMs: num("ms", 60), dieAt: () => num("die", Infinity) }, more));
Object.assign(window, { __page: { heard, model, installer, plug: (on: boolean) => { if (!on) return midi.unplug("a"); midi.ins.set("a", held[0]), midi.outs.set("a", held[1]), midi.ears.forEach((e) => e({})); } } });
startPanel({ model, words: WORDS, claims: CLAIMS, repo: "jonnosan/example-panel", build: "test", Front, Under, Play, AtTheUnit, brief: (m) => m.face?.text ?? "", install: { installer, words: INSTALL, claims: CLAIMS } });
