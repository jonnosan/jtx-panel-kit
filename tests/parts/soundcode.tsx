/** The Sound code tab on a pretend chip (tests/pretendchip.ts), for tests/parts.py. The TMS57002 comes only when a file is opened: a page's first load doesn't have it. */
import { render } from "preact";
import { useReducer } from "preact/hooks";
import { Question } from "../../src/app/Question.js";
import { SoundCodeView } from "../../src/app/SoundCode.js";
import { Untested } from "../../src/app/Untested.js";
import { Asking } from "../../src/core/asking.js";
import type { Exchange } from "../../src/core/session.js";
import { type Entry, SoundCode } from "../../src/soundcode/code.js";
import { Loader } from "../../src/soundcode/loader.js";
import { compile, type Control, type Kinds, parseFile } from "../../src/soundcode/program.js";
import { backSteps, keepSteps, loadSteps, ping, plugged, PretendChip, setCoef } from "../pretendchip.js";
import "../../src/style/base.css";
import "../../src/style/soundcode.css";

interface Program extends Entry { words: number[]; start: [number, number][] }
const cc: Kinds = { cc: { unit: "", travel: "linear", help: "a controller", whole: true, word: (v) => v, say: (v) => String(Math.round(v)) }, hz: { unit: "Hz", travel: "exponential", help: "", word: (v) => Math.round(v / 100) } };
const control = (id: string, slot: number, curve: string, min: number, max: number, def: number, more: Partial<Control> = {}): Control => ({ id, label: id, slot, curve, min, max, default: def, scale: 1, help: "", ...more });
const BELLS: Program = {
  id: "bells", name: "Bells", about: "Twelve bells, made here.", words: Array.from({ length: 200 }, (_, i) => i), start: [],
  controls: [control("Pitch", 1, "cc", 0, 96, 32), control("Tone", 2, "hz", 100, 10000, 1000), control("Echo", 3, "switch", 0, 1, 0, { ends: [0, 1] })],
};
let draw: () => void = () => undefined;
const tell = () => draw(), asking = new Asking(tell), { chip, session } = plugged(new PretendChip(8), 300);
const loader: Loader<Exchange> = new Loader({ job: (why, fn) => session.job(why, fn), ping: (x) => x(ping.message, ping.match), tell });
const code = new SoundCode<Program, Exchange>({
  programs: [BELLS], loader: () => loader, cannot: () => "", stock: "the stock sound", lost: "Nothing is changed in the unit's memory: all of it is gone when the unit is switched off.", kinds: cc,
  load: (p, v) => loadSteps(p.id, p.name, p.words, [...p.start, ...(p.controls ?? []).map((c) => [c.slot, (v.get(c.id) as number) & 255] as [number, number])]), back: backSteps,
  set: (_, c, v) => session.run((x) => setCoef(x, c.slot, Math.round(v) & 255), { key: c.id, control: true }),
  ask: (what, p) => (what === "store" ? asking.ask({ lines: [`Store ${p.name} in the unit?`, "What is there now is overwritten."], yes: "Store it", no: "Leave it" }) : Promise.resolve(true)),
  store: { label: "Store in the unit", about: "One program can be kept in the unit.", done: "Stored.", steps: (p) => keepSteps(p.words) },
  save: (p) => ({ name: `${p.id}.json`, bytes: JSON.stringify(p.words) }),
  files: {
    accept: ".json", most: 100_000,
    async read(_, bytes) {
      const { tms57002 } = await import("../../src/chips/tms57002/chip.js");
      const c = compile(parseFile(new TextDecoder().decode(bytes)), { device: "pretend", chip: tms57002({ rate: 46875, hostSlot: 0xff, host: "the unit", setup: [0x0288a2, 0x000020], delaySlots: 14 }) });
      return { program: { id: "", name: c.name, about: c.notes, words: c.words.slice(0, 200).map((w) => w & 255), start: [] }, errors: c.errors, warnings: c.warnings };
    },
  },
}, tell);
Object.assign(window, { __chip: chip, __loader: loader });

function Page() {
  const [, again] = useReducer((n: number) => n + 1, 0);
  draw = () => again(undefined);
  return (
    <main class="page"><div>
      <SoundCodeView code={code} intro={<p>Programs of ours for the sound chip.</p>} mark={() => <Untested of={{ part: "Bells", unit: false, how: "On a pretend chip only." }} />} within={(p) => p.id === "bells" && <p id="own-extra">Struck by any key.</p>}
        aboutFiles={<p class="mute">A program as JSON.</p>}><section class="card" id="extra"><h2>Waves</h2></section></SoundCodeView>
      <Question asking={asking} />
    </div></main>
  );
}
render(<Page />, document.getElementById("app")!);
