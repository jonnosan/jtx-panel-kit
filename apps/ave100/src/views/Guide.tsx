import { useEffect } from "preact/hooks";
import { NOTES } from "../device.js";
import { type Model, useModel } from "../model.js";
import { Tag } from "../status.js";
import { Singer } from "./Play.js";

const LOW = 57, HIGH = 74;
const KEYS: Record<string, number> = { KeyA: 60, KeyW: 61, KeyS: 62, KeyE: 63, KeyD: 64, KeyF: 65, KeyT: 66, KeyG: 67, KeyY: 68, KeyH: 69, KeyU: 70, KeyJ: 71, KeyK: 72 };
const LETTER = Object.fromEntries(Object.entries(KEYS).map(([k, n]) => [n, k.slice(3)]));
const black = (n: number) => ![0, 2, 4, 5, 7, 9, 11].includes(n % 12);
const STEPS = [57, 60, 64, 65, 64, 60, 62, 59];

export function Guide({ m }: { m: Model }) {
  useModel(m);
  useEffect(() => {
    const key = (on: boolean) => (e: KeyboardEvent) => {
      const n = KEYS[e.code];
      const t = e.target as HTMLElement;
      if (n === undefined || e.repeat || e.metaKey || e.ctrlKey || e.altKey || t.tagName === "TEXTAREA" || (t.tagName === "INPUT" && (t as HTMLInputElement).type !== "range")) return;
      m.note(n, on);
    };
    const d = key(true), u = key(false), leave = () => m.allNotesOff();
    addEventListener("keydown", d);
    addEventListener("keyup", u);
    addEventListener("blur", leave);
    return () => (removeEventListener("keydown", d), removeEventListener("keyup", u), removeEventListener("blur", leave), m.allNotesOff());
  }, [m]);
  const on = m.state.guide;
  const whites = Array.from({ length: HIGH - LOW + 1 }, (_, i) => LOW + i).filter((n) => !black(n));
  const hold = (n: number) => ({
    onPointerDown: (e: PointerEvent) => ((e.currentTarget as Element).setPointerCapture(e.pointerId), m.note(n, true)),
    onPointerUp: () => m.note(n, false),
    onPointerCancel: () => m.note(n, false),
  });
  const phrase = async () => {
    for (const n of STEPS) {
      if (!m.linked) return;
      m.note(n, true);
      await new Promise((r) => setTimeout(r, 620));
      m.note(n, false);
    }
  };
  return (
    <>
      <h2>The voice sings the notes you play <Tag of="guide" /></h2>
      <p>Play a note and the voice is pulled to it, in the singer's own octave, however far off it was. Hard and instant: the robot-voice sound of the late nineties.</p>
      {on ? (
        <div class="row"><span class="ok">Guide is on: KeyLearn and Chromatic are both set.</span><button onClick={() => m.guide(false)}>Back to the key</button></div>
      ) : (
        <div class="row"><button class="main" id="guide-on" onClick={() => m.guide(true)}>Switch the guide on</button><span class="muted">Sets Key to KeyLearn and Scale to Chromatic. By hand on the unit does the same.</span></div>
      )}
      <div class={`keys ${on ? "" : "idle"}`} aria-label="Keyboard">
        {whites.map((n) => {
          const b = n + 1 <= HIGH && black(n + 1) ? n + 1 : null;
          return (
            <div key={n} class="slotkey">
              <button class="white" aria-label={`${NOTES[n % 12]}${Math.floor(n / 12) - 1}`} aria-pressed={m.playing.has(n)} {...hold(n)}><span>{LETTER[n] ?? ""}</span></button>
              {b && <button class="black" aria-label={`${NOTES[b % 12]}${Math.floor(b / 12) - 1}`} aria-pressed={m.playing.has(b)} {...hold(b)}><span>{LETTER[b] ?? ""}</span></button>}
            </div>
          );
        })}
      </div>
      <div class="row"><button disabled={!on} onClick={() => void phrase()}>Play a guide line for me</button><span class="muted">The newest note wins. After the last one ends it is held for 2 seconds, then the voice is left alone.</span></div>
      <Singer m={m} />
      <p class="muted">A sequencer does the same: notes on MIDI channel 8, with pitch bend of 2 semitones. The key buttons on the panel show the note, orange while it plays, blue while it is held.</p>
    </>
  );
}
