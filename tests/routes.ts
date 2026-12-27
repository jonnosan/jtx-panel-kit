/** Two ways into a unit that the example doesn't have, whole, for the tests and the page tests/parts/routes.tsx: a firmware that goes as SysEx over the page's own
 *  MIDI connection to a unit that says nothing meanwhile, and one whose last blocks rewrite the unit's own update mode. All of it is invented. */
import type { Link } from "../src/core/link.js";
import { sha256 } from "../src/files/bytes.js";
import type { Images, Route } from "../src/install/installer.js";
import { sendBlocks, sendTimed, type Stream } from "../src/install/send.js";
import { type Wire, WireError } from "../src/install/wire.js";

export const PARTS = 6;
const image = async (seed: number) => { const bytes = Uint8Array.from({ length: PARTS }, (_, i) => (i * 5 + seed) & 127); return { bytes, sum: await sha256(bytes) }; };
/** any file will do: what is made from it is ours */
export const images = async (): Promise<Images> => ({ on: await image(1), off: await image(2) });
/** One message of the firmware. The sixth completes it: only then does the unit write. */
export const message = (n: number, b: number) => Uint8Array.of(0xf0, 0x7d, 0x55, n, b, 0xf7);

export interface Unit {
  /** what stands between two messages, ms */
  waitMs?: number;
  /** ms it writes after the last one */
  lastMs?: number;
}
/** SysEx, a given time apart, over the connection that the page has anyway. */
export const sysexRoute = (link: () => Link, { waitMs = 5, lastMs = 20 }: Unit = {}, more: Partial<Route<Stream>> = {}): Route<Stream> => ({
  name: "sysex-unit", midi: true, silent: true,
  blocks: () => PARTS, mostBytes: 1 << 16, images, pretendImages: images,
  // it writes once it has everything: until then nothing has changed, and from then on its power must stay on
  firstWritten: PARTS - 1, keepOnFrom: () => PARTS - 1,
  cant: () => null,
  open: async () => link().stream(),
  pretend: (_way, pull) => { let n = 0; return { send: () => void n++, lost: () => (pull && n > PARTS / 2 ? "The pretend cable was pulled." : null) }; },
  greet: async () => null, // it can't be asked
  send: (to, { bytes, sum }, watch) => sendTimed(to, bytes, { allowed: [sum], messages: (b) => Array.from(b, (x, n) => message(n, x)), waitMs: (n) => (n < PARTS - 1 ? waitMs : lastMs), firstWritten: Infinity, keepOnAtEnd: true }, watch),
  close: () => undefined,
  again: "Switch it on with both arrow keys held.",
  ...more,
});

/** Blocks with answers. The unit stops answering at block `dieAt`; from block `keepOnFrom` on it rewrites its update mode. */
export const lastPartRoute = (o: { dieAt?: () => number; blockMs?: number; keepOnFrom?: number } = {}, more: Partial<Route<Wire>> = {}): Route<Wire> => {
  const { dieAt = () => Infinity, blockMs = 1, keepOnFrom = PARTS - 1 } = o;
  const wire = (at: number): Wire => { let n = -1; return { send: async () => { if (n >= at) throw new WireError("closed"); }, receive: async () => (await new Promise((r) => setTimeout(r, blockMs)), n++ >= at ? null : Uint8Array.of(1)), close: async () => undefined }; };
  return {
    name: "last-part-unit", blocks: () => PARTS, mostBytes: 1 << 16, images, pretendImages: images, firstWritten: 0, keepOnFrom, cant: () => null,
    open: async () => wire(dieAt()), pretend: (_way, pull) => wire(pull ? PARTS - 1 : Infinity), greet: async () => null,
    send: (w, { bytes, sum }, watch) => sendBlocks(w, bytes, { allowed: [sum], ready: async () => null, start: Uint8Array.of(0xaa), startMs: 50, blocks: PARTS, block: (b, n) => [b.slice(n, n + 1)], blockMs: () => 50, refusal: () => null, silent: "The unit stopped answering.", firstWritten: 0, keepOnFrom, pauseMs: 0 }, watch),
    close: (w) => w.close(), again: "Switch it on with SHIFT held.", ...more,
  };
};
