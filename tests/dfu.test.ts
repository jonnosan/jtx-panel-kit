import { describe, expect, it } from "vitest";
import { type DfuBrowser, openDfu, readTwice, sectors } from "../src/install/dfu.js";
import { FakeChip, FLASH_NAME } from "../src/testing/fakechip.js";

const FLASH = 0x08000000;
const noise = (n: number, seed: number) => Uint8Array.from({ length: n }, () => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) >>> 24);
const same = (a: Uint8Array, b: Uint8Array) => Buffer.compare(a, b) === 0;

describe("an STM32 in its update mode", () => {
  it("its sectors, only if they can be read, erased and written", () => {
    expect(sectors(FLASH_NAME).map((s) => s.size / 1024)).toEqual([16, 16, 16, 16, 64, 128, 128, 128, 128, 128, 128, 128]);
    for (const n of ["@Option Bytes  /0x1FFFC000/01*016 e", "@Internal Flash  /0x08000000/04*016Ka", ""]) expect(sectors(n)).toEqual([]);
  });
  it("reads any stretch, erases by sector, writes and reads back", async () => {
    const c = new FakeChip(noise(300_001, 1)), d = c.dfu(), data = noise(5001, 2);
    expect(same(await d.read(FLASH + 5, 5001), c.flash.subarray(5, 5006))).toBe(true);
    await d.erase(FLASH + 0x8000);
    await d.write(FLASH + 0x8000, data);
    expect(same(await d.read(FLASH + 0x8000, data.length), data)).toBe(true);
    expect(c.erased).toEqual([FLASH + 0x8000]);
  });
  it("unplugged at any request it fails, and never says that it is done", async () => {
    const data = noise(5000, 3), job = async (c: FakeChip) => {
      const d = c.dfu();
      await d.erase(FLASH + 0x8000);
      await d.write(FLASH + 0x8000, data);
    };
    const whole = new FakeChip(new Uint8Array(1));
    whole.left = 1e6;
    await job(whole);
    for (let left = 0; left < 1e6 - whole.left; left++) {
      const c = new FakeChip(new Uint8Array(1));
      c.left = left;
      await expect(job(c), `${left}`).rejects.toThrow();
      c.left = Infinity;
      await job(c); // from wherever it was left, again from the start
      expect(same(c.flash.subarray(0x8000, 0x8000 + data.length), data)).toBe(true);
    }
  });
  it("read twice: a byte that came wrong once is noticed", async () => {
    const c = new FakeChip(noise(300_001, 4)), seen: number[] = [];
    expect(same((await readTwice(c.dfu(), FLASH, 300_000, (n) => seen.push(n))) ?? new Uint8Array(0), c.flash.subarray(0, 300_000))).toBe(true);
    expect(seen.at(-1)).toBe(600_000);
    c.flip = 70_000;
    expect(await readTwice(c.dfu(), FLASH, 300_000)).toBeNull();
  });
  it("opens only a chip's own flash, and closes what is something else", async () => {
    const did: string[] = [], c = new FakeChip(noise(100, 5));
    const usb = (name: string | null): DfuBrowser => ({ requestDevice: async (o) => {
      expect(o.filters).toEqual([{ vendorId: 0x0483, productId: 0xdf11 }]);
      if (name === null) throw Object.assign(new Error("none"), { name: "NotFoundError" });
      return { configuration: { interfaces: [{ interfaceNumber: 0, alternates: [{ alternateSetting: 1, interfaceClass: 0xfe, interfaceSubclass: 1, interfaceName: name }] }] },
        open: async () => void did.push("open"), close: async () => void did.push("close"), selectConfiguration: async () => undefined, claimInterface: async () => void did.push("claim"), selectAlternateInterface: async () => undefined,
        controlTransferOut: (s, d) => c.controlTransferOut(s, d), controlTransferIn: (s, n) => (s.requestType === "standard" ? Promise.resolve({ status: "stall" }) : c.controlTransferIn(s, n)) };
    } });
    const words = { none: "Nothing was chosen.", other: "Something else." };
    const o = await openDfu(usb(FLASH_NAME), words);
    expect([o.sectors.length, same(await o.chip.read(FLASH, 100), c.flash.subarray(0, 100)), did]).toEqual([12, true, ["open", "claim"]]);
    did.length = 0;
    await expect(openDfu(usb("@Option Bytes  /0x1FFFC000/01*016 e"), words)).rejects.toThrow("Something else.");
    expect(did).toEqual(["open", "close"]);
    await expect(openDfu(usb(null), words)).rejects.toThrow("Nothing was chosen.");
  });
  it("one job at a time, no request after it was closed, and only where the chip has flash", async () => {
    const c = new FakeChip(noise(300_001, 6)), slow = () => new Promise((r) => setTimeout(r, 1)), a = c.dfu(slow), b = c.dfu(slow);
    const first = a.erase(FLASH + 0x8000);
    await expect(b.erase(FLASH + 0xc000)).rejects.toThrow("busy with another job");
    await first;
    for (const at of [FLASH + 7, 0x100000000 + FLASH, NaN, 0]) await expect(a.erase(at)).rejects.toThrow("nothing was erased");
    await expect(a.write(FLASH + 0x100000 - 10, noise(20, 1))).rejects.toThrow("nothing was written");
    expect(c.erased).toEqual([FLASH + 0x8000]);
    const going = a.write(FLASH + 0x8000, noise(9000, 2));
    a.end();
    await expect(going).rejects.toThrow("closed");
    await b.erase(FLASH + 0x8000); // the other can go on
  });
  it("a chip still erasing for a page that is gone is waited for", async () => {
    const c = new FakeChip(noise(100, 7)), setup = (request: number, value = 0) => ({ requestType: "class" as const, recipient: "interface" as const, request, value, index: 0 });
    await c.controlTransferOut(setup(1), Uint8Array.of(0x41, 0, 0x80, 0, 8));
    await c.controlTransferIn(setup(3), 6); // busy now
    expect((await c.dfu().read(FLASH, 10)).length).toBe(10);
  });
});
