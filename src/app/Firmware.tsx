/** The Firmware tab for install/installer: ours on and the maker's back, step by step, the same on a real unit and on a pretend one. The sentences
 *  between the steps are the same for every device; the device's own are its `InstallWords`. */
import { useLive } from "./live.js";
import { Sending } from "./Sending.js";
import { Steps } from "./Steps.js";
import { Untested } from "./Untested.js";
import { FilePick } from "./FilePick.js";
import type { InstallClaims, InstallWords } from "./words.js";
import type { ComponentChildren } from "preact";
import type { Report } from "../core/report.js";
import type { UnitModel } from "../core/unit.js";
import type { Installer, Way } from "../install/installer.js";
import { BugReport } from "../view/Links.js";

const NAMES: Record<string, string> = { choose: "Is this for me?", risk: "What can go wrong", own: "What is stored in your unit", file: "The maker's file", find: "Update mode", send: "Install", check: "Did it take?" };
const NOTES: Record<string, string> = { file: "checked", find: "found" };

export function Firmware<U>({ m, f, w, claims, device, report, source, more = {} }: {
  m: UnitModel; f: Installer<U>; w: InstallWords; claims: InstallClaims;
  /** the unit's name after "my" */
  device: string;
  report: () => Report;
  /** where the source of our firmware is */
  source: string;
  /** the device's own steps (`Route.more`), by id: their name and what is in them */
  more?: Readonly<Record<string, { name: string; note?: string; view(): ComponentChildren }>>;
}) {
  useLive((again) => f.on(again), [f]);
  useLive((again) => m.on("state", again), [m]);
  const walk = f.walk, at = walk.at, { job, practice } = f, on = f.way === "on", cant = f.route.cant();
  // the line above the tabs says why; nothing here may lead to a unit being switched off meanwhile
  if (!practice && job.elsewhere && !job.running) return <><h1>Firmware</h1><p id="wait">The steps come back when that tab has finished.</p></>;
  const tick = (id: string, text: ComponentChildren) => <label class="check"><input id={id} type="checkbox" checked={walk.ticked(id)} disabled={f.busy} onChange={(e) => walk.tick(id, e.currentTarget.checked)} /> <span>{text}</span></label>;
  const way = (id: Way, title: string, text: ComponentChildren) => <label class="opt"><input type="radio" name="way" id={`way-${id}`} checked={f.way === id} disabled={f.busy} onChange={() => f.begin(id)} /> <b>{title}</b> <Untested of={claims[id === "on" ? "install" : "back"]} /><span>{text}</span></label>;
  const list = (items: readonly ComponentChildren[]) => items.map((x, i) => <li key={i}>{x}</li>);
  const find = async () => {
    if (!practice && m.mode !== "none" && !(await m.disconnect())) return; // what answers at the end must be the unit that was written
    await f.find();
  };
  const step: Record<string, () => ComponentChildren> = {
    choose: () => <>
      {way("on", "Put our firmware on", w.on)}
      {way("off", "Go back to the original firmware", w.off)}
      {w.who}
    </>,
    risk: () => <>
      <ul>{list(w.risks)}</ul>
      <p><b>It is at your own risk.</b> This is an independent project, not supported by the maker.</p>
      {tick("risk", "I have read that, and accept that the unit could be left unusable.")}
    </>,
    own: () => <>{w.own}{tick("own", w.ownTick)}</>,
    file: () => <>
      {practice ? <><p>The pretend unit uses files of our own, so there is nothing to download.</p><button class={f.images ? "" : "main"} id="fw-file" disabled={f.busy} onClick={() => void f.choose(null)}>Make the pretend files</button></>
        : <><p>Our firmware is the maker's with changes, so we don't hand it out. You bring the maker's file; it is checked and changed on this computer. Nothing is uploaded.</p>{w.file.get}
          <FilePick id="maker" accept={w.file.accept} main={!f.images} off={f.busy} take={(x) => void f.choose(x)}>Choose {w.file.name}</FilePick></>}
    </>,
    find: () => <>
      {!practice && f.mustGo && <p class="unknown" id="must-go"><b>Switch the unit off now.</b> After an install that broke off, the page goes on when it has seen the unit go.</p>}
      <ol>{list(w.find)}<li>Press the button here.{!practice && " The page only asks the unit who it is."}</li></ol>
      <div class="row"><button id="fw-find" class={f.found ? "" : "main"} disabled={f.busy || !f.images || (!practice && !!cant)} onClick={() => void find()}>{practice ? "Find the pretend unit" : f.found ? "Look again" : `Find my ${device}`}</button></div>
      {practice && !f.found && <label class="check"><input id="fw-accident" type="checkbox" checked={f.pull} disabled={f.busy} onChange={(e) => { f.pull = e.currentTarget.checked; f.tell(); }} /> <span>Pull the pretend cable half-way through the install, to see what happens then</span></label>}
      {f.found && <p id="fw-found" class="good">✓ {practice ? "The pretend unit is there" : `${device} found`}, in update mode. Nothing has been changed.</p>}
    </>,
    send: () => <>
      <p><b>Don't touch the cable or the power until the unit has started again.</b></p>
      <Sending job={job} of={f.blocks} ready={!f.busy && f.found} label={on ? "Install our firmware" : "Install the original firmware"} send={() => void f.send()}
        none={w.sending.none} running={w.sending.running} done={w.sending.done} {...(w.sending.stopMeans ? { stopMeans: w.sending.stopMeans } : {})} {...(w.sending.held ? { held: w.sending.held } : {})}
        failed={(x) => (
          <div id="fw-failed">
            <p class="bad">{x.why}</p>
            {!x.written ? <><p>Nothing was changed by this attempt.</p>{!job.unhurt && <p><b>The install that broke off before still has to be finished:</b> the unit may not start until it is.</p>}</> : <>
              <p>{x.confirmed >= f.blocks ? "Every block was confirmed, so the new firmware is probably complete; only the end failed." : `It stopped after ${x.confirmed} of ${f.blocks} blocks. The firmware that was there is gone, so the unit may not start until this is done again.`} <Untested of={claims.recovery} /></p>
              <ol>{list(w.broken ?? [])}<li>{f.route.again} Then do the last two steps again: that starts from the beginning.</li></ol></>}
            <button class="main" id="fw-again" onClick={() => f.again()}>Back to update mode</button>
          </div>
        )} />
    </>,
    check: () => !on ? <div id="fw-back">{w.tookBack}</div> : <>
      <ol>{list(w.took)}<li>Connect this page to it, and see what it says.</li></ol>
      <div class="row"><button id="fw-connect" class={m.linked ? "" : "main"} onClick={() => (practice ? void m.demo() : void m.connect())}>{practice ? "Start the demo unit with our firmware on it" : `Connect my ${device}`}</button></div>
      {m.mode === (practice ? "demo" : "unit") && m.linked && !m.stock && <p id="fw-answer" class="good" role="status">✓ Connected: {m.firmware} is on it. The panel is on the <a href="#play">Play</a> tab.</p>}
      {m.mode === (practice ? "demo" : "unit") && m.link.silent && <p id="fw-answer" class="bad" role="status">It doesn't answer. If the unit starts as usual, our firmware is not on it, or it isn't in the right mode: see the table below.</p>}
      <p><b>First use:</b> {w.first}</p>
    </>,
  };
  return (
    <>
      <h1>Firmware</h1>
      <div class="row" role="group" aria-label="Which unit">
        <button id="fw-mine" aria-pressed={!practice} disabled={f.busy || !!cant} onClick={() => f.begin(f.way, false)}>My {device}</button>
        <button id="fw-demo" aria-pressed={practice} disabled={f.busy} onClick={() => f.begin(f.way, true)}>Practise on a pretend one</button>
      </div>
      {cant && <p class="unknown" id="no-usb"><b>{cant}</b> You can practise here.</p>}
      {!practice && job.broke && job.state.is === "none" && <p class="unknown" id="hurt-here"><b>An install broke off on this computer, and hasn't been finished since.</b> Do these steps again: that finishes it, whichever of the two you choose.</p>}
      <Steps steps={walk.steps.map((s) => ({ id: s.id, name: more[s.id]?.name ?? NAMES[s.id] ?? s.id, note: s.id === "choose" ? (on ? "put ours on" : "go back") : (more[s.id]?.note ?? NOTES[s.id] ?? "done") }))} at={at} busy={f.busy} missing={walk.missing(at)[0] ?? ""} go={(id) => f.go(id)} next={() => f.next()}>
        {(more[at]?.view ?? step[at])?.()}
        {f.said && <p id="fw-said" class={f.said.bad ? "bad" : "good"} role={f.said.bad ? "alert" : "status"}>{f.said.text}</p>}
      </Steps>
      <h2>Nothing happens?</h2>
      <table id="troubles"><thead><tr><th>What you see</th><th>Try</th></tr></thead><tbody>
        {w.troubles.map(([see, attempt], i) => <tr key={i}><td>{see}</td><td>{attempt}</td></tr>)}
      </tbody></table>
      <p>Something else? <BugReport about={report} />, with what the page said and what the unit shows. Everything we change is in <a href={source} target="_blank" rel="noopener noreferrer">the firmware's source</a>.</p>
    </>
  );
}
