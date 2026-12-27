/** An STM32F405's flash in update mode for the demo unit and the tests: real flash rules (erase by sector to FF, writing only clears bits), and an accident on order. */
import { Dfu, type DfuUsb, sectors, type Setup } from "../install/dfu.js";
export const FLASH_NAME = "@Internal Flash  /0x08000000/04*016Kg,01*064Kg,07*128Kg";

export class FakeChip implements DfuUsb {
  readonly flash = new Uint8Array(0x100000).fill(0xff);
  readonly sectors = sectors(FLASH_NAME);
  readonly erased: number[] = [];
  /** the unit is unplugged after this many more requests */
  left = Infinity;
  /** a byte that comes back wrong in the next reading */
  flip = -1;
  private state = 2; private status = 0; private pointer = 0x08000000; private todo: (() => void) | null = null;

  constructor(image: Uint8Array) { this.flash.set(image); }
  dfu(rest: (ms: number) => Promise<unknown> = async () => undefined) { return new Dfu(this, 0, 2048, rest, this.sectors); }
  private one() { if (this.left-- <= 0) throw new DOMException("The device was disconnected.", "NotFoundError"); }
  async controlTransferOut(s: Setup, data?: BufferSource) {
    this.one();
    const d = data ? new Uint8Array((data as Uint8Array).slice()) : new Uint8Array(0), ok = { status: "ok", bytesWritten: d.length };
    if (s.request === 6 && (this.state === 4 || this.state === 10) || s.request === 4 && this.state !== 10) { this.state = 10; this.status = 15; return { status: "stall", bytesWritten: 0 }; } // as the DFU rules have it
    if (s.request === 4 || s.request === 6) { this.state = 2; this.status = 0; return ok; }
    if (s.request !== 1 || (this.state !== 2 && this.state !== 5)) { this.state = 10; this.status = 15; return { status: "stall", bytesWritten: 0 }; }
    const at = d.length === 5 ? (d[1]! | (d[2]! << 8) | (d[3]! << 16) | (d[4]! << 24)) >>> 0 : 0;
    if (s.value === 0 && d[0] === 0x21 && d.length === 5) this.todo = () => void (this.pointer = at);
    else if (s.value === 0 && d[0] === 0x41 && d.length === 5) this.todo = () => {
      const q = this.sectors.find((x) => at >= x.at && at < x.at + x.size);
      if (!q) return void (this.status = 8);
      this.erased.push(q.at); this.flash.fill(0xff, q.at - 0x08000000, q.at - 0x08000000 + q.size);
    };
    else if (s.value >= 2) this.todo = () => {
      const to = this.pointer - 0x08000000 + (s.value - 2) * d.length; // the note, taken literally
      if (to < 0 || to + d.length > this.flash.length) return void (this.status = 8);
      d.forEach((v, i) => (this.flash[to + i]! &= v));
    };
    else this.todo = () => void (this.status = 15); // read unprotect and the rest: never asked for
    this.state = 3;
    return ok;
  }
  async controlTransferIn(s: Setup, length: number) {
    this.one();
    if (s.request === 3) {
      if (this.state === 3) { this.state = 4; this.todo?.(); this.todo = null; }
      else if (this.state === 4) this.state = this.status ? 10 : 5;
      return { status: "ok", data: new DataView(Uint8Array.from([this.status, 1, 0, 0, this.state, 0]).buffer) };
    }
    if (s.request !== 2 || s.value < 2 || (this.state !== 2 && this.state !== 9)) { this.state = 10; return { status: "stall" }; }
    this.state = 9;
    const from = this.pointer - 0x08000000 + (s.value - 2) * length, out = this.flash.slice(from, from + length);
    if (this.flip >= from && this.flip < from + length) { out[this.flip - from]! ^= 1; this.flip = -1; }
    return { status: "ok", data: new DataView(out.buffer) };
  }
}
