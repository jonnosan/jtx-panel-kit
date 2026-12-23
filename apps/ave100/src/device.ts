/** What the page may do with an AVE-100, as SysEx. Addresses are for firmware V1.2.0 with our USB-MIDI patch, read from code
 *  and run in an emulator; nothing here has been tried on a unit. */
import { freeList } from "../../../src/core/memory.js";
import { Monitor, type Reply, type Request } from "../../../src/core/monitor.js";
import type { Exchange, Session } from "../../../src/core/session.js";
import type { Describe } from "../../../src/core/log.js";
import type { Action, Control, PanelData, Switch } from "../../../src/view/types.js";
import panelJson from "./panel.json";

export const panel = panelJson as unknown as PanelData;
export const control = (id: string) => panel.controls.find((c) => c.id === id) as Control;
/** Rule Q10: the one stretch the page may poke (plan A5). */
export const FREE = freeList([{ from: 0x2001da00, to: 0x2001db00, proof: "set aside by our patch, past everything the stock image uses (code read, two reviewers; not yet on a unit)" }]);
export const monitor = new Monitor([0xf0, 0x7d, 0x41, 0x56], 256, FREE);
export const AT = { lights: 0x20013f48, lightsLength: 84, state: 0x20001340, stateLength: 180, scratch: 0x2001da00, button: 0x1e478, turn: 0x1e210, table: 0x2000140c } as const;
export const FULL = 4095;
export const GUIDE_CHANNEL = 8;
export const PING_INFO = [1, 1, 2, 0];

export const ping = {
  message: monitor.encode({ op: "ping" }),
  match: (m: Uint8Array) => {
    const r = monitor.decodeReply(m);
    return r?.op === "ping" && r.info[0] === 1 && r.info[1] === 1 && r.info[2] === 2 ? r.info : undefined;
  },
};
async function ask<O extends Reply["op"]>(x: Exchange, r: Request & { op: O }): Promise<Extract<Reply, { op: O }>> {
  const a = await x(monitor.encode(r), (m) => {
    const d = monitor.decodeReply(m);
    if (!d) return undefined;
    if (d.op === "refused") return d;
    return d.op === r.op && (!("address" in d) || ("address" in r && d.address === r.address)) ? d : undefined;
  });
  if (a.op === "refused") throw new Error("The unit refused that");
  return a as Extract<Reply, { op: O }>;
}
export const readLights = async (x: Exchange) => (await ask(x, { op: "peek", address: AT.lights, length: AT.lightsLength })).data;
export const readState = async (x: Exchange) => (await ask(x, { op: "peek", address: AT.state, length: AT.stateLength })).data;

/** The stock light table holds every number from 0 to 27, so most events need one command and no memory of ours. */
async function event(x: Exchange, n: number) {
  let at: number = AT.table + 0x48 * n;
  if (n > 0x1b) {
    at = AT.scratch;
    await ask(x, { op: "poke", address: at, data: Uint8Array.of(n, 0, 0, 1) });
  }
  await ask(x, { op: "call", address: AT.button, args: [at] });
}
async function turn(x: Exchange, cc: number, value: number) {
  await ask(x, { op: "poke", address: AT.scratch, data: Uint8Array.of(value & 255, value >> 8, cc, 2) });
  await ask(x, { op: "call", address: AT.turn, args: [AT.scratch] });
}
/** The events that take a switch from one position to another. The way back to the centre depends on the side it is on. */
export function switchEvents(c: Switch, from: number, to: number): number[] {
  if (from === to) return [];
  const e = c.moves[`${from}>${to}`] ?? c.moves[`*>${to}`];
  if (e === undefined) throw new RangeError(`${c.id}: no move from ${from} to ${to}`);
  return [e];
}
/** The only way from the page to the unit's controls: named controls from the panel file, nothing else. */
export function act(s: Session, id: string, a: Action, stateNow: Uint8Array): Promise<unknown> {
  const c = panel.controls.find((k) => k.id === id);
  if (!c || c.kind === "fixed") return Promise.reject(new RangeError(`${id} can't be worked from here`));
  if (c.kind === "knob" && a.do === "set") {
    const v = Math.max(0, Math.min(FULL, Math.round(a.value)));
    return s.run((x) => turn(x, c.cc, v), { key: id, control: true });
  }
  if (c.kind === "pad" && (a.do === "down" || a.do === "up")) return s.run((x) => turn(x, c.cc, a.do === "down" ? FULL : 0), { control: true });
  if (c.kind === "button") {
    const n = a.do === "press" ? c.press : a.do === "double" ? c.double : a.do === "long" ? c.long : undefined;
    if (n !== undefined) return s.run((x) => event(x, n), { control: true });
  }
  if (c.kind === "switch" && a.do === "set")
    return s.run(async (x) => {
      const now = (await readState(x))[c.state] ?? stateNow[c.state] ?? 0;
      for (const e of switchEvents(c, now, a.value)) await event(x, e);
    }, { key: id, control: true });
  return Promise.reject(new RangeError(`${id} has no such move`));
}
export const note = (n: number, on: boolean) => Uint8Array.of((on ? 0x90 : 0x80) | (GUIDE_CHANNEL - 1), n, on ? 100 : 0);
export const allOff = Uint8Array.of(0xb0 | (GUIDE_CHANNEL - 1), 123, 0);

// ---- the state in words
export const u16 = (s: Uint8Array, at: number) => (s[at] ?? 0) | ((s[at + 1] ?? 0) << 8);
export const NOTES = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];
const KEY = [11, 9, 7, 5, 4, 2, 0]; // by the key button's number, B first
export function read(s: Uint8Array) {
  const learned = s[4] === 1;
  const root = learned ? (s[0x10] ?? 0) % 12 : ((KEY[s[3] ?? 6] ?? 0) + (s[5] === 0 ? 1 : s[5] === 2 ? 11 : 0)) % 12;
  const minor = learned ? s[0x11] === 1 : s[4] === 2;
  return {
    chromatic: s[0] === 1, doubling: s[1] ?? 1, erase: s[2] === 1, learned, learn: s[0xf] ?? 0, root, minor,
    guide: s[0] === 1 && s[4] === 1, feedback: s[6] ?? 0, pitch: s[9] === 1, effects: s[10] === 1, recorder: s[11] ?? 0,
    position: u16(s, 0x14) / 10, length: u16(s, 0x16) / 10, tune: u16(s, 0x18), harmony: u16(s, 0x1a), echo: u16(s, 0x1c), reverb: u16(s, 0x1e), amount: u16(s, 0x28),
  };
}
export type PanelState = ReturnType<typeof read>;
export const RECORDER = ["empty", "recording", "playing", "recording another layer", "stopped"];
export const percent = (v: number) => (v === 0 ? "off" : `${Math.round((v / FULL) * 100)} %`);

// ---- the log's words
const KNOBS: Record<number, string> = {};
const EVENTS: Record<number, string> = {};
for (const c of panel.controls) {
  if (c.kind === "knob" || c.kind === "pad") KNOBS[c.cc] = c.id === "pitch" || c.id === "effects" ? `the ${c.label} pad` : c.label.toLowerCase();
  if (c.kind === "button") {
    const what = c.shape === "key" ? `key ${c.label}` : c.label;
    EVENTS[c.press] = `press ${what}`;
    if (c.double !== undefined) EVENTS[c.double] = `press ${what} twice`;
    if (c.long !== undefined) EVENTS[c.long] = `hold ${what}`;
  }
  if (c.kind === "switch")
    for (const [k, e] of Object.entries(c.moves)) {
      const p = c.positions.find((q) => q.value === Number(k.split(">")[1]));
      EVENTS[e] = `${c.id === "accidental" ? "sharp/flat" : c.id === "mode" ? "key mode" : c.label} to ${p?.label || (c.id === "mode" ? "KeyLearn" : "the middle")}`;
    }
}
export function describer(): Describe {
  let poked: Uint8Array | null = null;
  const words = (dir: "in" | "out", m: Uint8Array): { text: string; poll?: boolean } => {
    const kind = (m[0] ?? 0) >> 4;
    const ch = ((m[0] ?? 0) & 15) + 1;
    const name = `${NOTES[(m[1] ?? 0) % 12]}${Math.floor((m[1] ?? 0) / 12) - 1}`;
    if (kind === 9 && m[2]) return { text: `guide note ${name} starts, channel ${ch}` };
    if (kind === 8 || kind === 9) return { text: `guide note ${name} ends, channel ${ch}` };
    if (kind === 11 && m[1] === 123) return { text: `all notes off, channel ${ch}` };
    if (dir === "out") {
      const r = monitor.decodeRequest(m);
      if (r?.op === "ping") return { text: "is our firmware there?" };
      if (r?.op === "peek" && r.address === AT.lights) return { text: "read the lights", poll: true };
      if (r?.op === "peek" && r.address === AT.state) return { text: "read the positions", poll: true };
      if (r?.op === "peek") return { text: `read ${r.length} bytes at 0x${r.address.toString(16)}` };
      if (r?.op === "poke" && r.address === AT.scratch) {
        poked = r.data;
        const cc = r.data[2] ?? 0;
        return { text: r.data[3] === 2 ? `get ready: ${KNOBS[cc] ?? "?"} to ${percent((r.data[0] ?? 0) | ((r.data[1] ?? 0) << 8))}` : `get ready: ${EVENTS[r.data[0] ?? 0] ?? "?"}` };
      }
      if (r?.op === "call" && r.address === AT.button) {
        const at = r.args[0] ?? 0;
        return { text: `do it: ${EVENTS[at === AT.scratch ? (poked?.[0] ?? -1) : (at - AT.table) / 0x48] ?? "?"}` };
      }
      if (r?.op === "call" && r.address === AT.turn) return { text: `do it: ${KNOBS[poked?.[2] ?? -1] ?? "?"} to ${percent((poked?.[0] ?? 0) | ((poked?.[1] ?? 0) << 8))}` };
      return { text: "unknown" };
    }
    const r = monitor.decodeReply(m);
    if (r?.op === "ping") return { text: `yes: V${r.info.slice(1).join(".")} with USB-MIDI ${r.info[0]}` };
    if (r?.op === "peek" && r.address === AT.lights) return { text: "the lights", poll: true };
    if (r?.op === "peek" && r.address === AT.state) return { text: "the positions", poll: true };
    if (r?.op === "poke") return { text: "ready" };
    if (r?.op === "call") return { text: "done" };
    if (r?.op === "refused") return { text: "refused" };
    return { text: "unknown" };
  };
  return words;
}
