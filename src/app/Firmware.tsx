/** The Firmware tab for install/installer: ours on and the maker's back, step by step, the same on a real unit and on a pretend one. The sentences
 *  between the steps are the same for every device; the device's own are its `InstallWords`. */
import { useLayoutEffect } from "preact/hooks";
import { useLive } from "./live.js";
import { Sending, Unsure } from "./Sending.js";
import { Steps } from "./Steps.js";
import { Untested } from "./Untested.js";
import { FilePick } from "./FilePick.js";
import type { InstallClaims, InstallWords } from "./words.js";
import type { ComponentChildren } from "preact";
import type { Report } from "../core/report.js";
import type { UnitModel } from "../core/unit.js";
import type { Installer, Way } from "../install/installer.js";
import { BugReport } from "../view/Links.js";
import { PortPicker } from "../view/PortPicker.js";

const NAMES: Record<string, string> = { choose: "Is this for me?", risk: "What can go wrong", own: "What is stored in your unit", file: "The maker's file", send: "Install", check: "Did it take?" };
const NOTES: Record<string, string> = { file: "checked", find: "found" };

/** The unit answers, and the last install went to one that said nothing: why that answer doesn't settle it, or null where there is no answer, or it can't be
 *  told. For the notices of app/panel too. */
export function unproved(m: UnitModel, f: Installer<any>, originalAnswers: boolean): ComponentChildren {
  if (m.mode !== "unit" || !m.linked || !(originalAnswers || f.route.stayOn || (m.ours && m.newest === false))) return null;
  const is = f.proof(m.ours, m.newest), stay = !!f.route.stayOn;
  if (is === "other") return <><b>The last install was sent to the end, but {m.firmware ?? "the other firmware"} answers, {!m.ours ? "not ours" : f.sent === "on" ? "not the build that this page installs" : "not the original one"}.</b> {stay ? "If the unit hasn't been switched off and on since the install, do that now: only then does the new firmware start. If it has, do the steps on the Firmware tab again." : "Do the steps on the Firmware tab again."}</>;
  if (is === "before") return <><b>The last install was sent to the end, and {m.firmware} answers.</b> That may still be the one from before it: the new one starts only when the unit is switched off and on. If that hasn't been done since the install, do it now. <button class="small" id="unasked-restarted" onClick={() => f.restarted()}>It has been off and on since</button></>;
  return m.ours === null || (m.ours && m.newest === null) || is === "yes" ? null : <><b>The last install was sent to the end, and {m.firmware} answers now.</b> This browser hasn't kept which firmware was sent. If it isn't the one you wanted, do the steps on the Firmware tab again.</>;
}

export function Firmware<U>({ m, f, w, claims, device, report, source, more = {}, originalAnswers = false, play = "Play" }: {
  m: UnitModel; f: Installer<U>; w: InstallWords; claims: InstallClaims;
  /** the unit's name after "my" */
  device: string;
  report: () => Report;
  /** where the source of our firmware is */
  source: string;
  /** the device's own steps (`Route.more`), by id: their name and what is in them */
  more?: Readonly<Record<string, { name: string; note?: string; view(): ComponentChildren }>>;
  /** `PanelWords.originalAnswers` and `PanelWords.play`: app/panel hands them on */
  originalAnswers?: boolean;
  play?: string;
}) {
  f.tie(m.link); // before anything can be clicked; once
  useLive((again) => f.on(again), [f]);
  useLive((again) => m.on("state", again), [m]);
  const runs = m.mode === "unit" && m.linked ? m.ours : null;
  useLayoutEffect(() => f.hears(runs, runs && m.newest));
  const walk = f.walk, at = walk.at, { job, practice } = f, on = f.way === "on", cant = f.route.cant();
  const midi = !!f.route.midi && !practice, silent = !!f.route.silent, my = midi && m.mode === "unit", stay = !!f.route.stayOn;
  // the line above the tabs says why; nothing here may lead to a unit being switched off meanwhile, nor in practice: its steps say so too
  if (job.elsewhere && !job.running) return <><h1>Firmware</h1><p id="wait"><b>Another tab of this page is writing to a unit. Leave its power on.</b> The steps come back when that tab has finished.</p></>;
  if (job.warns && !job.running) return <><h1>Firmware</h1><p id="wait"><b>Leave the unit's power on.</b> The page was closed in the last part of an install.</p><button class="main" id="fw-warned" onClick={() => f.begin(f.way, false)}>Show what to do</button></>;
  const offAnyway = <p id="fw-off-anyway">{w.sending.offAnyway ?? "Was it switched off all the same? Switch it on again. If it starts, do these steps again. If it doesn't, its own update mode is the way back."}</p>;
  // the same: until the browser can tell, or its owner has looked, none of the steps is shown
  if (job.unsure && !job.running && !job.held) return <><h1>Firmware</h1><Unsure sure={() => f.sure()}>{f.mustStay && <><p id="unsure-stay"><b>It must stay on after that too:</b> an install broke off on this computer, and the file has to be sent once more.</p>{offAnyway}</>}</Unsure></>;
  // the same: what these steps say at their end has a unit switched off, and there is one that must not be
  if (f.mustStay && !job.running && (practice || at === "check" || job.state.is === "done")) return <><h1>Firmware</h1><p id="wait"><b>Leave the unit's power on.</b> An install broke off on this computer, and the file has to be sent once more.</p>{offAnyway}<div class="row">{!cant && <button class="main" id="fw-stay" disabled={f.busy} onClick={() => f.finish()}>Show what to do</button>}<button id="fw-mended" onClick={() => void f.runs(true)}>It was finished since, some other way</button></div></>;
  const tick = (id: string, text: ComponentChildren) => <label class="check"><input id={id} type="checkbox" checked={walk.ticked(id)} disabled={f.busy} onChange={(e) => walk.tick(id, e.currentTarget.checked)} /> <span>{text}</span></label>;
  const way = (id: Way, title: string, text: ComponentChildren) => <label class="opt"><input type="radio" name="way" id={`way-${id}`} checked={!f.asks && f.way === id} disabled={f.busy} onChange={() => f.begin(id)} /> <b>{title}</b> <Untested of={claims[id === "on" ? "install" : "back"]} /><span>{text}</span></label>;
  const allIn = silent ? "Everything was sent" : "Every block was confirmed";
  /** all of it went in, and a check at the end failed: nothing here may call it complete */
  const unsound = `${allIn}, but the check at the end failed, so what is in the unit can't be trusted.`;
  const list = (items: readonly ComponentChildren[]) => items.map((x, i) => <li key={i}>{x}</li>);
  const find = async () => {
    if (!practice && !midi && m.mode !== "none" && !(await m.disconnect())) return; // what answers at the end must be the unit that was written
    await f.find();
  };
  /** the unit said nothing while it was written to: only its owner, or an answer, can say that it took */
  const asked = job.unasked && <p id="fw-unasked">The unit said nothing while it was written to, so the page doesn't know yet whether it took. <button class="small" id="fw-starts" onClick={() => { f.ask(); void f.runs(); }}>The unit starts as it should</button></p>;
  const off = <button class="small" id="fw-was-off" onClick={() => f.wasOff()}>It is off, or has been since</button>;
  const turned = <button class="small" id="fw-restarted" onClick={() => f.restarted()}>It has been off and on since</button>;
  /** what the unit says in the last step: good only if it is the firmware that was sent */
  const here = m.mode === (practice ? "demo" : "unit"), said = (good: boolean, text: ComponentChildren) => <p id="fw-answer" class={good ? "good" : "bad"} role="status">{text}</p>;
  const took = m.ours === on && (!on || m.newest === true);
  const answer = here && m.linked ? (m.ours === null || (on && m.ours && m.newest === null) ? <p id="fw-answer" class="mute" role="status">It answers. The page is finding out which firmware it has.</p>
      : took && f.proof(m.ours, m.newest) === "before" ? <p id="fw-answer" class="unknown" role="status">It answers, and {m.firmware} is on it. That may still be the one from before this install: the new one starts only when the unit is switched off and on. If that hasn't been done since the install, do it now. {turned}</p>
      : took ? said(true, <>✓ Connected: {m.firmware} is on it. The panel is on the <a href="#play">{play}</a> tab.</>)
      : said(false, <>It answers, but {m.firmware ?? (on ? "its original firmware" : "our firmware")} is on it, {!on ? "not the original one" : m.ours ? "not the build that this page installs" : "not ours"}. {stay ? "If it hasn't been switched off and on since the install, do that now: only then does the new firmware start. If it has, do these steps again." : "Do these steps again."}</>))
    : here && m.link.silent ? said(false, originalAnswers ? "It doesn't answer. Both firmwares would, once the unit has started: look at the ports and the cables, and see the table below." : "It doesn't answer. If the unit starts as usual, our firmware is not on it, or it isn't in the right mode: see the table below.")
    : !practice && here && m.link.linked && m.strange ? said(false, <>It answers, but as {m.firmware ?? "a firmware without a name"}: a firmware this page does not know. Load the page again to get the newest one.</>) : null;
  const step: Record<string, () => ComponentChildren> = {
    choose: () => <>
      {f.asks && <p class="unknown" id="fw-asks"><b>An install broke off, and this browser hasn't kept which of the two it was.</b> Say which one you want now. Either of them puts the unit right.</p>}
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
      {!practice && f.mustGo && <p class="unknown" id="must-go"><b>Switch the unit off now, and wait ten seconds.</b>{f.route.whenGone && !f.route.goneIsOff ? " Do that also if only its cable came out." : ""} An install broke off, and the unit may still hold a part of it. {f.route.whenGone && f.route.goneIsOff ? "The page goes on when it has seen the unit go. It can't see that if it was off before the page was loaded: " : "The page can't see that by itself: "}{off}</p>}
      <ol>{list(w.find)}{midi && <li>Choose the MIDI ports that the unit is on, if the page doesn't show them below.</li>}<li>Press the button here.{!practice && (silent ? " Nothing is written yet." : " The page only asks the unit who it is.")}</li></ol>
      {midi && (!my ? <div class="row"><button id="fw-midi" disabled={f.busy} onClick={() => void m.connect()}>Choose the MIDI ports</button></div>
        : m.link.elsewhere ? <div class="row"><button id="fw-take" onClick={() => m.link.takeOver()}>Another tab has the unit: take it over</button></div>
        : m.link.ports && <PortPicker ports={m.link.ports} locked={f.found ? "The page keeps these until the install is over, or you go back a step." : ""} />)}
      <div class="row"><button id="fw-find" class={f.found ? "" : "main"} disabled={f.busy || !f.images || (!practice && !!cant) || (midi && !!m.link.cantStream)} onClick={() => void find()}>{practice ? "Find the pretend unit" : f.found ? "Look again" : `Find my ${device}`}</button></div>
      {practice && !f.found && <label class="check"><input id="fw-accident" type="checkbox" checked={f.pull} disabled={f.busy} onChange={(e) => { f.pull = e.currentTarget.checked; f.tell(); }} /> <span>Pull the pretend cable half-way through the install, to see what happens then</span></label>}
      {f.found && <p id="fw-found" class="good">✓ {practice ? (stay ? "The pretend unit is there." : "The pretend unit is there, in update mode.") : silent ? `The page is ready to send. It can't hear whether the ${device} is ${stay ? "there" : "in its update mode"}: look at the unit itself.` : stay ? `${device} found.` : `${device} found, in update mode.`} Nothing has been changed.</p>}
    </>,
    send: () => <>
      <p id="fw-hands"><b>{w.sending.hands ?? (stay ? "The unit must stay on, with its cables in, until this page says that everything is written." : "Don't touch the cable or the power until the unit has started again.")}</b></p>
      <Sending job={job} of={f.blocks} ready={!f.busy && f.found} label={on ? "Install our firmware" : "Install the original firmware"} send={() => void f.send()}
        none={w.sending.none} running={w.sending.running} done={w.sending.done} {...(w.sending.stopMeans ? { stopMeans: w.sending.stopMeans } : {})} stuck={w.sending.stuck ?? <p><b>Leave the unit's power on, and its cable where it is.</b> It may go on by itself. If nothing has moved in ten more minutes, load this page again: it then says how to go on.</p>} {...(w.sending.held ? { held: w.sending.held } : {})}
        failed={(x) => (
          <div id="fw-failed">
            <p class="bad">{x.why}</p>
            {!x.written ? <><p>Nothing was changed by this attempt.</p>{job.sentPart && f.route.powerCycle !== false && !stay && <p id="fw-part"><b>But the unit still holds a part of the file: switch it off first.</b> What came next would be taken for the rest of it.</p>}{!job.unhurt && stay ? <><p id="fw-stay-on"><b>Leave the unit on.</b> The install that broke off before still has to be finished: switched off now, the unit may not start.</p>{offAnyway}</> : !job.unhurt && <p><b>The install that broke off before still has to be finished:</b> the unit may not start until it is.</p>}</> : stay ? <>
              <p id="fw-stay-on"><b>Leave the unit on, and send the file again.</b> {x.unsound ? `${unsound} The unit may still run, but` : x.confirmed >= f.blocks ? `${allIn}; only the end failed. The unit may still run, but what is stored in it may not be whole:` : `It stopped after ${x.confirmed} of ${f.blocks} blocks. The unit may still run, but what is stored in it isn't whole:`} switched off now, it may not start. <Untested of={claims.recovery} /></p>
              <ol>{list(w.broken ?? [])}<li>{f.route.again} Then do the last two steps again: that starts from the beginning.</li></ol>{offAnyway}</> : <>
              <p>{x.cutOff ? "The page was closed in the last part, so it can't say how far it got. The new firmware may be complete. Look at what the unit does." : x.unsound ? `${unsound} It may not start until this is done again.` : x.confirmed >= f.blocks ? (silent ? "Everything was sent, so the new firmware may be complete. Look at what the unit does." : "Every block was confirmed, so the new firmware is probably complete; only the end failed.") : `It stopped after ${x.confirmed} of ${f.blocks} blocks. The firmware that was there is gone, so the unit may not start until this is done again.`} <Untested of={claims.recovery} /></p>
              <ol>{list(w.broken ?? [])}<li>{f.past ? "Go through the steps again. They say when to go back to update mode." : <>{f.route.again} Then do the last two steps again: that starts from the beginning.</>}</li></ol></>}
            <button class="main" id="fw-again" onClick={() => f.again()}>{f.past ? "Start the steps again" : f.backLabel}</button>
          </div>
        )} />
    </>,
    check: () => f.asks ? <><p>This browser hasn't kept which firmware was on its way. <b>If it was ours:</b></p><ol>{list(w.took)}</ol><p><b>If it was the original one:</b></p>{w.tookBack}</> : !on ? <><div id="fw-back">{w.tookBack}</div>{originalAnswers && <><div class="row"><button id="fw-connect" class={m.linked ? "" : "main"} onClick={() => (practice ? void m.demo(true) : my ? f.ask() : void m.connect())}>{practice ? "Start the demo unit with its original firmware on it" : `${my ? "Ask" : "Connect"} my ${device}`}</button></div>{answer}</>}{asked}</> : <>
      <ol>{list(w.took)}<li>{my ? "Press the button here" : "Connect this page to it"}, and see what it says.</li></ol>
      <div class="row"><button id="fw-connect" class={m.linked ? "" : "main"} onClick={() => (practice ? void m.demo() : my ? f.ask() : void m.connect())}>{practice ? "Start the demo unit with our firmware on it" : `${my ? "Ask" : "Connect"} my ${device}`}</button></div>
      {asked}
      {answer}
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
      {!practice && job.unasked && job.state.is === "none" && <p class="unknown" id="unasked-here">{unproved(m, f, originalAnswers) ?? <><b>The last install was sent to the end, but the unit hasn't answered this page since.</b> Connect it, and see what it says. If it doesn't start, do these steps again.</>} <button class="small" id="unasked-ok" onClick={() => { f.ask(); void f.runs(); }}>It starts as it should</button></p>}
      {f.mustStay && job.state.is === "none" && <div class="unknown" id="hurt-here"><p><b>Leave the unit on.</b> An install broke off on this computer: switched off now, the unit may not start. Do these steps again, whichever of the two you choose: that sends the whole file once more.</p>{offAnyway}</div>}
      {practice && stay && job.broke && job.state.is === "none" && <div class="unknown" id="hurt-here"><p><b>Leave the pretend unit on, as you would a real one.</b> The install on it broke off: a real unit that is switched off now may not start. Do these steps again: that sends the whole file once more.</p>{offAnyway}</div>}
      {!practice && !stay && job.broke && job.state.is === "none" && <p class="unknown" id="hurt-here"><b>An install broke off on this computer, and hasn't been finished since.</b> Do these steps again: that finishes it, whichever of the two you choose.</p>}
      {f.mustGo && f.canSayOff && !job.hurt && job.state.is === "none" && at !== "find" && <p class="unknown" id="part-here"><b>An install broke off on this computer. It had changed nothing yet, but the unit may still hold a part of the file.</b> The page sends it nothing until it has been switched off. {off}</p>}
      <Steps steps={walk.steps.map((s) => ({ id: s.id, name: more[s.id]?.name ?? (s.id === "find" ? f.findTitle : NAMES[s.id]) ?? s.id, note: s.id === "choose" ? (on ? "put ours on" : "go back") : (more[s.id]?.note ?? NOTES[s.id] ?? "done") }))} at={at} busy={f.busy} missing={walk.missing(at)[0] ?? ""} go={(id) => f.go(id)} next={() => f.next()}>
        {(more[at]?.view ?? step[at])?.()}
        {f.said && <p id="fw-said" class={f.said.bad ? "bad" : "good"} role={f.said.bad ? "alert" : "status"}>{f.said.text}</p>}
      </Steps>
      {/* what helps there is often to switch the unit off: not while it may be writing, nor while it must stay on for another part of the page */}
      {!job.running && !job.held && !f.mustStay && m.link.powerOn && <p id="fw-power-on"><b>Leave the unit's power on.</b> The page says why: {m.link.powerOn}.</p>}
      {!m.link.powerOn && !job.running && !job.held && !f.mustStay && !(stay && job.broke) && <><h2>Nothing happens?</h2>
      <table id="troubles"><thead><tr><th>What you see</th><th>Try</th></tr></thead><tbody>
        {w.troubles.map(([see, attempt], i) => <tr key={i}><td>{see}</td><td>{attempt}</td></tr>)}
      </tbody></table></>}
      <p>Something else? <BugReport about={report} />, with what the page said and what the unit shows. Everything we change is in <a href={source} target="_blank" rel="noopener noreferrer">the firmware's source</a>.</p>
    </>
  );
}
