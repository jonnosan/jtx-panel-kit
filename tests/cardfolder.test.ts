/** The card in the computer, as a folder: src/install/cardfolder.ts; written for the Pyramid's page, on a made-up folder that can fail at every touch. */
import { describe, expect, it } from "vitest";
import { type CardRules, putInFolder as put } from "../src/install/cardfolder.js";
import { Err, FakeFolder as Folder } from "../src/testing/fakefolder.js";

const bytes = (n: number, k: number) => Uint8Array.from({ length: n }, (_, i) => (i * k + k) & 255);
const OURS = bytes(900, 7), STOCK = bytes(800, 3), OTHER = bytes(700, 11);
const files = [{ name: "PyraOs.bin", bytes: OURS }, { name: "PyraOs-stock.bin", bytes: STOCK }] as const;
const RULES: CardRules = { live: "PyraOs.bin", largest: 4_000_000, inside: /^(PYRA_.*|BACKUP|SYX)$/i, ours: /^PyraOs/i, room: "2 MB" };
type F = Parameters<typeof put>;
const putInFolder = (d: F[0], f: F[1], keep: string, sure?: boolean) => put(d, f, keep, RULES, sure);
const same = (a: Uint8Array | undefined, b: Uint8Array) => !!a && Buffer.from(a).equals(Buffer.from(b));

describe("the files on a card in this computer", () => {
  it("a formatted card: PyraOs.bin first, then Squarp's; what a computer leaves on a card doesn't count", async () => {
    const d = new Folder("NO NAME", { ".Spotlight-V100": OTHER, "System Volume Information": OTHER });
    expect(await putInFolder(d, files, "PyraOs-old.bin")).toEqual({ is: "done", text: "PyraOs.bin and PyraOs-stock.bin are on NO NAME, and read back right. If you formatted the card, copy your own files back now, all but the PyraOs.bin in your copy. Then eject it before you pull it out: only then is all of it on the card." });
    expect(d.order).toEqual(["PyraOs.bin", "PyraOs-stock.bin"]);
    expect([same(d.get("PyraOs.bin"), OURS), same(d.get("PyraOs-stock.bin"), STOCK), d.on.size]).toEqual([true, true, 4]);
    // again: nothing is written twice
    d.order = [];
    expect((await putInFolder(d, files, "PyraOs-old.bin")).is).toBe("done");
    expect(d.order).toEqual([]);
  });
  it("Squarp's file there as PYRAOS.BIN: it is kept as PyraOs-stock.bin before ours takes its place", async () => {
    const d = new Folder("CARD", { "PYRAOS.BIN": STOCK, PYRA_SONG: OTHER });
    const r = await putInFolder(d, files, "PyraOs-old.bin", true);
    expect(r).toEqual({ is: "done", text: "PyraOs.bin and PyraOs-stock.bin are on CARD, and read back right. Now eject it before you pull it out: only then is all of it on the card." }); // nothing to copy back
    expect([d.order, same(d.get("PyraOs.bin"), OURS), same(d.get("PyraOs-stock.bin"), STOCK)]).toEqual([["PyraOs-stock.bin", "PyraOs.bin"], true, true]);
  });
  it("something else under any of the names is kept, and never written over", async () => {
    const d = new Folder("CARD", { "PyraOs.bin": OTHER, "PyraOs-stock.bin": bytes(5, 1), "PyraOs-old.bin": bytes(6, 1) });
    const r = await putInFolder(d, files, "PyraOs-old.bin", true);
    expect(r).toMatchObject({ is: "done", text: expect.stringContaining("PyraOs.bin and PyraOs-stock2.bin are on CARD, and read back right. The PyraOs.bin that was there is kept as PyraOs-old2.bin.") });
    expect([same(d.get("PyraOs-old2.bin"), OTHER), d.get("PyraOs-stock.bin")!.length, d.get("PyraOs-old.bin")!.length, same(d.get("PyraOs-stock2.bin"), STOCK)]).toEqual([true, 5, 6, true]);
  });
  it("what may be a folder on the computer, a copy of the card or an empty one: asks, and writes nothing; a folder on the card is refused", async () => {
    for (const [at, say] of [[{ "PyraOs.bin": STOCK, PYRA_A: OTHER, PYRA_B: OTHER, "x.txt": OTHER }, /Is my copy the card itself, and not .* copy.*In it: PyraOs\.bin, PYRA_A, PYRA_B and 1 more/], [{}, /It is empty/]] as const) {
      const d = new Folder("my copy", at);
      expect(await putInFolder(d, files, "x.bin")).toMatchObject({ is: "ask", text: expect.stringMatching(say) });
      expect(d.order).toEqual([]);
      expect((await putInFolder(d, files, "x.bin", true)).is).toBe("done");
    }
    for (const n of ["PYRA_SONG", "BACKUP", "SYX"]) {
      const f = new Folder(n, { "core.pyr": OTHER });
      expect([(await putInFolder(f, files, "x.bin", true)).is, f.order]).toEqual(["bad", []]);
    }
  });
  it("a card that is gone for one moment: its PyraOs.bin isn't taken for missing", async () => {
    const d = new Folder("CARD", { "PyraOs.bin": OTHER }), get = d.getFileHandle.bind(d);
    let once = true;
    d.getFileHandle = async (n: string, o?: { create?: boolean }) => {
      if (once) throw ((once = false), new Err("NotFoundError"));
      return get(n, o);
    };
    expect([(await putInFolder(d, files, "PyraOs-old.bin", true)).is, d.order]).toEqual(["bad", []]);
    expect((await putInFolder(d, files, "PyraOs-old.bin", true)).is).toBe("done");
    expect(same(d.get("PyraOs-old.bin"), OTHER)).toBe(true);
  });
  it("the card pulled at any moment: said, nothing lost, never a half PyraOs.bin called good; choosing it again ends it", async () => {
    for (const start of [{}, { "PyraOs.bin": STOCK }, { "PyraOs.bin": OTHER, "PyraOs-stock.bin": STOCK }] as Record<string, Uint8Array>[]) {
      const whole = new Folder("CARD", { ...start });
      await putInFolder(whole, files, "PyraOs-old.bin", true);
      for (let n = 0; n < whole.touches; n++) for (const why of ["NotFoundError", "NotAllowedError", "QuotaExceededError"]) {
        const d = new Folder("CARD", { ...start });
        d.fail = n;
        d.why = why;
        const r = await putInFolder(d, files, "PyraOs-old.bin", true), what = `${Object.keys(start)} ${n} ${why}: ${r.text}`;
        expect(r.is, what).toBe("bad");
        const was = start["PyraOs.bin"];
        if (was) expect([...d.on.values()].some((b) => same(b, was)), what).toBe(true);
        d.fail = -1;
        expect((await putInFolder(d, files, "PyraOs-old.bin", true)).is, what).toBe("done");
        expect(same(d.get("PyraOs.bin"), OURS) && [...d.on.values()].some((b) => same(b, STOCK)), what).toBe(true);
        if (was) expect([...d.on.values()].some((b) => same(b, was)), what).toBe(true);
        expect([...d.on.keys()].sort(), what).toEqual([...whole.on.keys()].sort()); // and nothing left lying about
      }
    }
  });
  it("a file that doesn't read back right is not called good", async () => {
    const d = new Folder();
    d.spoil = "PyraOs.bin";
    expect(await putInFolder(d, files, "x.bin", true)).toMatchObject({ is: "bad", text: expect.stringContaining("PyraOs.bin went onto the card damaged") });
  });
  it("damaged on the way: it says so, warns of the card, and the next time writes it anew instead of keeping it as the owner's", async () => {
    for (const spoil of ["PyraOs.bin", "PyraOs-stock.bin"]) {
      const d = new Folder("CARD", { "PyraOs.bin": OTHER });
      d.spoil = spoil;
      const r = await putInFolder(d, files, "PyraOs-old.bin", true);
      expect([r.is, r.text.includes(`${spoil} went onto the card damaged`), r.text.includes("Don't put the card in the unit")]).toEqual(["bad", true, spoil === "PyraOs.bin"]);
      expect(r.is === "bad" && !!r.damaged).toBe(spoil === "PyraOs.bin"); // only the file that the unit takes
      d.spoil = "";
      expect((await putInFolder(d, files, "PyraOs-old.bin", true)).is).toBe("done");
      expect([[...d.on.keys()].sort(), same(d.get("PyraOs.bin"), OURS), same(d.get("PyraOs-stock.bin"), STOCK), same(d.get("PyraOs-old.bin"), OTHER)]).toEqual([["PyraOs-old.bin", "PyraOs-stock.bin", "PyraOs.bin"], true, true, true]);
    }
  });
  it("a card that took nothing still has the old file whole: not called damaged", async () => {
    const d = new Folder("CARD", { "PyraOs.bin": OTHER }), get = d.getFileHandle.bind(d);
    d.getFileHandle = async (n: string, o?: { create?: boolean }) => {
      const h = await get(n, o);
      return n === "PyraOs.bin" && o?.create ? { ...h, getFile: h.getFile.bind(h), createWritable: async () => ({ write: async () => undefined, close: async () => undefined, abort: async () => undefined }) } : h;
    };
    const r = await putInFolder(d, files, "PyraOs-old.bin", true);
    expect(r).toMatchObject({ is: "bad", text: expect.stringContaining("the one from before is still on it, whole") });
    expect([r.is === "bad" && !!r.damaged, same(d.get("PyraOs.bin"), OTHER)]).toEqual([false, true]);
  });
  it("a card that changed since it was looked at keeps its file", async () => {
    const d = new Folder("CARD", { "PyraOs.bin": STOCK }), get = d.getFileHandle.bind(d);
    d.getFileHandle = async (n, o) => (n === "PyraOs-stock.bin" && o?.create && d.on.set("PyraOs.bin", OTHER), get(n, o));
    expect([(await putInFolder(d, files, "PyraOs-old.bin", true)).is, same(d.get("PyraOs.bin"), OTHER)]).toEqual(["bad", true]);
  });
  it("names in the device's data that would lead one file over another are refused", async () => {
    for (const keep of ["PyraOs.bin", "PYRAOS.BIN"]) {
      const d = new Folder("CARD", { "PyraOs.bin": OTHER });
      expect([(await putInFolder(d, files, keep, true)).is, d.order]).toEqual(["bad", []]);
    }
  });
});
