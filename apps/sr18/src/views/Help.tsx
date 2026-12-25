import type { Report } from "../../../../src/core/report.js";
import { BugReport } from "../../../../src/view/Links.js";
import { later, timersInWorker } from "../../../../src/core/timer.js";
import { VERSION } from "../model.js";

export function Help({ report }: { report: () => Report }) {
  later(() => undefined, 0); // the first timer starts the worker, if there is one
  return (
    <>
      <h2>Start</h2>
      <p>With no unit: <b>Start the demo unit</b>. With your SR-18: it needs our V2.07 firmware (the SR-18 librarian puts it on), a USB cable, and Chrome or Edge; Firefox may work and is untested. Then <b>Connect my unit</b>, allow MIDI, and choose the SR-18's own input and output.</p>
      <h2>Controls</h2>
      <ul>
        <li>Keys and pads: click or tap; the key goes down when you press and up when you let go. Keyboard: Tab to a key, Space or Enter.</li>
        <li>MUTE can be held: Shift+click, or turn Latch on. Press it again, or Release all, to let go.</li>
        <li>VALUE / TEMPO dial: drag it round, or focus it and use the arrow keys (Page Up and Page Down for 5 steps) or the mouse wheel.</li>
        <li>A key drawn crossed out is never sent; its tooltip says why.</li>
      </ul>
      <h2>Limits</h2>
      <ul>
        <li>The page reads the screen buffer and the run flag, about ten times a second; not the lights, not the sound.</li>
        <li>Only the first 16 characters of the screen have been read on a unit; the rest is drawn as a second row, untested.</li>
        <li>Which PAGE key is up and which is down is inferred.</li>
        <li>Nothing on this page has been tried on a real SR-18 yet.</li>
      </ul>
      <h2>Nothing happens?</h2>
      <ul>
        <li>The unit has its original firmware: it never answers. Put V2.07 on with the SR-18 librarian.</li>
        <li>The wrong port is chosen, or another program has it.</li>
        <li>The cable carries power only.</li>
        <li>Another tab of this page has the unit: the bar says so; close that tab.</li>
        <li>Still stuck? <BugReport about={report} /> on GitHub, with the MIDI log pasted in.</li>
      </ul>
      <h2>This page</h2>
      <p>Version {VERSION}. Timers: <span id="timers">{timersInWorker() ? "in a worker (they keep time in a hidden tab)" : "the page's own (a hidden tab slows them down)"}</span>.</p>
      <h2>Credits</h2>
      <ul>
        <li>Made by Jonno, with the jtx panel kit.</li>
        <li>The V2.07 monitor and the key writer: our own code for the SR-18 (jtx-remote), MIT licence. The panel's layout, key codes and refusals come from the SR-18 librarian.</li>
        <li><a href="https://preactjs.com/" rel="noopener">Preact</a>, MIT licence.</li>
        <li>Not made or endorsed by Alesis. SR-18 and Alesis are trademarks of their owners.</li>
      </ul>
      <h2>Privacy</h2>
      <p>The page sends nothing anywhere: it talks only to the MIDI port you choose. It keeps the names of the ports you chose in this browser, to find them next time. "Report a bug" opens a form on GitHub with the page's version, the firmware and the browser filled in; nothing is sent until you submit it there.</p>
    </>
  );
}
