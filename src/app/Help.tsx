/** The Help tab: the nine sections every page has (H1 to H9 of the web-editor list), with the standard sentences, and the device's words between them. */
import type { ComponentChildren } from "preact";
import { PowerOn } from "./Trouble.js";
import { ClaimTable } from "./Untested.js";
import type { PanelWords } from "./words.js";
import type { Claims } from "../core/claims.js";
import type { Report } from "../core/report.js";
import { BugReport, type Sources } from "../view/Links.js";

const Out = ({ to, children }: { to: string; children: ComponentChildren }) => <a href={to} target="_blank" rel="noopener noreferrer">{children}</a>;

/** The likely causes of no answer, most likely first: the device's own, then those every unit has. A stock unit is one of them only where it says nothing. */
export function causesOf(w: PanelWords): ComponentChildren[] {
  return [
    ...(w.causes ?? []),
    ...(w.originalAnswers ? [] : [<><b>Still its original firmware?</b> Then it never answers this page: <a href="#firmware">put ours on</a> first.</>]),
    <><b>The wrong port?</b> Choose the {w.by === "usb" ? "unit's own" : "ones your cables are on"}, for both directions.</>,
    w.by === "usb" ? <><b>The cable:</b> it must carry data, not only power.</> : <><b>The cables:</b> both are needed. Your interface's OUT goes to the unit's IN, and the unit's OUT to the interface's IN.</>,
    <><b>Another program</b> may have the port, on Windows above all: close it.</>,
  ];
}
export function Help({ w, claims, page, report, sources, powerOn = null }: {
  w: PanelWords;
  claims: Claims;
  /** the page and its version */
  page: string;
  report: () => Report;
  sources: Sources;
  /** `link.powerOn`: a unit is being written to, so nothing here may have it switched off or unplugged */
  powerOn?: string | null;
}) {
  const h = w.help, list = (items: readonly ComponentChildren[] = []) => items.map((x, i) => <li key={i}>{x}</li>);
  return (
    <div class="help">
      <h1>Help</h1>
      <h2 id="help-start">Start</h2>
      <ul>
        <li><b>No unit at hand?</b> Start the demo unit: everything on the page can be tried on it.</li>
        <li><b>With your {w.device}:</b> {h.cables} Press "Connect", allow MIDI, and choose both ports if the page asks. Next time it uses the same two.</li>
        <li><b>Browser:</b> Chrome or Edge on a computer. Firefox may work. Safari, iPhone and iPad have no MIDI: there only the demo unit works.</li>
        <li><b>First things to do:</b><ol>{list(h.first)}</ol></li>
      </ul>
      <h2 id="help-controls">Controls</h2>
      <ul>
        <li>Drag a knob up or down; hold Shift for fine steps. With the keyboard: Tab to it, then the arrow keys, Page Up and Page Down, Home and End.</li>
        <li>Click a key, or give it the focus and press Enter. It is down as long as you hold it.</li>
        {list(h.controls)}
        <li>A dimmed control does nothing just now; the text beside it says why.</li>
      </ul>
      <h2 id="help-device">The {w.device} with our firmware</h2>
      <ul>{list(h.differs)}</ul>
      {h.chart}
      <h2 id="help-firmware">Firmware</h2>
      <p>Installing, going back and recovery are on the <a href="#firmware">Firmware</a> tab. When a unit is connected, the top of the page shows which build it has. This page: {page}.</p>
      <h2 id="help-limits">Limits</h2>
      <ul>{list(h.limits)}</ul>
      <h2 id="help-tried">What was tried on a real {w.device}</h2>
      <p>The parts marked <span class="untested">untested</span> on the page are the ones with a "no" here. The demo unit doesn't count.</p>
      <ClaimTable claims={claims} />
      <h2 id="help-nothing">Nothing happens?</h2>
      {powerOn && <PowerOn why={powerOn} />}
      <ul>{!powerOn && <>{list(causesOf(w))}{list(h.nothing)}</>}
        <li>Still stuck, or something is wrong? <BugReport about={report} /> on GitHub (it needs a free account there). The form opens with this page's version, the firmware and your browser filled in; please add the <a href="#log">MIDI log</a>.</li></ul>
      <h2 id="help-more">More</h2>
      <ul>
        {sources.firmware && <li><Out to={sources.firmware}>The source code of the firmware</Out></li>}
        <li><Out to={sources.page}>The source of this page, the install guide and the licence</Out></li>
        <li><Out to={sources.wiki}>Technical notes on the {w.device}</Out>, on the Jamtronix wiki</li>
        {list(h.more)}
      </ul>
      <h2 id="help-credits">Credits</h2>
      <ul>
        <li>Made by Jonno Downes. MIT licence.</li>
        {list(h.credits)}
        <li><Out to="https://preactjs.com">Preact</Out> (MIT licence) and <Out to="https://github.com/jonnosan/jtx-panel-kit">jtx-panel-kit</Out> (MIT licence) draw the page.</li>
      </ul>
      <p>An independent project, not made, supported or endorsed by {w.maker.replace(/\.$/, "")}. {h.marks}</p>
      <h2 id="help-privacy">Privacy</h2>
      <p>The page sends nothing anywhere. "Report a bug" opens a form on GitHub, where you see what you send before you send it.</p>
      <p>It keeps two things in your browser: the names of the two MIDI ports you used last and, if an install broke off, that it did, until it is finished. Clearing the site's data removes both. A file you choose is read in your browser only.</p>
      {h.privacy?.map((x, i) => <p key={i}>{x}</p>)}
    </div>
  );
}
