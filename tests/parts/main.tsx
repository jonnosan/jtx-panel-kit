/// <reference types="vite/client" />
/** The small parts that only a browser can test, on a page of their own (tests/parts.py). No MIDI. */
import { render } from "preact";
import { useReducer, useState } from "preact/hooks";
import { FilePick } from "../../src/app/FilePick.js";
import { Question } from "../../src/app/Question.js";
import { Asking } from "../../src/core/asking.js";
import { drag, stepOf } from "../../src/view/hands.js";
import "../../src/style/base.css";

const said: string[] = [];
let draw: () => void = () => undefined;
const say = (t: string) => (said.push(t), draw());
const asking = new Asking(() => draw());
const ask = async (n: number) => say(`${n} ${await asking.ask({ lines: [`Question ${n}?`, "This can't be undone."], yes: "Do it", no: "Leave it", extra: { label: "Save first", act: () => say("saved") } })}`);

function Page() {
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
      <p id="value">{v}</p>
      <p id="said">{said.join(", ")}</p>
      <Question asking={asking} />
    </main>
  );
}
render(<Page />, document.getElementById("app")!);
