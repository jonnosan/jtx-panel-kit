/** The STM32's own update mode (DfuSe, ST's application note AN3156) over WebUSB: read, erase, write. What may be
 *  written where is the device's code to say. Never asks to remove read protection: that erases the chip. Written from the
 *  note; `webdfu` (devanlai, ISC) showed that a browser can do it. */
import { same } from "../files/bytes.js";
import { sleep } from "../core/timer.js"; // keeps time in a hidden tab, where setTimeout slows to one a second

/** every STM32 in its update mode: the device's code must look at the chip's sectors and at what is in it before it writes */
export const DFU_FILTER = { vendorId: 0x0483, productId: 0xdf11 };
const DNLOAD = 1, UPLOAD = 2, GETSTATUS = 3, CLRSTATUS = 4, ABORT = 6;
const IDLE = 2, DNBUSY = 4, DNLOAD_IDLE = 5, UPLOAD_IDLE = 9, ERROR = 10;
export class DfuError extends Error {
  override name = "DfuError";
  /** @param status what the chip gave as the reason, if it was asked (ST's note: 0x0b, a vendor's own; read protection is one) */
  constructor(message: string, readonly status?: number) {
    super(message);
  }
}
/** A chip is asked one thing at a time, by one job: the address and the block that goes there are two requests. */
const taken = new WeakSet<object>();
/** The longest one command may take: a sector of 128 KB is erased in a few seconds. */
const LONGEST_MS = 60_000;
export interface Setup { requestType: "standard" | "class" | "vendor"; recipient: "device" | "interface" | "endpoint" | "other"; request: number; value: number; index: number }

/** The part of a USBDevice this needs. */
export interface DfuUsb {
  controlTransferOut(setup: Setup, data?: BufferSource): Promise<{ status?: string; bytesWritten: number }>;
  controlTransferIn(setup: Setup, length: number): Promise<{ status?: string; data?: DataView }>;
}
export interface Sector { at: number; size: number }
/** "@Internal Flash  /0x08000000/04*016Kg,01*064Kg,07*128Kg" as sectors that can be read, erased and written. */
export function sectors(name: string): Sector[] {
  const m = /^@.*?\/0x([0-9a-f]+)\/(.+)$/i.exec(name.trim());
  if (!m) return [];
  let at = parseInt(m[1]!, 16);
  const out: Sector[] = [];
  for (const part of m[2]!.split(",")) {
    const q = /^(\d+)\*(\d+)([ KM])([a-g])$/i.exec(part.trim());
    if (!q || q[4]!.toLowerCase() !== "g") return []; // g: readable, erasable and writable
    const size = Number(q[2]) * { " ": 1, K: 1024, M: 1048576 }[q[3]!.toUpperCase() as " " | "K" | "M"]!;
    for (let i = 0; i < Number(q[1]); i++, at += size) out.push({ at, size });
  }
  return out;
}

export class Dfu {
  constructor(private readonly usb: DfuUsb, private readonly iface: number, readonly block = 2048, private readonly rest: (ms: number) => Promise<unknown> = (ms) => sleep(ms), /** where it may erase and write; left out: anywhere */ private readonly sectors: readonly Sector[] | null = null) {}
  private gone = false;
  /** No request more from this one, whatever it was doing. */
  end() {
    this.gone = true;
  }
  private async alone<T>(job: () => Promise<T>): Promise<T> {
    if (taken.has(this.usb)) throw new DfuError("the unit is busy with another job");
    taken.add(this.usb);
    try {
      return await job();
    } finally {
      taken.delete(this.usb);
    }
  }
  private open() {
    if (this.gone) throw new DfuError("the connection was closed");
  }
  private setup(request: number, value: number): Setup {
    return { requestType: "class", recipient: "interface", request, value, index: this.iface };
  }
  private async out(request: number, value = 0, data?: Uint8Array) {
    this.open();
    const r = await this.usb.controlTransferOut(this.setup(request, value), data as BufferSource | undefined);
    if (r.status !== "ok" || r.bytesWritten !== (data?.length ?? 0)) throw new DfuError(`the unit didn't take request ${request} (${r.status})`);
  }
  private async status() {
    this.open();
    const r = await this.usb.controlTransferIn(this.setup(GETSTATUS, 0), 6);
    if (r.status !== "ok" || r.data?.byteLength !== 6) throw new DfuError("no status from the unit");
    const d = r.data;
    return { status: d.getUint8(0), wait: d.getUint8(1) | (d.getUint8(2) << 8) | (d.getUint8(3) << 16), state: d.getUint8(4) };
  }
  /** To the idle state, from wherever an earlier job left it. */
  private async ready() {
    const t0 = performance.now();
    for (let i = 0; i < 4; i++) {
      const s = await this.status();
      if (s.state === IDLE) return;
      if (s.state === DNBUSY && performance.now() - t0 < LONGEST_MS) {
        await this.rest(Math.min(Math.max(s.wait, 10), 1000)); // still at what a page before this one asked for
        i--;
        continue;
      }
      await this.out(s.state === ERROR ? CLRSTATUS : ABORT);
    }
    throw new DfuError("the unit doesn't come to rest");
  }
  /** After a command or a block: the first status starts it, then wait until it is done. */
  private async finish(what: string) {
    const t0 = performance.now();
    let s = await this.status();
    while (s.state === DNBUSY && performance.now() - t0 < LONGEST_MS) {
      await this.rest(Math.min(Math.max(s.wait, 1), 5000));
      s = await this.status();
    }
    if (s.state !== DNLOAD_IDLE || s.status) {
      await this.out(CLRSTATUS).catch(() => undefined);
      throw new DfuError(`${what} failed (status ${s.status}, state ${s.state})`, s.status);
    }
  }
  private async command(op: number, at: number, what: string) {
    await this.out(DNLOAD, 0, Uint8Array.from([op, at & 255, (at >>> 8) & 255, (at >>> 16) & 255, at >>> 24]));
    await this.finish(what);
  }
  read(at: number, size: number, tell: (done: number) => void = () => undefined): Promise<Uint8Array> {
    return this.alone(() => this.reads(at, size, tell));
  }
  private async reads(at: number, size: number, tell: (done: number) => void): Promise<Uint8Array> {
    await this.ready();
    await this.command(0x21, at, "setting the address");
    await this.ready();
    const out = new Uint8Array(size);
    // whole blocks always: the note can be read as if a shorter one were counted by its own length
    for (let done = 0, n = 2; done < size; n++) {
      const want = Math.min(this.block, size - done);
      this.open();
      const r = await this.usb.controlTransferIn(this.setup(UPLOAD, n), this.block);
      if (r.status !== "ok" || r.data?.byteLength !== this.block) {
        const why = await this.status().catch(() => null);
        throw new DfuError(`reading stopped at ${done} of ${size} bytes${why?.status ? ` (status ${why.status})` : ""}`, why?.status);
      }
      out.set(new Uint8Array(r.data.buffer, r.data.byteOffset, want), done);
      tell((done += want));
    }
    const s = await this.status();
    if (s.state !== UPLOAD_IDLE && s.state !== IDLE) throw new DfuError("reading didn't end as it should");
    await this.ready();
    return out;
  }
  /** The sector that begins at `at`. */
  erase(at: number): Promise<void> {
    return this.alone(async () => {
      if (this.sectors && !this.sectors.some((s) => s.at === at)) throw new DfuError(`no sector begins at 0x${at.toString(16)}: nothing was erased`);
      await this.ready();
      await this.command(0x41, at, `erasing 0x${at.toString(16)}`);
    });
  }
  /** Into erased flash. */
  write(at: number, data: Uint8Array, tell: (done: number) => void = () => undefined): Promise<void> {
    return this.alone(() => this.writes(at, data, tell));
  }
  private async writes(at: number, data: Uint8Array, tell: (done: number) => void) {
    const all = this.sectors, last = all?.[all.length - 1];
    if (all && (!last || !(at >= (all[0]?.at ?? 0) && at + data.length <= last.at + last.size))) throw new DfuError("that doesn't lie in the chip's flash: nothing was written");
    await this.ready();
    for (let done = 0; done < data.length; ) { // the address before every block, as dfu-util does: a short last one can't go astray
      const part = data.subarray(done, done + this.block);
      await this.command(0x21, at + done, "setting the address");
      await this.out(DNLOAD, 2, part.slice());
      await this.finish(`writing at 0x${(at + done).toString(16)}`);
      tell((done += part.length));
    }
    await this.ready();
  }
}

/** All of a stretch, read twice: a backup that can be trusted. Null: the two differ. */
export async function readTwice(chip: Pick<Dfu, "read">, at: number, size: number, tell: (done: number, of: number) => void = () => undefined): Promise<Uint8Array | null> {
  const a = await chip.read(at, size, (n) => tell(n, 2 * size)), b = await chip.read(at, size, (n) => tell(size + n, 2 * size));
  return same(a, b) ? a : null;
}

export interface Opened { chip: Dfu; sectors: Sector[]; close(): Promise<void> }
interface DfuDevice extends DfuUsb {
  configuration: { interfaces: { interfaceNumber: number; alternates: { alternateSetting: number; interfaceClass: number; interfaceSubclass: number; interfaceName?: string | null | undefined }[] }[] } | null | undefined;
  open(): Promise<void>;
  close(): Promise<void>;
  selectConfiguration(n: number): Promise<void>;
  claimInterface(n: number): Promise<void>;
  selectAlternateInterface(i: number, a: number): Promise<void>;
}
export interface DfuBrowser { requestDevice(o: { filters: { vendorId: number; productId: number }[] }): Promise<DfuDevice> }

/** A string of the device, asked for directly: some systems leave the browser without the interfaces' names. */
async function names(d: DfuDevice): Promise<Map<string, string>> {
  const get = async (type: number, index: number, lang: number, n: number) => {
    const r = await d.controlTransferIn({ requestType: "standard", recipient: "device", request: 6, value: (type << 8) | index, index: lang }, n);
    if (r.status !== "ok" || !r.data) throw new DfuError("the unit doesn't say what it is");
    return new Uint8Array(r.data.buffer, r.data.byteOffset, r.data.byteLength);
  };
  const c = await get(2, 0, 0, 1024), out = new Map<string, string>();
  for (let i = 0; i + 1 < c.length && c[i]! > 1; i += c[i]!)
    if (c[i + 1] === 4 && c[i + 8]) {
      const s = await get(3, c[i + 8]!, 0x409, 255);
      out.set(`${c[i + 2]}.${c[i + 3]}`, String.fromCharCode(...Array.from({ length: (s[0]! - 2) >> 1 }, (_, k) => s[2 + 2 * k]! | (s[3 + 2 * k]! << 8))));
    }
  return out;
}
/** Finds and opens a chip's flash in update mode, through the browser's own chooser (only on a click). `words`: nothing was chosen; it is something else. */
export async function openDfu(usb: DfuBrowser, words: { none: string; other: string }): Promise<Opened> {
  const d = await usb.requestDevice({ filters: [DFU_FILTER] }).catch((e: unknown) => {
    throw e instanceof Error && e.name === "NotFoundError" ? new DfuError(words.none) : e;
  });
  await d.open();
  try {
    if (!d.configuration) await d.selectConfiguration(1);
    const asked = await names(d).catch(() => new Map<string, string>());
    for (const i of d.configuration?.interfaces ?? [])
      for (const a of i.alternates) {
        if (a.interfaceClass !== 0xfe || a.interfaceSubclass !== 1) continue;
        const name = asked.get(`${i.interfaceNumber}.${a.alternateSetting}`) ?? a.interfaceName ?? "";
        if (!/^@Internal Flash/.test(name)) continue;
        await d.claimInterface(i.interfaceNumber);
        await d.selectAlternateInterface(i.interfaceNumber, a.alternateSetting);
        const all = sectors(name), chip = new Dfu(d, i.interfaceNumber, undefined, undefined, all);
        return { chip, sectors: all, close: () => (chip.end(), d.close().catch(() => undefined)) };
      }
    throw new DfuError(words.other);
  } catch (e) {
    await d.close().catch(() => undefined);
    throw e;
  }
}
