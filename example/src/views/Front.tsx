/** The drawn panel (panel.json) on the model, and what is said right under it. */
import { heldBy } from "jtx-panel-kit/view/act";
import { Panel } from "jtx-panel-kit/view/Panel";
import { panel } from "../device.js";
import { type Model, useModel } from "../model.js";

const NONE = new Uint8Array(0);
export function Front({ m }: { m: Model }) {
  useModel(m, "face");
  useModel(m);
  return <Panel data={panel} lights={NONE} lamps={(n) => m.lamp(n)} text={() => m.face?.text ?? ""} value={(c) => m.value(c)} max={127} say={(c) => m.told(c)} linked={m.live} act={m.act} {...heldBy(m.keys)} />;
}
export function Under({ m }: { m: Model }) {
  useModel(m, "face");
  const note = m.keys?.state().note;
  return note ? <p id="key-note" class={note.bad ? "bad" : "mute"} role="status">{note.text}</p> : null;
}
/** On the demo unit: what somebody standing at it could do. */
export const AtTheUnit = ({ m }: { m: Model }) => <button class="small" id="by-hand" onClick={() => m.unit?.turn(0, Math.floor(Math.random() * 128))}>Turn its TONE knob</button>;
