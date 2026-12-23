import { useRef, useState } from "preact/hooks";
import { type Model, useModel } from "../model.js";
import { Tag, Unknown } from "../status.js";

const MR_SHA = "bb66c171519dc0026136fc1630ef0ce9bf934d41085769de4e67d899dad03687";
const LOOKS = { off: "Switched off. All lights are out.", "sound card": "Running. To a computer it is a USB sound card.", midi: "Running. To a computer it is a MIDI port.", update: "Waiting for firmware: a red light flashes.", dark: "Switched on, but nothing lights up." } as const;

export function Install({ m }: { m: Model }) {
  useModel(m);
  const [file, setFile] = useState<{ name: string; ok: boolean; demo: boolean } | null>(null);
  const [noted, setNoted] = useState(false);
  const [job, setJob] = useState<{ part: number; what: string } | null>(null);
  const [said, setSaid] = useState("");
  const [back, setBack] = useState(false);
  const stop = useRef(false);
  const u = m.unit;
  const again = () => m.tell();

  const pick = async (f: File | undefined) => {
    if (!f) return;
    const d = new Uint8Array(await crypto.subtle.digest("SHA-256", await f.arrayBuffer()));
    setFile({ name: f.name, demo: false, ok: Array.from(d, (b) => b.toString(16).padStart(2, "0")).join("") === MR_SHA });
  };
  const send = async (which: "ours" | "original") => {
    if (!u) return;
    stop.current = false;
    setSaid("");
    setJob({ part: 0, what: which === "ours" ? "our firmware" : "the original firmware" });
    try {
      await u.install(which, { progress: (part) => setJob((j) => j && { ...j, part }), cancelled: () => stop.current });
      setSaid("Sent. Now switch the unit off and on, as in step 6.");
    } catch {
      setSaid("Stopped half-way. The unit has no complete firmware now and won't start. That can be put right: hold Anti-Feedback + Recorder while switching it on, and send again.");
    }
    setJob(null);
    again();
  };
  const power = (keys: "none" | "D + A" | "Anti-Feedback + Recorder") => {
    u?.switchOff();
    u?.switchOn(keys);
    setSaid("");
    again();
  };

  return (
    <div class="install">
      <h1>{back ? "Going back to the original firmware" : "Putting our firmware on"} <Tag of={back ? "back" : "install"} /></h1>
      <div class="choice" role="group" aria-label="What do you want to do?"><div>
        <button aria-pressed={!back} onClick={() => setBack(false)}>Install ours</button>
        <button aria-pressed={back} onClick={() => setBack(true)}>Go back</button>
      </div></div>
      <p class="notice"><b>UNTESTED ON A UNIT.</b> Everything below works on the demo unit only: this mock-up sends nothing to a real AVE-100.</p>

      <div class="demo-unit">
        <h3>The demo unit</h3>
        {!u ? (
          <><p>Try every step on a simulated unit that has the original firmware.</p><button class="main" id="stock-demo" onClick={() => m.start("original")}>Start a unit with original firmware</button></>
        ) : (
          <>
            <p><b>{LOOKS[u.power]}</b> {u.power !== "off" && u.power !== "dark" && u.power !== "update" && (m.linked ? "This page can reach it." : "This page can't reach it.")}</p>
            <div class="row">
              <button onClick={() => power("Anti-Feedback + Recorder")} disabled={!!job}>Switch on, holding Anti-Feedback + Recorder</button>
              <button onClick={() => power("none")} disabled={!!job}>Switch on</button>
              <button onClick={() => power("D + A")} disabled={!!job}>Switch on, holding D + A</button>
            </div>
          </>
        )}
      </div>

      <ol class="steps">
        <li>
          <h3>Is this for me?</h3>
          <p>For the <b>Audota AVE-100</b> with firmware <b>V1.2.0</b>. You need the unit with its power supply, a computer, and a USB cable that carries data (none comes with the unit).</p>
          <p><b>What you lose:</b> while the USB socket is a MIDI port, the unit is no USB sound card. You can change it back at any power-on.</p>
          <Unknown>How to read the version on the unit itself, and how long it takes.</Unknown>
        </li>
        <li>
          <h3>What can go wrong</h3>
          <ul>
            <li>The unit may refuse the changed firmware, or not start with it. Sending the original again should put that right, because the part that takes updates is not touched. That is our conclusion from the update file. We have not tried it.</li>
            <li>If even that fails, it needs opening and special tools.</li>
            <li>Don't hold <b>C + B</b> at power-on: that is a hidden test that overwrites the settings of the two pads.</li>
          </ul>
          <p>You do this at your own risk. It is not supported by Audota.</p>
        </li>
        <li>
          <h3>Write down your settings</h3>
          <p>The original firmware can't give its data to a computer, so there is nothing to save as a file. It keeps little: the key button, the Anti-Feedback level, and how the pads work (hold or toggle). Our firmware leaves them alone.</p>
          <label class="check"><input id="noted" type="checkbox" checked={noted} onChange={(e) => setNoted(e.currentTarget.checked)} /> I have written them down, or don't need them</label>
        </li>
        <li>
          <h3>{back ? "Get Audota's firmware file" : "Get the firmware"}</h3>
          <p>{back ? "Going back uses Audota's own file, unchanged." : "Ours is Audota's firmware with changes, so we can't hand it out whole. You bring Audota's file; the page changes it here and checks the result."} Nothing is uploaded.</p>
          <ol class="sub">
            <li>Download the AVE-100 updater V1.2.0 from <a href="https://en.audota.com/downloads" target="_blank" rel="noopener">Audota's download page</a>.</li>
            <li><b>Mac:</b> unzip it and open the disk image. Control-click AudotaUpdate, choose Show Package Contents, then Contents, MacOS, Firmware. The file is <code>AVE_100.mr</code>.</li>
            <li><b>Windows:</b> it is inside the installer. <i>How to get at it there: not known yet.</i></li>
          </ol>
          <div class="row">
            <label class="filepick">Choose AVE_100.mr <input id="mr" type="file" onChange={(e) => void pick(e.currentTarget.files?.[0])} /></label>
            <button id="madeup" onClick={() => setFile({ name: "made-up file for the demo unit", ok: true, demo: true })}>Demo: use a made-up file</button>
          </div>
          {file && <p class={file.ok ? "ok" : "bad"}>{file.ok ? (file.demo ? "Ready: a made-up file, for the demo unit only." : "This is Audota's V1.2.0, byte for byte. This mock-up stops here: it does not make the changed file yet.") : `${file.name} is not the V1.2.0 firmware file. Nothing was done with it.`}</p>}
        </li>
        <li>
          <h3>Send it</h3>
          <p>Switch the unit off. Hold <b>Anti-Feedback</b> and <b>Recorder</b> together and switch it on. A red light flashes: it is waiting.</p>
          <div class="row">{u && u.power !== "update" && <button onClick={() => power("Anti-Feedback + Recorder")} disabled={!!job}>Demo: do that</button>}
            <button class="main" id="send" disabled={!u || u.power !== "update" || !file?.demo || !noted || !!job} onClick={() => void send(back ? "original" : "ours")}>{back ? "Send the original" : "Send ours"} to the demo unit</button>
            {job && <button id="pull" onClick={() => (stop.current = true)}>Demo: pull the cable now</button>}
          </div>
          {!job && !said && <p class="muted">{!u ? "Start the demo unit above first." : !noted ? "Tick step 3 first." : !file?.demo ? "Choose the made-up file in step 4 first." : u.power !== "update" ? "The unit is not waiting for firmware: switch it on holding the two buttons." : "Ready."}</p>}
          {job && <p role="status"><progress max={1} value={job.part} /> Sending {job.what}: {Math.round(job.part * 100)} %. Leave the cable in.</p>}
          {said && <p class={said.startsWith("Sent") ? "ok" : "bad"} role="alert">{said}</p>}
          <Unknown>Whether a browser can send to this unit at all. If it can't, the page will give you the finished file and the steps for Audota's own updater.</Unknown>
        </li>
        <li>
          <h3>Did it take?</h3>
          {back ? <p>Switch it off and on without holding anything. It starts as a sound card, and holding D + A no longer changes that.</p> : (
            <p>Switch it off, hold <b>D + A</b>, and switch it on. Without those keys it starts as a sound card, as before, and this page can't see it: <b>that is not a failure.</b></p>
          )}
          {u && u.power !== "midi" && <div class="row"><button id="step6" disabled={!!job} onClick={() => power(back ? "none" : "D + A")}>Demo: do that</button></div>}
          <p class={u ? (m.linked ? "ok" : "") : ""}>{!u ? "" : m.linked ? "The page has reached it: V1.2.0 with USB-MIDI 1. It is on." : u.power === "sound card" ? (u.firmware === "ours" ? "Installed, but it runs as a sound card. Switch it on holding D + A." : "It has the original firmware.") : LOOKS[u.power]}</p>
          <p>On the unit: the lights come on as usual. In the finished page, a picture of what to look for goes here.</p>
        </li>
        <li>
          <h3>Nothing happens?</h3>
          <table>
            <thead><tr><th>What you see</th><th>What to try</th></tr></thead>
            <tbody>
              <tr><td>No lights at all after sending</td><td>Hold Anti-Feedback + Recorder at power-on and send again, ours or the original <Tag of="recovery" /></td></tr>
              <tr><td>It works, but this page can't see it</td><td>Switch it on holding D + A. Check that the cable carries data</td></tr>
              <tr><td>The red light doesn't flash</td><td>Hold both buttons before you switch on, and keep them down for a few seconds</td></tr>
              <tr><td>All lights in one colour, changing as you press</td><td>That is the hidden test (C + B). Press both pads firmly, wait 2 seconds, then switch off</td></tr>
            </tbody>
          </table>
        </li>
        <li>
          <h3>First use</h3>
          <p>Turn your speakers down. Microphone in, PITCH pad on, AUTO TUNE half-way, and sing. Then open <b>Guide</b> and play a note.</p>
        </li>
      </ol>
    </div>
  );
}
