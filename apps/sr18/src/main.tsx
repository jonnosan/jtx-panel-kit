import { render } from "preact";
import { useEffect, useState } from "preact/hooks";
import type { Action, Control, Key } from "../../../src/view/types.js";
import { LogView } from "../../../src/view/LogView.js";
import { Panel } from "../../../src/view/Panel.js";
import { PortPicker } from "../../../src/view/PortPicker.js";
import { panel } from "./device.js";
import { Footer } from "../../../src/view/Links.js";
import { Model, SOURCES, VERSION, useModel } from "./model.js";
import { Help } from "./views/Help.js";
import { Play } from "./views/Play.js";

const TABS = { play: "Panel", log: "MIDI log", help: "Help" } as const;
type Tab = keyof typeof TABS;
const m = new Model();
addEventListener("pagehide", () => m.leaving());
const byId = new Map(panel.controls.map((c) => [c.id, c]));
const NO_LIGHTS = new Uint8Array(0);

function act(id: string, a: Action) {
  const c = byId.get(id);
  const k = m.keys;
  if (!c || !k) return;
  if (!m.linked) return m.say("The unit isn't answering, so nothing was sent.");
  if (c.kind === "key" && a.do === "down") k.down(c.code, { latch: !!a.latch });
  else if (c.kind === "key" && a.do === "up") k.up(c.code);
  else if (c.kind === "wheel" && a.do === "turn") k.turn(a.steps);
}

function LivePanel() {
  useModel(m);
  useModel(m, "screen");
  const st = m.keys?.state();
  const held = (c: Key) => (st?.latched.has(c.code) ? "latched" : st?.down.has(c.code) ? "down" : null);
  const say = (c: Control) => (c.kind === "wheel" && st?.pending ? `${Math.abs(st.pending)} step${Math.abs(st.pending) === 1 ? "" : "s"} ${st.pending > 0 ? "up" : "down"} waiting` : "");
  const text = () => (m.fresh ? m.screen : "");
  return <Panel data={panel} lights={NO_LIGHTS} value={() => 0} max={1} say={say} linked={m.linked && m.fresh} act={act} held={held} text={text} />;
}

function Bar() {
  useModel(m);
  const s = m.session?.status;
  const where = m.mode === "demo" ? "Demo unit" : m.ports?.port.name ?? "";
  const words = m.mode === "none" ? "Not connected"
    : m.ports && m.ports.link !== "open" ? (m.ports.link === "unplugged" ? `${where}: unplugged` : "Choose the ports")
    : m.linked ? where
    : m.unit?.crashed ? "Demo unit: crashed" : m.unit && !m.unit.on ? "Demo unit, switched off"
    : s?.phase === "checking" ? `${where}, asking …` : `${where} does not answer`;
  return (
    <header class="bar">
      <span class={`lamp ${m.linked ? "on" : m.mode !== "none" ? "wait" : ""}`} />
      <strong id="link">{words}</strong>
      {m.linked && m.firmware && <span class="muted">V2.07 monitor ({m.firmware.version}, {m.firmware.signature})</span>}
      {s?.busy && <span class="busy" id="busy">{s.busy}</span>}
      <span class="grow" />
      {m.mode !== "none" && (
        <>
          <button id="release" disabled={!m.linked} onClick={() => m.keys?.releaseAll("Let go of every key.")}>Release all</button>
          <button id="disconnect" onClick={() => void m.disconnect()}>Disconnect</button>
        </>
      )}
    </header>
  );
}

function Start() {
  useModel(m);
  return (
    <section class="start">
      <h1>Your SR-18, on the screen</h1>
      <p class="lead">Every key of the drum machine from your browser, its screen as it changes, and the VALUE dial, for an SR-18 that runs our V2.07 firmware.</p>
      <div class="ways">
        <div class="way">
          <h2>Demo unit</h2>
          <p>No hardware needed. A simulated SR-18 with a screen and a run flag; it plays no sound.</p>
          <button class="main" id="demo" onClick={() => m.startDemo()}>Start the demo unit</button>
        </div>
        <div class="way">
          <h2>Your unit <span class="tag" title="Nobody has tried this page on a real SR-18 yet">untested</span></h2>
          <p>An SR-18 with V2.07 on it, on a USB cable. Chrome or Edge; the browser asks you to allow MIDI.</p>
          <button id="mine" onClick={() => void m.connect()}>Connect my unit</button>
        </div>
        <div class="way">
          <h2>My unit still has its original firmware</h2>
          <p>V2.07 is put on, and taken off again, by the SR-18 librarian's Firmware step, which also runs on a simulated unit first.</p>
          <a class="button" href="https://sr18.jamtronix.com/" rel="noopener">Open the SR-18 librarian</a>
        </div>
      </div>
    </section>
  );
}

function Silent() {
  useModel(m);
  const p = m.ports;
  return (
    <section>
      {p && (
        <>
          <h2>Which ports</h2>
          <PortPicker ports={p} />
        </>
      )}
      {(!p || p.link === "open") && (
        <>
          <h1>The unit does not answer</h1>
          {m.unit?.crashed ? <p>The demo unit crashed, as a real one does when a key is sent to a writer that isn't in its RAM. Switch it off and on.</p>
            : m.unit && !m.unit.on ? <p>The demo unit is switched off.</p>
            : (
              <ul>
                <li><b>Still the original firmware?</b> It never answers this page: put V2.07 on first (the SR-18 librarian).</li>
                <li><b>The wrong port?</b> Choose the SR-18's own ports above, not the computer's or another device's.</li>
                <li><b>The cable:</b> it must carry data, not only power. Unplug it and plug it in again; the page takes the same port back by itself.</li>
                <li><b>Another program</b> may have the port (on Windows most interfaces serve one program at a time): close it.</li>
              </ul>
            )}
          {m.unit && <div class="row"><button id="power-on" onClick={() => m.unit?.switchOn()}>Switch the demo unit on</button></div>}
          <p class="muted">The page sends nothing but a check, once a second, and goes on by itself when the unit answers.</p>
        </>
      )}
    </section>
  );
}

const firmware = () => (m.firmware ? `V2.07 monitor (${m.firmware.version}, ${m.firmware.signature})${m.mode === "demo" ? ", demo unit" : ""}` : "no answer from a unit");
export const report = () => ({ repo: "jonnosan/jtx-panel-kit", page: `SR-18 remote panel, ${VERSION}`, firmware: firmware() });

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
    try {
      history.replaceState(null, "", `#${t}`);
    } catch {
      /* a sandboxed page has no address to change */
    }
    setTab(t);
  };
  const names = Object.keys(TABS) as Tab[];
  const phase = m.session?.status.phase;
  const waiting = m.mode !== "none" && !m.linked && (phase !== "checking" || (m.ports && m.ports.link !== "open"));
  return (
    <>
      <Bar />
      {m.message && <p class="notice" role="alert">{m.message}</p>}
      <div class="page">
        <aside class="unit">
          <LivePanel />
          <p class="caption">{m.linked ? "Click or tap a key; Shift+click holds MUTE down. Drag the dial round, or focus it and use the arrow keys or the mouse wheel." : m.mode !== "none" ? "The page can't see this unit's screen: it does not answer." : "The panel wakes up when a unit is connected."}</p>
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
            {tab === "help" ? <Help report={report} />
              : tab === "log" ? <LogView log={m.log} what="the screen and the run flag" about={() => `SR-18 remote panel, ${VERSION}; ${firmware()}`} report={report} />
              : m.mode === "none" ? <Start />
              : waiting ? <Silent />
              : <Play m={m} />}
          </div>
        </main>
      </div>
      <Footer about={report} sources={SOURCES} />
      <footer>An independent project, not made or endorsed by Alesis. This page has not been tried on a real SR-18 yet: the demo unit is a model.</footer>
    </>
  );
}
render(<App />, document.getElementById("app") as HTMLElement);
