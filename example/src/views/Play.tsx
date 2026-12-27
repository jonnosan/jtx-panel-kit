/** What the page adds to the panel: here a keyboard. A device's own features go here, grouped as a player thinks.
 *
 *  A button of your own that holds a note: `<button {...holdNote(m.notes, 36)}>`, and `useLetGo(m.notes, busy)` once in the view (view/hands). They let go
 *  however the hand leaves. What the page can hold goes into checklist.json under "hold", and the walk then tries every way out of it. */
import { Untested } from "jtx-panel-kit/app/Untested";
import { Keyboard } from "jtx-panel-kit/view/Keyboard";
import { CLAIMS } from "../claims.js";
import { type Model, useModel } from "../model.js";

export function Play({ m }: { m: Model }) {
  useModel(m);
  const busy = m.session?.busy.holds("controls");
  return (
    <>
      <h1>Play</h1>
      <h2>Notes <Untested of={CLAIMS.notes} /></h2>
      <p>Click the keys, or use the keys A to K of your computer.</p>
      <Keyboard notes={m.notes} off={busy ? `Not now: ${busy}.` : ""} />
      <p class="mute">A note sounds as long as you hold it. "Notes off", at the top, ends all of them.</p>
    </>
  );
}
