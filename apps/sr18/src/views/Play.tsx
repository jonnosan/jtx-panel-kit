import type { Model } from "../model.js";
import { useModel } from "../model.js";
import { keyName } from "../device.js";

export function Play({ m }: { m: Model }) {
  useModel(m);
  useModel(m, "screen");
  const st = m.keys?.state();
  const held = st ? [...new Set([...st.down, ...st.latched])] : [];
  const u = m.unit;
  return (
    <>
      <h2>The unit now</h2>
      <p class="now" id="now">{m.running ? "Playing" : "Stopped"}<span class="muted">, screen: </span><code id="screen-text">{m.screen.trimEnd() || "(blank)"}</code></p>
      <h2>Keys</h2>
      <div class="row">
        <button id="latch" aria-pressed={st?.latchMode ? "true" : "false"} onClick={() => m.keys?.setLatchMode(!st?.latchMode)}>Latch</button>
        <span class="muted">With Latch on, or with Shift, MUTE stays down until you press it again or Release all. Every other key can only be pressed: holding one needs a test on a unit first. A key held as a modifier (MUTE + BASS) is untested.</span>
      </div>
      <p id="held">{held.length ? <>Held: <b>{held.map(keyName).join(", ")}</b></> : "No key held."}{st?.pending ? <> Dial: {Math.abs(st.pending)} step{Math.abs(st.pending) === 1 ? "" : "s"} waiting.</> : null}</p>
      {st?.note && <p class={st.note.bad ? "bad" : "muted"} id="key-note" role="status">{st.note.text}</p>}
      <ul class="muted">
        <li>The page lets go of every held key when STOP is pressed, when the unit stops answering, when you disconnect and when the tab closes.</li>
        <li>RECORD SETUP is never sent: it froze the unit twice.</li>
        <li>The dial is INC and DEC: one press a step, the next only once the unit has taken the last; at most 12 steps wait. INC and DEC are untested on a unit.</li>
        <li>The REC and TEMPO lights are drawn but not read from the unit.</li>
      </ul>
      {u && (
        <>
          <h2>Demo unit</h2>
          <p class="muted">A model: PLAY and STOP set its run flag, INC and DEC step its pattern number while stopped, and it lists every key it hears.</p>
          <div class="row">
            <button id="power" onClick={() => (u.on ? u.switchOff() : u.switchOn())}>{u.on ? "Switch it off" : "Switch it on"}</button>
          </div>
          <ol class="heard" id="heard">{u.heardText().map((t, i) => <li key={`${i}${t}`}>{t}</li>)}</ol>
        </>
      )}
    </>
  );
}
