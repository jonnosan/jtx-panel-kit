/** A real unit that isn't there or doesn't answer: the ports, then the likely causes, most likely first (W10). Or it is another tab's. */
import type { ComponentChildren } from "preact";
import type { Link } from "../core/link.js";
import { PortPicker } from "../view/PortPicker.js";

/** In place of whatever else a view would say of the unit while one is being written to (`Link.powerOn`). */
export const PowerOn = ({ why }: { why: string }) => <section id="power-on"><h2>Leave the unit alone for now</h2><p>Not now: {why}. <b>Leave its power on, and its cable where it is.</b></p></section>;

export function Trouble({ link, causes, title = "It does not answer", hint }: {
  link: Link;
  /** the device's own, most likely first */
  causes: ComponentChildren;
  title?: string;
  /** under the ports: what they are called on this device */
  hint?: ComponentChildren;
}) {
  if (link.elsewhere)
    return <section id="unit-elsewhere"><h2>Another tab of this page is using the unit</h2><p>One tab drives a unit at a time.</p><div class="row"><button class="main" id="take-over" onClick={() => link.takeOver()}>Take over</button></div></section>;
  // a unit is being written to: nothing here may lead to its power being cut, whatever the device's causes say
  if (link.powerOn) return <PowerOn why={link.powerOn} />;
  if (!link.silent) return null;
  return (
    <section id="trouble">
      {link.ports && <><h2>Which ports</h2><PortPicker ports={link.ports} locked={link.holds ? `Not now: ${link.holds}.` : ""} />{hint}</>}
      {(!link.ports || link.ports.link === "open") && <><h2>{title}</h2>{causes}<p class="mute">The page sends nothing but a question, once a second, and goes on by itself when the unit answers.</p></>}
    </section>
  );
}
