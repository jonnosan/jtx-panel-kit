import { VERSION } from "../model.js";
const A = ({ href, children }: { href: string; children: string }) => <a href={href} target="_blank" rel="noopener">{children}</a>;

export function Help({ go }: { go: (t: "play" | "install" | "log") => void }) {
  return (
    <div class="help">
      <h2>Start</h2>
      <ul>
        <li><b>No unit at hand?</b> The demo unit has the whole panel and a singer. Nothing to install.</li>
        <li><b>With the unit:</b> one USB cable that carries data, from the unit's OTG socket to the computer. The unit needs its own power supply too.</li>
        <li><b>Browser:</b> Chrome or Edge on a computer. Firefox may work, untested. Safari, iPhone and iPad have no MIDI: there only the demo unit works.</li>
        <li><b>First:</b> start the demo unit, let the singer sing, then turn AUTO TUNE up and down.</li>
      </ul>
      <h2>Controls</h2>
      <ul>
        <li>Drag a knob up or down; hold Shift for fine steps. With the keyboard: Tab to it, then the arrow keys, Page Up and Page Down, Home and End.</li>
        <li>Recorder: click to record, click again to play. Two quick clicks stop it, holding it for a second clears it.</li>
        <li>In Guide, the keys A to K of your computer play the notes.</li>
        <li>A dimmed control does nothing just now; the text under it says why.</li>
      </ul>
      <h2>The AVE-100 with our firmware</h2>
      <ul>
        <li>It is the maker's firmware with one thing added: the USB socket can be a MIDI port. The effects are the same.</li>
        <li><b>D + A held at power-on</b> changes the USB socket between sound card and MIDI port. It stays that way until you do it again.</li>
        <li>As a MIDI port it is no sound card: no recording or playback over USB.</li>
        <li>New: the voice can follow notes you play.</li>
      </ul>
      <h2>Firmware</h2>
      <p><button onClick={() => go("install")}>Installing, going back, recovery</button></p>
      <p>When the unit is connected, the bar at the top shows its version. This page: {VERSION}.</p>
      <h2>Limits</h2>
      <ul>
        <li>MIC gain and the 48 V switch can only be set by hand: the unit's firmware doesn't know where they are.</li>
        <li>A knob set from the page stays where the page put it until somebody turns the real one. Then it jumps to where that points.</li>
        <li>The key and the Anti-Feedback level are kept through power-off. The other knobs and switches are not.</li>
        <li>The voice is read a little late (about 45 ms), so when a singer changes note there is a short moment at the wrong pitch.</li>
        <li>On the demo unit: no microphone, no AUX input, no loop to hear, and the sound is an imitation.</li>
        <li><span class="tag">untested</span> marks what nobody has tried on a real unit through this page. For now that is everything.</li>
      </ul>
      <h2>Nothing happens?</h2>
      <ul>
        <li>The unit doesn't answer: it is probably a sound card just now. Switch it on holding D + A.</li>
        <li>Still nothing: does it have our firmware? Does the cable carry data? Is another program using it?</li>
        <li>No sound from the demo: press "Let the demo singer sing" and look at Volume at the top.</li>
        <li>The guide does nothing: it needs KeyLearn and Chromatic, both, and the PITCH pad on.</li>
        <li>To report a problem, copy the <a href="#log" onClick={(e) => (e.preventDefault(), go("log"))}>MIDI log</a>.</li>
      </ul>
      <h2>More</h2>
      <ul>
        <li><A href="https://github.com/jonnosan/jtx-undocumented-midi-details/tree/main/ave-100">Our technical notes on the AVE-100</A></li>
        <li><A href="https://en.audota.com/downloads">Audota's manual and updater</A></li>
        <li>Source, manual and install guide: not published yet.</li>
      </ul>
      <h2>Credits</h2>
      <ul>
        <li>Page and firmware changes by Jonno.</li>
        <li><A href="https://github.com/maarthome/mooer-ge100pro">maarthome/mooer-ge100pro</A>, for how Mooer's USB messages work.</li>
        <li><A href="https://preactjs.com">Preact</A> (MIT licence) draws the page.</li>
        <li>Found with <A href="https://github.com/NationalSecurityAgency/ghidra">Ghidra</A> and tried out in <A href="https://www.unicorn-engine.org">Unicorn</A>.</li>
        <li>Licence of this page: to be decided before it is published.</li>
      </ul>
      <p>An independent project, not made, supported or endorsed by Audota or Mooer. AVE-100 and Audota are names of their owners, used only to say what this works with.</p>
      <h2>Privacy</h2>
      <p>The page sends nothing anywhere and keeps nothing in the browser. A firmware file you choose is read in this page only.</p>
    </div>
  );
}
