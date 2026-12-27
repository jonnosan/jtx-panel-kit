/** A hand on a control that the page draws itself (`Panel` has its own): dragging, and what an arrow key means. The element needs
 *  `touch-action: none` in its CSS, or a finger scrolls the page instead; inside an SVG, set that on the `<svg>` element. In an SVG write
 *  `tabindex`, in small letters: Preact ignores `tabIndex` there, and no key ever reaches the control. */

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
