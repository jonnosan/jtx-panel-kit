/// <reference types="vite/client" />
/** The small parts that only a browser can test, on a page of their own (tests/parts.py). No MIDI. */
import { render } from "preact";
import { useReducer, useState } from "preact/hooks";
import { FilePick } from "../../src/app/FilePick.js";
import { Question } from "../../src/app/Question.js";
import { Asking } from "../../src/core/asking.js";
import { Pixels } from "../../src/core/pixels.js";
import { HeldNotes } from "../../src/core/notes.js";
import { drag, holdNote, stepOf, useLetGo } from "../../src/view/hands.js";
import { Panel } from "../../src/view/Panel.js";
import type { Action, Control, PanelData } from "../../src/view/types.js";
import "../../src/style/base.css";
import "../../src/style/panel.css";

/** A panel with the kinds of control that the example has no use for. */
const KINDS: PanelData = {
  device: "Every kind", view: [0, 0, 1000, 420], shapes: [{ x: 4, y: 4, w: 992, h: 412, r: 20, look: "body" }, { x: 940, y: 300, w: 30, h: 30, r: 15, look: "lamp", lamp: "run", label: "RUN" }, { x: 940, y: 350, w: 30, h: 30, r: 15, look: "lamp", lamp: "sync", label: "SYNC" }], texts: [],
  controls: [
    { kind: "wheel", id: "wheel", label: "WHEEL", x: 110, y: 110, r: 90, stepDeg: 30, stepPx: 60 },
    { kind: "encoder", id: "encoder", label: "ENCODER", x: 300, y: 110, r: 60, inc: 1, dec: 2, click: 3, stepPx: 10, stepDeg: 15 },
    { kind: "switch", id: "switch", label: "SWITCH", x: 480, y: 110, state: 0, positions: [{ value: 0, label: "A" }, { value: 1, label: "" }, { value: 2, label: "B" }], moves: {} },
    { kind: "pad", id: "pad", label: "PAD", x: 600, y: 40, size: 120, cc: 1, state: 0, lights: [0] },
    { kind: "button", id: "ring", label: "RING", shape: "ring", x: 820, y: 100, press: 1, double: 2, long: 3 },
    { kind: "button", id: "letter", label: "C", shape: "key", x: 920, y: 100, press: 1 },
    { kind: "touch", id: "touch", label: "TOUCH", x: 40, y: 230, w: 300, h: 160, max: 127 },
    { kind: "pixels", id: "pixels", label: "Picture", x: 380, y: 230, w: 256, h: 128, width: 16, height: 8, palette: ["#000", "#fff"] },
    { kind: "key", id: "key", code: 9, label: "KEY", x: 720, y: 330, w: 90, h: 60 },
    { kind: "fixed", id: "fixed", label: "GAIN", x: 800, y: 300, r: 30, why: "by hand only" },
  ],
};
const picture = new Pixels(16, 8);
picture.put({ x: 0, y: 0, w: 16, h: 8 }, Uint8Array.from({ length: 128 }, (_, i) => i & 1));
const acted: string[] = [];
Object.assign(window, { __acted: acted });

const said: string[] = [];
let draw: () => void = () => undefined;
const say = (t: string) => (said.push(t), draw());
const asking = new Asking(() => draw());
const ask = async (n: number) => say(`${n} ${await asking.ask({ lines: [`Question ${n}?`, "This can't be undone."], yes: "Do it", no: "Leave it", extra: { label: "Save first", act: () => say("saved") } })}`);

function Kinds() {
  const [at, move] = useState(0);
  const act = (id: string, a: Action) => { acted.push(`${id} ${Object.values(a).join(" ")}`); if (id === "switch" && a.do === "set") move(a.value); draw(); };
  return <><Panel data={KINDS} lights={Uint8Array.of(255, 60, 0)} pixels={() => picture} lamps={(n) => (n === "run" ? 1 : 0)} value={(c: Control) => (c.kind === "switch" ? at : 0)} max={127} say={() => ""} linked act={act} /><p id="acted">{acted.join(", ")}</p></>;
}
const played: string[] = [], notes = new HeldNotes((m) => (played.push(`${(m[0] ?? 0) >> 4 === 9 ? "on" : "off"} ${m[1]}`), draw()), () => 1);
/** A page's own row of notes. */
function Own({ off }: { off: boolean }) {
  useLetGo(notes, off);
  return <div>{[36, 37].map((n) => <button key={n} id={`note-${n}`} {...holdNote(notes, n)} disabled={off}>{n}</button>)}</div>;
}
function Page() {
  const [tab, change] = useState({ own: true, off: false });

  const [, again] = useReducer((n: number) => n + 1, 0), [v, set] = useState(64), [there, take] = useState(true);
  draw = () => again(undefined);
  return (
    <main>
      <button id="ask" onClick={() => void ask(1)}>Ask</button>
      <button id="ask-two" onClick={() => (void ask(1), setTimeout(() => void ask(2), 50))}>Ask twice</button>
      <FilePick id="file" accept=".txt" take={(f) => say(`file ${f.name}`)}>Choose a file</FilePick>
      <FilePick id="file-off" off take={() => say("never")}>Not now</FilePick>
      <a id="fixed" href="./files/one.txt">A file</a>
      <svg id="front" width="200" height="200" viewBox="0 0 100 100" style={{ touchAction: "none" }}>
        {there && <g id="knob" role="slider" tabindex={0} aria-valuenow={v} onPointerDown={(e) => drag(e, v, set, (on) => { say(on ? "held" : "let go"); if (on) setTimeout(() => location.hash === "#gone" && take(false), 100); })}
          onKeyDown={(e) => { const by = stepOf(e.key); if (by) e.preventDefault(), set(v + by); }}><circle cx="50" cy="50" r="40" fill="#777" /></g>}
      </svg>
      <button id="tab" onClick={() => change({ own: !tab.own, off: false })}>Another tab</button>
      <button id="off" onClick={() => change({ own: true, off: !tab.off })}>Busy</button>
      {tab.own && <><Kinds /><Own off={tab.off} /></>}
      <p id="played">{played.join(", ")}</p>
      <p id="value">{v}</p>
      <p id="said">{said.join(", ")}</p>
      <Question asking={asking} />
    </main>
  );
}
render(<Page />, document.getElementById("app")!);
