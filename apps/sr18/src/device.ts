/** What the page may do with an SR-18 on our V2.07 firmware, as SysEx: the monitor (ping, peek, poke, call) behind
 *  `F0 00 00 0E 2D 08`, and the panel through our RAM writer. Port of sr18-librarian `src/write/panel.ts` and `stub.ts`, which
 *  are ports of jtx-remote `sr18_writer.py`; the bytes on the wire are theirs.
 *
 *  - The screen is one 24-byte peek of its buffer, printable ASCII kept, anything else a space. The run flag is a 1-byte peek.
 *  - A key: the writer's parameters (op 8 "call", the firmware's key broadcast, key-down or key-up, the key's code) poked, then
 *    the writer called. The writer is poked into RAM first (14 pokes) and checked by peeking its first 16 bytes after any
 *    silence: calling a writer that is not there (the unit was switched off and on) crashes the unit.
 *  - Every poke goes through the kit's free-memory guard (rule Q10): only the SDRAM gap of the data file. */
import { freeList, type FreeArea } from "../../../src/core/memory.js";
import { Monitor, type Reply, type Request } from "../../../src/core/monitor.js";
import type { Port } from "../../../src/core/port.js";
import type { Exchange } from "../../../src/core/session.js";
import { keyRules } from "../../../src/core/keys.js";
import type { Key, PanelData } from "../../../src/view/types.js";
import panelJson from "./panel.json";

export const panel = panelJson as unknown as PanelData & { free: { from: string; to: string; proof: string }[] };
export const RULES = keyRules(panel.rules);
export const FREE: FreeArea[] = freeList(panel.free);
export const HEADER = [0xf0, 0x00, 0x00, 0x0e, 0x2d, 0x08] as const;
/** the most data bytes in one peek or poke */
export const MAX = 48;
export const monitor = new Monitor(HEADER, MAX, FREE);
export const AT = {
  screen: 0x0042eb30, screenLength: 24, running: 0x0042ee54,
  writer: 0x001fd000, params: 0x001fd400,
  broadcast: 0xffa09a8c, keyDown: 0x200000, keyUp: 0x200001,
} as const;
/** the writer's op that calls a firmware routine */
export const OP_CALL = 8;
/** a key's call can take long: the writer's own time-out for it (jtx-remote) */
export const KEY_MS = 5000;
/** the answer on a USB cable comes in a few ms; a DIN cable takes far longer (T1), so the time-out is a second */
export const TIMEOUT_MS = 1000;

const hex = (s: string) => Uint8Array.from(s.match(/../g) ?? [], (b) => parseInt(b, 16));
/** FLASHWRITE (v1), 656 bytes: our Blackfin code (jtx-remote, MIT), not Alesis code. Its op 8 calls a firmware routine. */
export const WRITER = hex(
  "00e80000e3050de100d44de11f002ca06da000e1000040e1002028501832040c1c18086004083a18106004081418186004085c1820600408" +
  "8c1828600408921830600408a31838600408c01840600408c818cf209100cd20370000e3e40020e1aa0000e3cc0020e1550000e3d20020e1" +
  "800000e3c40020e1aa0000e3c00020e1550000e3c6008061189700e3e40000e3ea0000e3d4004700ac20370000e3c30020e1aa0000e3ab00" +
  "20e1550000e3b1002861189700e3cf00eea00630f867189700e3c900a9ac53321630020c051808941096fa67fb2f4861189700e3bc0000e3" +
  "c20000e3ac00470084206ca0a9aceea00561060c7e1800e1000040e1002020501832370000e38f0020e1aa0000e3770020e1550000e37d00" +
  "2861189700e39b007860189700e3970053328260020c051808941096fa67fb2f4861189700e38b0000e3910000e37b0047002c51ae53d22f" +
  "a9aceea00e4e060c4c1818940896fe67fb2fa9aceea00e4e00e1051540e10000060c0818099482c6288410500850fe67f82fa30501e80000" +
  "10006ca0aea0eda082c60d8f0d4f4d4e050c2b1806300c3002e1000142e1000009e1ee0049e10100a66f6100666c00e1000140e100000451" +
  "070c02108651fd67e82fa8a069a0eaa009e1ccfe49e10000a66f6100666c092069aca8a0e9a00260a66f6100666cca2f0060a30501e80000" +
  "1000670108e1aa0a48e10020009700e3260027011000670108e1540548e10020009700e31c002701100008e1080748e1c0ff0860009708e1" +
  "140048e1c0ff0091100008e1040748e1c0ff0860009708e1140048e1c0ff0091100003e1000443e10000fb67030cfe13100001e1ffff41e1" +
  "1000189508e1140048e1c0ff03911a9523e1400018549a5410080518f967010c0218f02f10000000",
);

/** Four little-endian 32-bit words. */
export const u32s = (...vs: number[]) => Uint8Array.from(vs.flatMap((v) => [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255]));
export const keys = panel.controls.filter((c): c is Key => c.kind === "key");
export const keyByCode = new Map(keys.map((k) => [k.code, k]));
export const keyName = (code: number) => {
  const k = keyByCode.get(code);
  return k ? (k.name ?? k.label.replace("\n", " ")) : `key ${code}`;
};

/** Throws unless `code` is one of the panel's keys and not refused: checked again here, below the kit's own checks. */
export function checkKey(code: number) {
  if (!keyByCode.has(code)) throw new RangeError(`key code ${code} is not one of the panel's 48 keys; refused`);
  const no = RULES.refused.get(code);
  if (no) throw new RangeError(`${keyName(code)}: ${no}; refused`);
}

export interface PingInfo {
  version: number;
  signature: number;
}
export const ping = {
  message: monitor.encode({ op: "ping" }),
  match: (m: Uint8Array): PingInfo | undefined => {
    const r = monitor.decodeReply(m);
    return r?.op === "ping" && r.info.length >= 2 ? { version: r.info[0] ?? 0, signature: r.info[1] ?? 0 } : undefined;
  },
};

async function ask<O extends Reply["op"]>(x: Exchange, r: Request & { op: O }, ms?: number): Promise<Extract<Reply, { op: O }>> {
  const want = r.op === "ping" ? 0 : r.op === "peek" ? 1 : r.op === "poke" ? 2 : 3;
  const a = await x(monitor.encode(r), (m) => {
    const d = monitor.decodeReply(m);
    if (!d) return undefined;
    if (d.op === "refused") return d.command === want ? d : undefined; // a refusal of another op is a late one
    return d.op === r.op && (!("address" in d) || ("address" in r && d.address === r.address)) ? d : undefined;
  }, ms);
  if (a.op === "refused") throw new Error("The unit's monitor refused that");
  return a as Extract<Reply, { op: O }>;
}

/** The screen buffer as text: printable ASCII kept, anything else a space. */
export const screenText = (raw: ArrayLike<number>) => Array.from(raw, (c) => (c >= 32 && c < 127 ? String.fromCharCode(c) : " ")).join("");
export const readScreen = async (x: Exchange) => screenText((await ask(x, { op: "peek", address: AT.screen, length: AT.screenLength })).data);
export const readRunning = async (x: Exchange) => (await ask(x, { op: "peek", address: AT.running, length: 1 })).data[0] !== 0;

/** Pokes one stretch, MAX bytes at a time, each checked by the unit's sum. */
async function poke(x: Exchange, address: number, data: Uint8Array) {
  for (let i = 0; i < data.length; i += MAX) {
    const part = data.subarray(i, i + MAX);
    const r = await ask(x, { op: "poke", address: address + i, data: part });
    if (r.sum !== (part.reduce((a, b) => a + b, 0) & 127)) throw new Error("The unit's sum of a poke was wrong: its bytes were not stored");
  }
}

/** The writer in the unit's RAM: loaded once, checked again after any silence. */
export class Writer {
  /** null: not known (a new connection, or after a silence) */
  loaded: boolean | null = null;
  async there(x: Exchange) {
    const got = (await ask(x, { op: "peek", address: AT.writer, length: 16 })).data;
    return got.every((b, i) => b === WRITER[i]);
  }
  async ensure(x: Exchange) {
    if (this.loaded) return;
    if (this.loaded === null && (await this.there(x))) return void (this.loaded = true);
    await poke(x, AT.writer, WRITER);
    this.loaded = true;
  }
  /** One half of a key press: its key-down or its key-up. */
  async key(x: Exchange, code: number, down: boolean) {
    checkKey(code);
    await this.ensure(x);
    await poke(x, AT.params, u32s(OP_CALL, AT.broadcast, down ? AT.keyDown : AT.keyUp, code));
    await ask(x, { op: "call", address: AT.writer, args: [] }, KEY_MS);
  }
  /** The tab is closing: a key's up, both messages sent at once, no replies waited for. Only once the writer is loaded. */
  upAtOnce(port: Port, code: number) {
    checkKey(code);
    if (!this.loaded) return false;
    port.send(monitor.encode({ op: "poke", address: AT.params, data: u32s(OP_CALL, AT.broadcast, AT.keyUp, code) }));
    port.send(monitor.encode({ op: "call", address: AT.writer, args: [] }));
    return true;
  }
}
