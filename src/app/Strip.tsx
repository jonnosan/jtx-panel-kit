/** The front panel on the tabs that need the room: a small picture of it that follows the unit but can't be pressed, the main readings, and
 *  the way to the whole panel. */
import type { ComponentChildren } from "preact";

export const Strip = ({ words, more, show, children }: { words: ComponentChildren; more?: ComponentChildren; show(): void; children: ComponentChildren }) => (
  <div class="strip" id="strip">
    <div class="mini" inert aria-hidden="true">{children}</div>
    <b>{words}</b>{more && <span class="mute">{more}</span>}<span class="grow" />
    <button class="small" id="show-panel" onClick={show}>Show the panel</button>
  </div>
);
