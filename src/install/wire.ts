/** A connection to a unit's update mode that is no MIDI port: whole transfers out and in, one at a time. The real one is USB (or
 *  HID), the other a demo unit. The device's data says which unit to look for and which endpoint to use; which messages may go over
 *  it is the device's code, and no page offers a way to send anything else. */
import type { Direction } from "../core/port.js";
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

/** Asks the owner to pick the unit (only on a click). null: nothing was picked. */
export async function openUsb(usb: UsbLike, unit: UsbUnit): Promise<Wire | null> {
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
  return usbWire(d, unit);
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
