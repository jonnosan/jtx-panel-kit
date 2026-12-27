/** Hands on the drawn panel to held keys and wheels (core/keys.ts). A device whose controls send something else handles those itself first. */
import type { Keys } from "../core/keys.js";
import type { Action, Control, Encoder, Key, PanelData } from "./types.js";

export function actOn(panel: PanelData, keys: () => Keys | null, own: (c: Control, a: Action) => boolean = () => false, { latch = true }: { /** false: Shift doesn't hold a key down here */ latch?: boolean } = {}) {
  const byId = new Map(panel.controls.map((c) => [c.id, c]));
  return (id: string, a: Action) => {
    const c = byId.get(id), k = keys();
    if (!c || !k || own(c, a)) return;
    if (c.kind === "key") {
      if (a.do === "down") k.down(c.code, { latch: latch && !!a.latch });
      else if (a.do === "up") k.up(c.code);
      else if (a.do === "press") k.press(c.code);
    } else if (c.kind === "wheel" && a.do === "turn") k.turn(a.steps);
    else if (c.kind === "encoder") {
      if (a.do === "turn") k.turn(a.steps, c.id);
      else if (c.click !== undefined && a.do === "press") k.press(c.click);
      else if (c.click !== undefined && a.do === "down") k.down(c.click);
      else if (c.click !== undefined && a.do === "up") k.up(c.click);
    }
  };
}
/** How the panel draws what is held: for `held` and `pressed`. A key that waits to know whether it is a tap is down under the hand already. */
export function heldBy(keys: Keys | null) {
  const st = keys?.state(), of = (code: number) => (st?.latched.has(code) ? "latched" : st?.down.has(code) || st?.waiting.has(code) ? "down" : null);
  return { held: (c: Key) => of(c.code), pressed: (c: Encoder) => (c.click === undefined ? null : of(c.click)) } as const;
}
