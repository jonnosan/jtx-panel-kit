/** DEVICE FILE: the messages. Everything that goes to the unit or comes from it, and what it means in words. Nothing else on the page makes a message.
 *
 *  The Example Box has firmware of ours in it that answers SysEx: a ping, and reading or calling into its memory (the kit's four-command `Monitor`).
 *  Knobs are ordinary controllers, notes ordinary notes.
 *
 *  A firmware with commands of its own takes `Frames` (jtx-panel-kit/core/frames, with an example at its top) in place of `Monitor`. Then these are
 *  written anew, and nothing else on the page knows the difference: here `monitor`, `AT`, `ping`, `readMessage` and `readFace`, `keyMessage` and `called`,
 *  and the SysEx half of `describe`; in demo.ts `answer`. The tests use `ping`, `readMessage`, `keyMessage` and `describe` by these names. */
import { Monitor } from "jtx-panel-kit/core/monitor";
import type { Describe } from "jtx-panel-kit/core/log";
import type { Exchange } from "jtx-panel-kit/core/session";
import type { KeySender } from "jtx-panel-kit/core/keys";
import type { Key, Knob, PanelData } from "jtx-panel-kit/view/types";
import { noteName } from "jtx-panel-kit/view/Keyboard";
import panelJson from "./panel.json";

export const panel = panelJson as unknown as PanelData;
/** No memory proven free is listed, so the codec refuses to make a poke at all. */
export const monitor = new Monitor([0xf0, 0x7d, 0x45, 0x58], 64);
/** the unit's port names itself so */
export const PORT_NAME = "Example Box", PORT = new RegExp(`^${PORT_NAME.replace(/[^\w ]/g, "\\$&")}`);
/** How long an answer may take, ms. Over a DIN cable count the bytes both ways: 0.32 ms each. */
export const TIMEOUT_MS = 300;
/** Between two controllers, ms: a unit may drop values that come back to back. */
export const GAP_MS = 5;
export const CHANNEL = 1;

/** Where our firmware keeps what the page shows: 32 letters of the display, then the program, the lamps, the four knobs. */
export const AT = { face: 0x1000, faceLength: 38, down: 0x2001, up: 0x2003 } as const;
export const COLS = 32;
const LAMPS = ["shift", "play"];
export interface Face { text: string; program: number; lamps: number; knobs: readonly number[] }
export const faceOf = (b: Uint8Array): Face => ({ text: String.fromCharCode(...b.subarray(0, COLS)), program: b[COLS] ?? 0, lamps: b[COLS + 1] ?? 0, knobs: Array.from(b.subarray(COLS + 2)) });
export const lampLit = (f: Face | null, name: string) => !!f && ((f.lamps >> LAMPS.indexOf(name)) & 1) === 1;

// ---- the update mode: what install.ts sends and demo.ts answers. The rest of its messages are in install.ts
export const BLOCK = 256;
/** what it answers when it is asked who it is */
export const DEVICE_ID = [0x45, 0x58] as const;
export const sumOf = (d: Uint8Array) => d.reduce((a, b) => (a + b) & 255, 0);

// ---- which build answers
/** The builds this page was written for, and what each has. The newest is the one that the page installs: a test holds it to firmware/patch.json. */
const BUILDS: Record<number, { keys: boolean }> = { 1: { keys: false }, 2: { keys: true } };
export const NEWEST = Math.max(...Object.keys(BUILDS).map(Number));
/** null: not known here. Then nothing but its number is shown. */
export const featuresOf = (build: number) => BUILDS[build] ?? null;
export const ping = {
  message: monitor.encode({ op: "ping" }),
  /** the build number */
  match: (m: Uint8Array) => {
    const r = monitor.decodeReply(m);
    return r?.op === "ping" && r.info.length === 1 ? r.info[0] : undefined;
  },
};

// ---- what goes out
export const readMessage = monitor.encode({ op: "peek", address: AT.face, length: AT.faceLength });
export async function readFace(x: Exchange): Promise<Face> {
  const b = await x(readMessage, (m) => {
    const r = monitor.decodeReply(m);
    return r?.op === "peek" && r.address === AT.face && r.data.length === AT.faceLength ? r.data : undefined;
  });
  return faceOf(b);
}
export const keyMessage = (code: number, down: boolean) => monitor.encode({ op: "call", address: down ? AT.down : AT.up, args: [code] });
const called = (m: Uint8Array) => (monitor.decodeReply(m)?.op === "call" ? true : undefined);
/** How one key goes down and up. `sendNow` waits for nothing: the tab is closing. */
export const keySender = (sendNow: (m: Uint8Array) => boolean): KeySender => ({
  down: (x, code) => x(keyMessage(code, true), called),
  up: (x, code) => x(keyMessage(code, false), called),
  upAtOnce: (code) => sendNow(keyMessage(code, false)),
  name: keyName,
});
export const knobMessage = (cc: number, value: number) => Uint8Array.of(0xb0 | (CHANNEL - 1), cc, value);

// ---- in words
export const keyName = (code: number) => {
  const k = panel.controls.find((c): c is Key => c.kind === "key" && c.code === code);
  return k?.name ?? k?.label ?? `key ${code}`;
};
const knobOf = (cc: number) => panel.controls.find((c): c is Knob => c.kind === "knob" && c.cc === cc);
/** Values in the units a player knows (web-editor G1), never a raw 0 to 127. */
export const valueWords = (id: string, v: number) => (id === "tone" ? `${Math.round(80 * 2 ** ((v / 127) * 7))} Hz` : v === 0 ? "off" : `${Math.round((v / 127) * 100)} %`);
/** What each message means, for the log. An unknown one says so; never nothing. */
export const describe: Describe = (dir, m) => {
  const kind = (m[0] ?? 0) >> 4, a = m[1] ?? 0, b = m[2] ?? 0, knob = knobOf(a);
  if (kind === 9 && b) return { text: `note ${noteName(a)} starts` };
  if (kind === 8 || kind === 9) return { text: `note ${noteName(a)} ends` };
  if (kind === 11 && knob) return { text: `${knob.label} to ${valueWords(knob.id, b)}` };
  if (dir === "out") {
    const r = monitor.decodeRequest(m);
    if (r?.op === "ping") return { text: "is our firmware there?" };
    if (r?.op === "peek" && r.address === AT.face) return { text: "read the display, the lamps and the knobs", poll: true };
    if (r?.op === "call" && (r.address === AT.down || r.address === AT.up)) return { text: `${keyName(r.args[0] ?? 0)} ${r.address === AT.down ? "down" : "up"}` };
    return { text: "unknown" };
  }
  const r = monitor.decodeReply(m);
  if (r?.op === "ping") return { text: `yes: build ${r.info[0]}` };
  if (r?.op === "peek" && r.address === AT.face) return { text: "the display, the lamps and the knobs", poll: true };
  if (r?.op === "call") return { text: "done" };
  if (r?.op === "refused") return { text: "refused" };
  return { text: "unknown" };
};
