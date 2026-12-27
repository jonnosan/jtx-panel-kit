/** A hand on a control that the page draws itself (`Panel` has its own): dragging, what an arrow key means, and a button that holds a note. An element
 *  that is dragged needs `touch-action: none` in its CSS, or a finger scrolls the page instead; inside an SVG, set that on the `<svg>` element. In an SVG write
 *  `tabindex`, in small letters: Preact ignores `tabIndex` there, and no key ever reaches the control. */
import { useEffect } from "preact/hooks";
import type { HeldNotes } from "../core/notes.js";

/** From `onPointerDown`: dragging up and down turns, up is more, until the finger or the mouse lets go, also when it does so outside the page or
 *  the element is gone by then. Another finger on the page doesn't move it, and the mouse's other buttons do nothing.
 *  @param from where the control stands now
 *  @param to its new place: not rounded, and past its ends if the hand goes on
 *  @param hold true at the start and false at the end, always both: what is read from the unit meanwhile must not pull the control back
 *  @param pixels the way for one step */
export function drag(e: PointerEvent, from: number, to: (v: number) => void, hold: (on: boolean) => void = () => undefined, pixels = 1) {
  if (e.button > 0) return;
  const el = e.currentTarget as Element, page = el.ownerDocument, y = e.clientY, id = e.pointerId;
  const mine = (fn: (n: PointerEvent) => void) => (n: Event) => void ((n as PointerEvent).pointerId === id && fn(n as PointerEvent));
  const move = mine((n) => to(from + (y - n.clientY) / pixels));
  // heard at the page: that is where a browser says it once the element has been taken away
  const end = mine(() => {
    el.removeEventListener("pointermove", move);
    page.removeEventListener("lostpointercapture", end);
    hold(false);
  });
  el.setPointerCapture(id);
  hold(true);
  el.addEventListener("pointermove", move);
  page.addEventListener("lostpointercapture", end);
}
/** The step that a key makes on a control, or 0: then it isn't ours, and the browser may have it. */
export const stepOf = (key: string, big = 10): number =>
  key === "ArrowUp" || key === "ArrowRight" ? 1 : key === "ArrowDown" || key === "ArrowLeft" ? -1 : key === "PageUp" ? big : key === "PageDown" ? -big : 0;

type Held = Pick<HeldNotes, "has" | "down" | "up">;
const press = (e: KeyboardEvent) => e.key === "Enter" || e.key === " ";
/** For a button of the page's own that sounds a note for as long as it is held, by the mouse, a finger or the keyboard:
 *
 *      useLetGo(m.notes, off);
 *      <button {...holdNote(m.notes, 36)} disabled={off} aria-label="Kick">1</button>
 *
 *  The note ends when the hand lets go, also outside the button, and when the focus goes elsewhere. `useLetGo` is the other half: without it a note
 *  sounds on when the tab changes under the hand. It needs panel.css, which keeps a finger on it from scrolling the page. */
export const holdNote = (notes: Held, n: number) => ({
  "data-note": n,
  "aria-pressed": notes.has(n),
  onPointerDown: (e: PointerEvent) => {
    if (e.button !== 0) return;
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    notes.down(n);
  },
  onPointerUp: () => notes.up(n),
  onPointerCancel: () => notes.up(n),
  onLostPointerCapture: () => notes.up(n),
  onBlur: () => notes.up(n),
  onKeyDown: (e: KeyboardEvent) => {
    if (!press(e)) return;
    e.preventDefault();
    if (!e.repeat) notes.down(n);
  },
  onKeyUp: (e: KeyboardEvent) => {
    if (press(e)) notes.up(n);
  },
});
/** In every view that holds notes: ends them when the view goes (another tab), when the window loses the focus, and when `off` changes, for a button
 *  that was disabled under a hand hears nothing more. */
export function useLetGo(notes: Pick<HeldNotes, "letGo">, off: unknown = "") {
  useEffect(() => {
    const all = () => notes.letGo();
    addEventListener("blur", all);
    return () => {
      removeEventListener("blur", all);
      all();
    };
  }, [notes, off]);
}
