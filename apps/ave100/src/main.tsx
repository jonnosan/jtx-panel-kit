import { render } from "preact";
import { useEffect, useState } from "preact/hooks";
import { Panel } from "../../../src/view/Panel.js";
import { FULL, NOTES, panel } from "./device.js";
import { Model, byId, useModel } from "./model.js";
import { Tag } from "./status.js";
import { Guide } from "./views/Guide.js";
import { Help } from "./views/Help.js";
import { Install } from "./views/Install.js";
import { LogView } from "./views/LogView.js";
import { Play } from "./views/Play.js";

const TABS = { play: "Play", guide: "Guide", install: "Install", help: "Help", log: "MIDI log" } as const;
type Tab = keyof typeof TABS;
const m = new Model();
addEventListener("pagehide", () => m.stop());

function LivePanel() {
  useModel(m, "lights");
  useModel(m);
  return <Panel data={panel} lights={m.lights} value={(c) => m.value(c)} max={FULL} say={(c) => m.say(c)} linked={m.linked} act={(id, a) => m.act(id, a)} />;
}

/** What the lights say, in words, right under them. */
function Reading() {
  useModel(m);
  const s = m.state;
  const say = (id: string) => m.say(byId(id));
  return (
    <p class="reading">
      {s.guide ? "Following your notes" : s.learned ? (s.learn === 10 ? `Learned: ${NOTES[s.root]} ${s.minor ? "minor" : "major"}` : s.learn === 0 ? "KeyLearn: press any key button" : "KeyLearn is listening") : `${NOTES[s.root]} ${s.minor ? "minor" : "major"}`}
      <span>Auto-Tune {s.pitch ? say("tune") : "off (PITCH pad)"}</span>
      {s.recorder > 0 && <span>Recorder {say("recorder")}</span>}
      {s.feedback > 0 && <span>Anti-Feedback {say("feedback")}</span>}
    </p>
  );
}

function Bar() {
  useModel(m);
  const phase = m.session?.status.phase;
  const [vol, setVol] = useState(m.singer.volume);
  const words = !m.unit ? "Not connected"
    : m.linked ? "Demo unit"
    : m.unit.power === "off" ? "Demo unit, switched off"
    : phase === "checking" ? "Demo unit, asking …" : "Demo unit does not answer";
  return (
    <header class="bar">
      <span class={`lamp ${m.linked ? "on" : m.unit ? "wait" : ""}`} />
      <strong>{words}</strong>
      {m.linked && <span class="muted">firmware V1.2.0 with USB-MIDI 1</span>}
      <span class="grow" />
      {m.unit && (
        <>
          <label class="vol">Volume <input id="volume" type="range" min={0} max={100} value={vol * 100} onInput={(e) => ((m.singer.volume = Number(e.currentTarget.value) / 100), setVol(m.singer.volume))} /></label>
          <button disabled={!m.linked} onClick={() => m.allNotesOff()}>Notes off</button>
          <button onClick={() => m.stop()}>Disconnect</button>
        </>
      )}
    </header>
  );
}

function Start({ go }: { go: (t: Tab) => void }) {
  const [why, setWhy] = useState(false);
  return (
    <section class="start">
      <h1>Your AVE-100, on the screen</h1>
      <p class="lead">Every light, knob and button of the vocal processor from your browser, and a voice that follows the notes you play.</p>
      <div class="ways">
        <div class="way">
          <h2>Demo unit</h2>
          <p>No hardware needed. A simulated AVE-100 with a singer of its own.</p>
          <button class="main" id="demo" onClick={() => (m.start("ours"), go("play"))}>Start the demo unit</button>
        </div>
        <div class="way">
          <h2>Your unit <Tag of="connect" /></h2>
          <p>For an AVE-100 that already has our firmware, on a USB cable.</p>
          <button id="mine" aria-expanded={why} onClick={() => setWhy(!why)}>Connect my unit</button>
          {why && <p class="unknown"><b>Not in this mock-up.</b> The finished page will ask the browser for MIDI here, in Chrome or Edge, and look for the unit by itself.</p>}
        </div>
        <div class="way">
          <h2>My unit still has its original firmware</h2>
          <p>What you need, what can go wrong, and every step. You can try it all on a simulated unit first.</p>
          <button id="stock" onClick={() => go("install")}>See how to install it</button>
        </div>
      </div>
    </section>
  );
}

function Silent({ go }: { go: (t: Tab) => void }) {
  const p = m.unit?.power;
  return (
    <section>
      <h1>The unit does not answer</h1>
      <p>{p === "off" ? "It is switched off." : p === "dark" ? "Its lights stay dark: it has no working firmware." : p === "update" ? "It is waiting for firmware (red light flashing)." : "It runs as a USB sound card, so there is no MIDI port to talk to. That is so with the original firmware, and with ours until you change it over."}</p>
      <ul>
        <li><b>Ours is on it already?</b> Switch it off, hold <b>D + A</b>, and switch it on.</li>
        <li><b>Still the original?</b> Then it needs our firmware first.</li>
        <li><b>Otherwise:</b> check the cable (it must carry data, not only power) and close other programs that use the unit.</li>
      </ul>
      <p class="muted">The page keeps asking and goes on by itself when the unit answers.</p>
      <button class="main" onClick={() => go("install")}>Installing, going back, recovery</button>
    </section>
  );
}

function App() {
  useModel(m);
  const fromHash = () => (location.hash.slice(1) in TABS ? (location.hash.slice(1) as Tab) : "play");
  const [tab, setTab] = useState<Tab>(fromHash);
  useEffect(() => {
    const h = () => setTab(fromHash());
    addEventListener("hashchange", h);
    return () => removeEventListener("hashchange", h);
  }, []);
  const go = (t: Tab) => {
    try { history.replaceState(null, "", `#${t}`); } catch { /* a sandboxed page has no address to change */ }
    setTab(t);
  };
  const names = Object.keys(TABS) as Tab[];
  const needs = tab === "play" || tab === "guide";
  return (
    <>
      <Bar />
      {m.message && <p class="notice" role="alert">{m.message}</p>}
      <div class="page">
        <aside class="unit">
          <LivePanel />
          {m.linked && <Reading />}
          <p class="caption">{m.linked ? <>Drag a knob, click everything else. <Tag of="panel" /></> : m.unit ? "The page can't see this unit's lights: it does not answer." : "The panel wakes up when a unit is connected."}</p>
        </aside>
        <main>
          <nav role="tablist" aria-label="Views">
            {names.map((t, i) => (
              <button key={t} role="tab" id={`tab-${t}`} aria-selected={t === tab} tabIndex={t === tab ? 0 : -1} onClick={() => go(t)}
                onKeyDown={(e) => {
                  const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
                  if (!d) return;
                  const n = names[(i + d + names.length) % names.length] as Tab;
                  go(n);
                  document.getElementById(`tab-${n}`)?.focus();
                }}>{TABS[t]}</button>
            ))}
          </nav>
          <div class="view" role="tabpanel" aria-labelledby={`tab-${tab}`}>
            {tab === "install" ? <Install m={m} />
              : tab === "help" ? <Help go={go} />
              : tab === "log" ? <LogView m={m} />
              : !m.unit ? <Start go={go} />
              : needs && !m.linked && m.session?.status.phase !== "checking" ? <Silent go={go} />
              : tab === "guide" ? <Guide m={m} /> : <Play m={m} />}
          </div>
        </main>
      </div>
      <footer>A mock-up. An independent project, not made or endorsed by Audota. Nothing here has been tried on a real unit yet.</footer>
    </>
  );
}
render(<App />, document.getElementById("app") as HTMLElement);
