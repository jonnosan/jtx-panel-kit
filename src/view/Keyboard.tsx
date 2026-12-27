/** Two octaves on the screen, and the computer's keys A to K for the lower one. A key sounds as long as it is held: by a finger that slides off it, by
 *  a window that loses the focus and by a tab that is changed it is let go of. */
import { useEffect } from "preact/hooks";
import type { HeldNotes } from "../core/notes.js";
import { holdNote, useLetGo } from "./hands.js";

const LETTERS = "awsedftgyhujk";
const BLACK = [1, 3, 6, 8, 10], NAMES = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];
export const noteName = (n: number) => `${NOTE(n)}${Math.floor(n / 12) - 1}`;
const NOTE = (n: number) => NAMES[((n % 12) + 12) % 12] as string;

/** @param from the lowest note, a C; @param off why it does nothing just now, or "" */
export function Keyboard({ notes, from = 48, off = "" }: { notes: HeldNotes; from?: number; off?: string }) {
  useLetGo(notes, off);
  useEffect(() => {
    if (off) return;
    const by = new Map<string, number>();
    const down = (e: KeyboardEvent) => {
      const i = LETTERS.indexOf(e.key.toLowerCase()), at = e.target as Element | null;
      if (i < 0 || e.key.length !== 1 || e.repeat || e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|SELECT|TEXTAREA)$/.test(at?.tagName ?? "") || document.querySelector("dialog[open]")) return;
      by.set(e.code, from + i);
      notes.down(from + i);
    };
    const up = (e: KeyboardEvent) => {
      const n = by.get(e.code); // by its place: Shift may have changed the letter meanwhile
      if (n !== undefined) by.delete(e.code), notes.up(n);
    };
    const blur = () => by.clear(); // the notes themselves: useLetGo
    addEventListener("keydown", down);
    addEventListener("keyup", up);
    addEventListener("blur", blur);
    return () => {
      removeEventListener("keydown", down);
      removeEventListener("keyup", up);
      removeEventListener("blur", blur);
    };
  }, [notes, from, off]);
  const key = (n: number, look: string) => (
    <button {...holdNote(notes, n)} class={look} disabled={!!off} aria-label={noteName(n)}><span>{LETTERS[n - from]?.toUpperCase() ?? ""}</span></button>
  );
  const whites = Array.from({ length: 24 }, (_, i) => from + i).filter((n) => !BLACK.includes(n % 12));
  return (
    <>
      <div class={`keyboard ${off ? "idle" : ""}`} role="group" aria-label="Keyboard">
        {whites.map((n) => <div key={n} class="slotkey">{key(n, "white")}{BLACK.includes((n + 1) % 12) && key(n + 1, "black")}</div>)}
      </div>
      {off && <p class="mute">{off}</p>}
    </>
  );
}
