/** What a message means, in words, for the MIDI log: the monitor's ping, peek, poke and call with the place they touch, the
 *  writer's parameters as the key they press, peek replies with the screen's text, boot-loader blocks by load address, notes
 *  and real-time messages. Anything else says "unknown", never nothing. A shortened port of sr18-librarian's
 *  `src/core/midimeaning.ts`.
 *
 *  - The panel's regular reads (screen, run flag) are polling: counted, listed only when asked.
 *  - Loading the writer, boot-loader blocks and clock are groups: one counting line each.
 *  - Boot-loader blocks and anything read from a place the page has no name for are hidden: only the header bytes are kept. */
import type { Describe, Meaning } from "../../../src/core/log.js";
import { from7, fromNibbles } from "../../../src/core/monitor.js";
import { AT, HEADER, WRITER, keyName } from "./device.js";

const hx = (n: number, w = 0) => "0x" + (n >>> 0).toString(16).padStart(w, "0");
const le32 = (b: Uint8Array, at: number) => ((b[at] ?? 0) | ((b[at + 1] ?? 0) << 8) | ((b[at + 2] ?? 0) << 16) | ((b[at + 3] ?? 0) << 24)) >>> 0;
const PRINT = (d: ArrayLike<number>) => Array.from(d, (c) => (c >= 32 && c < 127 ? String.fromCharCode(c) : " ")).join("").trimEnd();
const NOTES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const noteName = (n: number) => `${NOTES[n % 12]}${Math.floor(n / 12) - 1}`;
const HEAD = 14; // F0, the 5 header bytes, the op, address (5) and length (2)

export const GROUPS = { writer: "loading the key writer into the unit's RAM", loader: "boot-loader blocks (a firmware update or a recovery)", clock: "MIDI clock" } as const;

function placeOf(a: number, n = 1): string {
  const inside = (lo: number, len: number) => a >= lo && a + Math.max(n, 1) <= lo + len;
  if (inside(AT.screen, AT.screenLength)) return "the screen";
  if (inside(AT.running, 1)) return "the run flag";
  if (inside(AT.params, 16)) return "the writer's parameters";
  if (inside(AT.writer, WRITER.length)) return "the key writer";
  return "";
}

/** A boot-loader block's load address, from its packed trailer (never its image bytes). */
function loaderAddress(m: Uint8Array) {
  const packed = m.subarray(6, -1);
  const raw = Math.floor((packed.length * 7) / 8);
  if (raw < 11) return "";
  const byte = (i: number) => {
    let v = 0;
    for (let b = 0; b < 8; b++) {
      const bit = i * 8 + b;
      v = (v << 1) | (((packed[Math.floor(bit / 7)] ?? 0) >> (6 - (bit % 7))) & 1);
    }
    return v;
  };
  const at = raw - 11;
  return `, loads at ${hx((byte(at) | (byte(at + 1) << 8) | (byte(at + 2) << 16) | (byte(at + 3) << 24)) >>> 0, 8)}`;
}

export function describer(): Describe {
  /** the writer's last parameters, for the call that runs them */
  let lastKey: string | null = null;
  const monitor = (dir: "in" | "out", m: Uint8Array): Meaning => {
    const op = m[6] ?? -1;
    const b = m.subarray(7, -1);
    const a = from7(b, 0, 5), n = from7(b, 5, 2);
    if (op === 0x00) return { text: "ping: is V2.07 there?" };
    if (op === 0x40) return { text: b.length >= 2 ? `ping reply: the V2.07 monitor (${b[0]}, ${b[1]})` : "ping reply, too short (unknown)" };
    if (op === 0x7f) return { text: `the monitor refused op ${b.length ? hx(b[0] ?? 0, 2) : "?"}` };
    if (op === 0x01 && b.length === 7) {
      const where = placeOf(a, n);
      return { text: `peek ${hx(a, 8)}, ${n} byte${n === 1 ? "" : "s"}${where ? `: read ${where}` : ""}`, poll: where === "the screen" || where === "the run flag" };
    }
    if (op === 0x41 && b.length >= 7) {
      const d = fromNibbles(b, 7, n);
      const where = placeOf(a, n);
      if (where === "the screen") return { text: `the screen reads "${PRINT(d)}"`, poll: true };
      if (where === "the run flag") return { text: `the run flag says ${d[0] ? "playing" : "stopped"}`, poll: true };
      if (where === "the key writer") return { text: `the key writer's first ${n} bytes, read back to see whether it is still there` };
      return { text: `peek reply ${hx(a, 8)}, ${n} bytes${where ? ` (${where})` : ""}`, hidden: HEAD };
    }
    if (op === 0x02 && b.length >= 7) {
      const where = placeOf(a, n);
      const d = fromNibbles(b, 7, n);
      if (where === "the writer's parameters" && n >= 16) {
        const [code, off, src, k] = [le32(d, 0), le32(d, 4), le32(d, 8), le32(d, 12)];
        if (code === 8 && off === AT.broadcast && (src === AT.keyDown || src === AT.keyUp)) {
          lastKey = `${src === AT.keyDown ? "key-down" : "key-up"} ${keyName(k)} (${k})`;
          return { text: `poke the writer's parameters: ${lastKey}` };
        }
        lastKey = null;
        return { text: `poke the writer's parameters: op ${code} (not one this page sends: unknown)` };
      }
      if (where === "the key writer") return { text: `poke ${n} bytes of the key writer`, group: GROUPS.writer, hidden: HEAD };
      return { text: `poke ${hx(a, 8)}, ${n} bytes${where ? ` into ${where}` : ""}`, hidden: HEAD };
    }
    if (op === 0x42 && b.length === 6) {
      const where = placeOf(a);
      return { text: `poke reply ${hx(a, 8)}${where ? ` (${where})` : ""}: stored, sum ${hx(b[5] ?? 0, 2)}`, ...(where === "the key writer" ? { group: GROUPS.writer } : {}) };
    }
    if (op === 0x03 && b.length >= 5) {
      if (a === AT.writer) return { text: `call the writer${lastKey ? `: ${lastKey}` : ""}` };
      return { text: `call ${hx(a, 8)} (not one this page makes: unknown)` };
    }
    if (op === 0x43 && b.length >= 5) return { text: `call reply: d0 = ${hx(from7(b, 0, 5))}` };
    return { text: `monitor op ${hx(op, 2)} ${dir === "out" ? "to" : "from"} the unit (unknown)` };
  };
  return (dir, m) => {
    const s = m[0] ?? 0;
    if (s === 0xf0) {
      if (m[m.length - 1] !== 0xf7) return { text: `part of a SysEx, ${m.length} bytes (unknown)`, hidden: 6 };
      if (HEADER.every((h, i) => m[i] === h)) return monitor(dir, m);
      if (m[1] === 0 && m[2] === 0 && m[3] === 0x0e && m[4] === 0x2d) {
        if (m[5] === 0x03) return { text: `boot-loader block, ${m.length} bytes${loaderAddress(m)}`, group: GROUPS.loader, hidden: 6 };
        return { text: `SR-18 SysEx, command ${hx(m[5] ?? 0, 2)}, ${m.length} bytes (unknown)`, hidden: 6 };
      }
      return { text: `SysEx, maker ${hx(m[1] ?? 0, 2)}, ${m.length} bytes (unknown)`, hidden: 6 };
    }
    if (s === 0xf8) return { text: "clock", group: GROUPS.clock };
    if (s === 0xfa) return { text: "start" };
    if (s === 0xfb) return { text: "continue" };
    if (s === 0xfc) return { text: "stop" };
    if (s === 0xfe) return { text: "active sensing", poll: true };
    const ch = (s & 15) + 1;
    if ((s & 0xf0) === 0x90 && (m[2] ?? 0) > 0) return { text: `note on, channel ${ch}: ${noteName(m[1] ?? 0)}, velocity ${m[2]}` };
    if ((s & 0xf0) === 0x80 || (s & 0xf0) === 0x90) return { text: `note off, channel ${ch}: ${noteName(m[1] ?? 0)}` };
    if ((s & 0xf0) === 0xb0) return { text: `controller ${m[1]} = ${m[2]}, channel ${ch}` };
    if ((s & 0xf0) === 0xc0) return { text: `program ${m[1]}, channel ${ch}` };
    return { text: `${hx(s, 2)}, ${m.length} bytes (unknown)` };
  };
}
