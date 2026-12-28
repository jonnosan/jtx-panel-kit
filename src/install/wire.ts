/** A connection to a unit's update mode that is no MIDI port: whole transfers out and in, one at a time. The real one is USB (or
 *  HID), the other a demo unit. The device's data says which unit to look for and which endpoint to use; which messages may go over
 *  it is the device's code, and no page offers a way to send anything else. */
import type { Direction } from "../core/port.js";
import type { Line } from "../core/line.js";
import { later } from "../core/timer.js";

export interface Wire {
  /** One transfer out. Rejects when it didn't all go. */
  send(bytes: Uint8Array): Promise<void>;
  /** One transfer in, or null when nothing came in time. After a null the wire is closed: a late answer would be taken for the
   *  next one's. */
  receive(ms: number): Promise<Uint8Array | null>;
  close(): Promise<void>;
}
/** The connection failed; its message is for the owner. */
export class WireError extends Error {
  override name = "WireError";
}
export const tapWire = (w: Wire, see: (dir: Direction, m: Uint8Array) => void): Wire => ({
  async send(b) {
    see("out", b);
    await w.send(b);
  },
  async receive(ms) {
    const m = await w.receive(ms);
    if (m) see("in", m);
    return m;
  },
  close: () => w.close(),
});

/** A Line (the page's own MIDI connection, `link.line()`) as a wire for `sendBlocks`. `mine`: the messages that are answers to an update; whatever else the unit
 *  sends meanwhile (a clock, a meter) is passed over. A message counts as sent once the browser has it, so the time an answer may take (`blockMs`) must hold
 *  the block's own time on the cable too: 0.32 ms a byte over DIN. */
export function lineWire(line: Line, mine: (m: Uint8Array) => boolean): Wire {
  const said = (e: unknown) => new WireError((e as Error).message);
  return {
    async send(b) {
      try {
        line.send(b);
      } catch (e) {
        throw said(e);
      }
    },
    async receive(ms) {
      for (const end = performance.now() + ms; ; ) {
        const got = await line.receive(end - performance.now()).catch((e: unknown) => { throw said(e); });
        if (!got) return line.close(), null;
        if (mine(got.m)) return got.m;
      }
    },
    close: async () => line.close(),
  };
}

/** The part of WebUSB used here, so that tests can drive it. */
export interface UsbDeviceLike {
  readonly vendorId: number;
  readonly productId: number;
  readonly configuration: unknown;
  open(): Promise<void>;
  close(): Promise<void>;
  selectConfiguration(n: number): Promise<void>;
  claimInterface(n: number): Promise<void>;
  transferOut(endpoint: number, data: Uint8Array<ArrayBuffer>): Promise<{ status?: string; bytesWritten: number }>;
  transferIn(endpoint: number, length: number): Promise<{ status?: string; data?: DataView }>;
}
export interface UsbLike {
  requestDevice(o: { filters: { vendorId: number; productId: number }[] }): Promise<UsbDeviceLike>;
  addEventListener?(type: "disconnect", fn: (e: { device: unknown }) => void): void;
  removeEventListener?(type: "disconnect", fn: (e: { device: unknown }) => void): void;
}
export interface UsbUnit {
  vendorId: number;
  productId: number;
  interface: number;
  endpoint: number;
  /** bytes asked for in one transfer in */
  packet: number;
  /** a transfer out that takes longer has failed: some units stop taking them without a word */
  sendMs: number;
  words: { /** another device was chosen */ other: string; /** it is there, but can't be opened */ taken: string };
}
export const usbOf = (nav: unknown = globalThis.navigator): UsbLike | null => (nav as { usb?: UsbLike } | undefined)?.usb ?? null;

/** `p`, or null after `ms`; the time is kept in a hidden tab too. */
function within<T>(p: Promise<T>, ms: number): Promise<T | null> {
  return new Promise((ok, no) => {
    const cancel = later(() => ok(null), ms);
    p.then((v) => (cancel(), ok(v)), (e: unknown) => (cancel(), no(e)));
  });
}

/** Asks the owner to pick the unit (only on a click). null: nothing was picked. `gone` is called when it is unplugged or switched off, until the
 *  wire is closed. */
export async function openUsb(usb: UsbLike, unit: UsbUnit, gone?: () => void): Promise<Wire | null> {
  let d: UsbDeviceLike;
  try {
    d = await usb.requestDevice({ filters: [{ vendorId: unit.vendorId, productId: unit.productId }] });
  } catch (e) {
    if ((e as Error).name === "NotFoundError") return null;
    throw new WireError(`The browser refused USB: ${(e as Error).message}`);
  }
  if (d.vendorId !== unit.vendorId || d.productId !== unit.productId) throw new WireError(unit.words.other);
  try {
    await d.open();
    if (!d.configuration) await d.selectConfiguration(1);
    await d.claimInterface(unit.interface);
  } catch (e) {
    await d.close().catch(() => undefined);
    throw new WireError(`${unit.words.taken} (${(e as Error).message})`);
  }
  const w = usbWire(d, unit);
  if (!gone || !usb.addEventListener) return w;
  const left = (e: { device: unknown }) => void (e.device === d && gone());
  usb.addEventListener("disconnect", left);
  return { ...w, close: () => (usb.removeEventListener?.("disconnect", left), w.close()) };
}
export function usbWire(d: UsbDeviceLike, unit: Pick<UsbUnit, "endpoint" | "packet" | "sendMs">): Wire {
  let shut = false;
  const open = () => {
    if (shut) throw new WireError("The connection is closed.");
  };
  const broke = (e: Error): never => {
    throw new WireError(`The USB connection broke off. (${e.message})`);
  };
  const close = async () => {
    if (shut) return;
    shut = true;
    await d.close().catch(() => undefined);
  };
  return {
    async send(bytes) {
      open();
      const r = await within(d.transferOut(unit.endpoint, new Uint8Array(bytes)).catch(broke), unit.sendMs);
      if (!r) throw new WireError("The unit has stopped taking messages.");
      if ((r.status ?? "ok") !== "ok" || r.bytesWritten !== bytes.length) throw new WireError("The unit didn't take all of a message.");
    },
    async receive(ms) {
      open();
      const got = await within(d.transferIn(unit.endpoint, unit.packet).catch(broke), ms);
      if (!got) {
        void close(); // not waited for: a device that hangs must not hide the outcome
        return null;
      }
      if ((got.status ?? "ok") !== "ok" || !got.data) throw new WireError("An answer arrived damaged.");
      return new Uint8Array(got.data.buffer, got.data.byteOffset, got.data.byteLength).slice();
    },
    close,
  };
}

/** The part of WebHID used here. */
export interface HidDeviceLike {
  readonly vendorId: number;
  readonly productId: number;
  readonly opened: boolean;
  readonly collections: readonly { outputReports?: readonly { items?: readonly { reportSize?: number; reportCount?: number }[] }[] }[];
  open(): Promise<void>;
  close(): Promise<void>;
  sendReport(id: number, data: Uint8Array<ArrayBuffer>): Promise<void>;
  addEventListener(type: "inputreport", fn: (e: { data: DataView }) => void): void;
  removeEventListener(type: "inputreport", fn: (e: { data: DataView }) => void): void;
}
export interface HidLike {
  requestDevice(o: { filters: { vendorId: number; productId: number }[] }): Promise<HidDeviceLike[]>;
  addEventListener(type: "disconnect", fn: (e: { device: unknown }) => void): void;
  removeEventListener(type: "disconnect", fn: (e: { device: unknown }) => void): void;
}
export interface HidUnit {
  vendorId: number;
  productId: number;
  /** bytes in one report out: which of the unit's channels it is, where it has more than one */
  report: number;
  /** a report that takes longer has failed */
  sendMs: number;
  words: { other: string; taken: string };
}
/** A Wire of single reports (no report numbers). What the unit sends is kept in order until it is asked for; `waiting` says how many there
 *  are, for units whose answers carry no number: one that nobody asked for means that an answer isn't what it seems. */
export interface HidWire extends Wire {
  readonly waiting: number;
}
export const hidOf = (nav: unknown = globalThis.navigator): HidLike | null => (nav as { hid?: HidLike } | undefined)?.hid ?? null;
const reportBytes = (d: HidDeviceLike) => (d.collections[0]?.outputReports?.[0]?.items ?? []).reduce((n, i) => n + (i.reportSize ?? 0) * (i.reportCount ?? 0), 0) / 8;

/** Asks the owner to pick the unit (only on a click). null: nothing was picked. `gone` is called when it is unplugged or switched off. */
export async function openHid(hid: HidLike, unit: HidUnit, gone?: () => void): Promise<HidWire | null> {
  let all: HidDeviceLike[];
  try {
    all = await hid.requestDevice({ filters: [{ vendorId: unit.vendorId, productId: unit.productId }] });
  } catch (e) {
    throw new WireError(`The browser refused USB: ${(e as Error).message}`);
  }
  if (!all.length) return null;
  const d = all.find((x) => x.vendorId === unit.vendorId && x.productId === unit.productId && reportBytes(x) === unit.report);
  if (!d) throw new WireError(unit.words.other);
  try {
    if (!d.opened) await d.open();
  } catch (e) {
    throw new WireError(`${unit.words.taken} (${(e as Error).message})`);
  }
  return hidWire(d, hid, unit.sendMs, gone);
}
export function hidWire(d: HidDeviceLike, hid: Pick<HidLike, "addEventListener" | "removeEventListener">, sendMs: number, away?: () => void): HidWire {
  const queue: Uint8Array[] = [];
  let shut = false, gone = false, wake: (() => void) | null = null;
  const heard = (e: { data: DataView }) => {
    queue.push(new Uint8Array(e.data.buffer, e.data.byteOffset, e.data.byteLength).slice());
    wake?.();
  };
  const left = (e: { device: unknown }) => {
    if (e.device !== d) return;
    gone = true;
    wake?.();
    away?.();
  };
  d.addEventListener("inputreport", heard);
  hid.addEventListener("disconnect", left);
  const open = () => {
    if (gone) throw new WireError("The unit was unplugged or switched off.");
    if (shut) throw new WireError("The connection is closed.");
  };
  const close = async () => {
    if (shut) return;
    shut = true;
    d.removeEventListener("inputreport", heard);
    hid.removeEventListener("disconnect", left);
    wake?.();
    await d.close().catch(() => undefined);
  };
  return {
    get waiting() {
      return queue.length;
    },
    async send(bytes) {
      open();
      const went = d.sendReport(0, new Uint8Array(bytes)).then(() => true, (e: Error) => {
        open(); // gone: said in those words
        throw new WireError(`The USB connection broke off. (${e.message})`);
      });
      if (!(await within(went, sendMs))) {
        void close(); // the report may still go: nothing may follow it
        throw new WireError("The unit has stopped taking messages.");
      }
    },
    async receive(ms) {
      open();
      if (!queue.length) {
        await within(new Promise<void>((ok) => (wake = ok)), ms);
        wake = null;
        open();
      }
      const got = queue.shift();
      if (got) return got;
      void close();
      return null;
    },
    close,
  };
}
