/** DEVICE FILE: every text that names the device. The sentences that are the same on every page are the kit's (app/panel, app/Help, app/Firmware) and stand
 *  between these. For a player who has never seen the page: short, plain, no addresses, no talk of early builds, values in real units. */
import type { InstallWords, PanelWords } from "jtx-panel-kit/app/words";
import { CHANNEL } from "./device.js";

const Out = ({ to, children }: { to: string; children: string }) => <a href={to} target="_blank" rel="noopener noreferrer">{children}</a>;

export const WORDS: PanelWords = {
  name: "Example Box panel",
  device: "Example Box",
  maker: "Example Instruments",
  by: "usb",
  letGo: "Notes off",
  start: {
    lead: "Firmware that opens the Example Box to your browser: its front panel, live, on your screen.",
    text: "The display, the lamps and the knobs follow the unit, and its keys work from here. Free, and unofficial.",
    demo: "No hardware needed. A pretend Example Box, without sound.",
    mine: "On a USB cable, in Chrome or Edge.",
  },
  reads: "the display, the lamps and the knobs",
  causes: [<><b>Is it in update mode?</b> Then its display is dark. Switch it off and on without holding a key.</>],
  help: {
    cables: "one USB cable that carries data, from the unit to the computer. Switch the unit on.",
    first: ["press + on the panel: the display shows the next sound;", "play a few notes with the keys A to K of your computer;", "turn TONE on the unit and watch it turn here."],
    controls: ["Shift+click holds SHIFT down until you click it again. \"Notes off\" lets go of everything.", "On the Play tab the keys A to K of your computer play notes."],
    differs: ["It is the maker's firmware with one thing added: it answers this page.", `Notes and knobs are on MIDI channel ${CHANNEL}, as before.`, "Your sounds stay as they are."],
    chart: (
      <table id="chart"><thead><tr><th>CC</th><th>Control</th><th>Values</th></tr></thead><tbody>
        {[["20", "TONE", "0 to 127"], ["21", "DRIVE", "0 to 127"], ["22", "ECHO", "0 to 127"], ["23", "LEVEL", "0 to 127"]].map(([n, what, v]) => <tr key={n}><td>{n}</td><td>{what}</td><td>{v}</td></tr>)}
      </tbody></table>),
    limits: ["ERASE can't be pressed from here: it wipes every sound in the unit.", "A knob set from the page stays there until the real one is turned. Then it jumps to where that points.", "The demo unit makes no sound."],
    nothing: [<><b>No sound:</b> turn LEVEL up, here or on the unit.</>],
    more: [<Out to="https://example.com/manual">The maker's manual</Out>],
    credits: [],
    marks: "Example Box is a name of Example Instruments, used only to say what this works with.",
  },
};

export const INSTALL: InstallWords = {
  on: "Over the maker's firmware 1.0, or over an earlier one of ours. Afterwards the unit answers this page. Nothing is lost.",
  off: "The same steps, with the maker's file as it is. Afterwards this page can't see the unit any more.",
  who: <p>For the <b>Example Box</b> with firmware <b>1.0</b> and no other. The display shows the version for a second when you switch it on. You need the unit and its power supply, a USB cable that carries data, a computer with Chrome or Edge, and the maker's own firmware file. It takes about five minutes.</p>,
  risks: [
    "Once the install starts, the old firmware is gone. If it is cut short, the unit may not start until you install again.",
    "The update mode is in a part that the install does not write, so the way back stays open.",
    "If the update mode does not come up, only opening the unit helps.",
  ],
  own: <p>Neither firmware changes the sounds in your unit when it is installed. The maker's firmware can't give them to a computer, so there is no file to save. Write down what you would miss.</p>,
  ownTick: "I have written down what I want to keep, or don't need it.",
  file: {
    get: <ol><li>Download the updater 1.0 from <Out to="https://example.com/downloads">the maker's download page</Out>.</li>
      <li><b>Windows:</b> unzip it. The file is <code>Firmware\EXAMPLE.BIN</code>.</li>
      <li><b>Mac:</b> unzip it. Control-click the updater, choose Show Package Contents, then Contents, Resources. Copy <code>EXAMPLE.BIN</code> to your desktop.</li></ol>,
    name: "EXAMPLE.BIN",
    accept: ".bin",
  },
  find: [
    "Plug the unit straight into the computer, not through a hub. Close the maker's updater.",
    <>Switch the unit off. Hold <b>MODE</b> and <b>PLAY</b>, and switch it on. The display stays dark and both lamps light.</>,
  ],
  sending: {
    none: "It takes about a minute. Both lamps flash while it writes. It can't be stopped once it has begun.",
    running: (n, of) => `Writing: ${n} of ${of}. Don't touch anything, and leave this tab open.`,
    done: "Everything was sent, and the unit confirmed every block. It starts again by itself.",
  },
  broken: ["If the unit is still on, leave it on for a minute: it may still be working."],
  took: ["The unit starts again by itself. Its display shows 1.0+ for a second: that is how you see our firmware on the unit itself.", "If it shows 1.0 without the +, ours is not on it: install again."],
  tookBack: <p>The unit starts again by itself, and its display shows 1.0 for a second. This page gets no answer from it any more.</p>,
  first: "turn LEVEL down, play a note, and turn it up slowly.",
  troubles: [
    ["The browser's list is empty", "The unit isn't in update mode: its display must be dark and both lamps lit. Use a cable that carries data, and no hub"],
    ["The display lights as usual", "Hold MODE and PLAY before you switch on, and keep them down for two seconds"],
    ["Dark display and no lamps after an install", "Switch it off, hold MODE and PLAY, switch it on, and install again"],
    ["It works, but this page can't see it", "Look at the display as you switch it on. Without the + it has the original firmware"],
  ],
};
