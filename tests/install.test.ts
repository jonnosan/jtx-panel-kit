import { describe, expect, it } from "vitest";
import { sha256, toHex } from "../src/files/bytes.js";
import { build, type Recipe } from "../src/install/recipe.js";
import { type BlockPlan, sendBlocks, sendTimed, type Stream, type TimedPlan } from "../src/install/send.js";
import { openUsb, type UsbDeviceLike, type UsbUnit, usbWire, type Wire, WireError } from "../src/install/wire.js";

const BLOCK = 4, BLOCKS = 6;
const image = Uint8Array.from({ length: BLOCK * BLOCKS }, (_, i) => i * 7);
const OK = 1, NO = 9;

/** A unit that takes blocks. `fault` at a transfer number: what goes wrong there. */
function unit(fault: { at?: number; is?: "silent" | "refuse" | "break" } = {}) {
  const got: number[][] = [];
  let answers = 0, waiting = 0, shut = false;
  const wire: Wire = {
    async send(b) {
      if (shut) throw new WireError("closed");
      if (fault.is === "break" && got.length === fault.at) throw new WireError("The USB connection broke off.");
      got.push(Array.from(b));
      if (b[0] === 0xaa || b[0] === 0xee) waiting++;
    },
    async receive() {
      if (shut) throw new WireError("closed");
      const n = answers++;
      waiting--;
      if (fault.at === n && fault.is === "silent") return (shut = true), null;
      return Uint8Array.of(fault.at === n && fault.is === "refuse" ? NO : OK);
    },
    async close() {
      shut = true;
    },
  };
  return { wire, got, get waiting() { return waiting; } };
}
const plan = async (o: Partial<BlockPlan> = {}): Promise<BlockPlan> => ({
  allowed: [await sha256(image)], ready: async () => null, start: Uint8Array.of(0xaa), startMs: 10, blocks: BLOCKS,
  block: (i, n) => [i.slice(n * BLOCK, (n + 1) * BLOCK), Uint8Array.of(0xee, n)], blockMs: () => 10,
  refusal: (a) => (a[0] === OK ? null : "The unit refused."), silent: "The unit stopped answering.", firstWritten: 2, pauseMs: 0, ...o,
});

describe("blocks with answers", () => {
  it("sends every block once, in order, and says how far it is", async () => {
    const u = unit(), seen: number[] = [];
    expect(await sendBlocks(u.wire, image, await plan(), { progress: (n) => seen.push(n) })).toEqual({ is: "done" });
    expect(seen).toEqual([1, 2, 3, 4, 5, 6]);
    expect(u.got.length).toBe(1 + 2 * BLOCKS);
    expect(u.got.filter((_, i) => i % 2 === 1).flat()).toEqual(Array.from(image));
  });
  it("an image that isn't allowed, or a unit that isn't ready, gets nothing", async () => {
    const u = unit(), bad = image.slice();
    bad[3] = 1;
    expect(await sendBlocks(u.wire, bad, await plan())).toMatchObject({ is: "failed", written: false, why: expect.stringContaining("Nothing was sent") });
    expect(await sendBlocks(u.wire, image, await plan({ ready: async () => "It has another version." }))).toMatchObject({ written: false, why: "It has another version." });
    expect(u.got).toEqual([]);
  });
  it("what is checked is what is sent, also if the caller's image changes meanwhile", async () => {
    const u = unit(), mine = image.slice();
    const p = sendBlocks(u.wire, mine, await plan({ ready: async () => (mine.fill(0), null) }));
    expect(await p).toEqual({ is: "done" });
    expect(u.got.filter((_, i) => i % 2 === 1).flat()).toEqual(Array.from(image));
  });
  for (const is of ["silent", "refuse"] as const)
    it(`${is} at any answer ends it: nothing more goes out, and it says whether the unit may have written`, async () => {
      for (let at = 0; at <= BLOCKS; at++) {
        const u = unit({ at, is }), r = await sendBlocks(u.wire, image, await plan({ keepOnFrom: BLOCKS - 1 }));
        expect(u.got.length).toBe(1 + 2 * at);
        expect(r).toMatchObject({ is: "failed", confirmed: Math.max(0, at - 1), written: at > 2, stopped: false });
        expect((r as { keepOn?: boolean }).keepOn).toBe(at === BLOCKS ? true : undefined);
      }
    });
  it("a connection that breaks inside a block counts that block as begun", async () => {
    for (let at = 0; at < 1 + 2 * BLOCKS; at++) {
      const u = unit({ at, is: "break" });
      const begun = at === 0 ? 0 : Math.ceil(at / 2);
      expect(await sendBlocks(u.wire, image, await plan())).toMatchObject({ is: "failed", written: begun > 2, why: "The USB connection broke off." });
      expect(u.got.length).toBe(at);
    }
  });
  it("stop takes effect between blocks, never inside one", async () => {
    const u = unit(), c = new AbortController();
    const r = await sendBlocks(u.wire, image, await plan(), { signal: c.signal, progress: (n) => n === 4 && c.abort() });
    expect(r).toMatchObject({ is: "failed", stopped: true, confirmed: 4, written: true });
    expect([u.got.length, u.waiting]).toEqual([1 + 2 * 4, 0]);
  });
  it("a fault of the page's own isn't passed off as the unit's", async () => {
    await expect(sendBlocks(unit().wire, image, await plan({ refusal: () => { throw new TypeError("oops"); } }))).rejects.toThrow("oops");
  });
});

describe("timed messages", () => {
  const to = (send: (m: Uint8Array) => void, lost: () => string | null = () => null): Stream => ({ send: (m) => void send(m), lost });
  const timed = async (o: Partial<TimedPlan> = {}): Promise<TimedPlan> => ({
    allowed: [await sha256(image)], messages: (i) => Array.from({ length: BLOCKS }, (_, n) => i.slice(n * BLOCK, (n + 1) * BLOCK)), waitMs: () => 0, firstWritten: Infinity, ...o,
  });
  it("sends all of them, each wait after its message, also after the last", async () => {
    const at: number[] = [], left: number[] = [], t0 = performance.now();
    expect(await sendTimed(to(() => void at.push(performance.now() - t0)), image, await timed({ waitMs: (n) => (n === 1 ? 60 : 5) }), { left: (ms) => left.push(ms) })).toEqual({ is: "done" });
    expect(at.length).toBe(BLOCKS);
    expect((at[2] ?? 0) - (at[1] ?? 0)).toBeGreaterThanOrEqual(58);
    expect(left).toEqual([80, 20, 15, 10, 5, 0]);
    expect(performance.now() - t0).toBeGreaterThanOrEqual(80);
  });
  it("a unit that writes only once it has everything: stopped part-way, nothing was written", async () => {
    const c = new AbortController(), got: number[] = [];
    const r = await sendTimed(to((m) => { got.push(m[0] ?? 0); if (got.length === 3) c.abort(); }), image, await timed(), { signal: c.signal });
    expect([got.length, r]).toEqual([3, { is: "failed", confirmed: 3, written: false, stopped: true, why: "Stopped." }]);
  });
  it("a port that fails on the last message may have completed the file; one that writes as it goes may have written", async () => {
    const failAt = (k: number) => { let n = 0; return () => { if (++n === k) throw new Error("gone"); }; };
    expect(await sendTimed(to(failAt(BLOCKS)), image, await timed())).toMatchObject({ written: true });
    expect(await sendTimed(to(failAt(3)), image, await timed())).toMatchObject({ written: false });
    expect(await sendTimed(to(failAt(3)), image, await timed({ firstWritten: 1 }))).toMatchObject({ written: true });
    expect(await sendTimed(to(failAt(1)), image, await timed({ firstWritten: 1 }))).toMatchObject({ written: false });
  });
  it("another image isn't sent", async () => {
    let n = 0;
    expect(await sendTimed(to(() => n++), new Uint8Array(4), await timed())).toMatchObject({ is: "failed", written: false });
    expect(n).toBe(0);
  });
});

describe("a stream over a port that goes", () => {
  const timed = async (o: Partial<TimedPlan> = {}): Promise<TimedPlan> => ({ allowed: [await sha256(image)], messages: (i) => Array.from({ length: BLOCKS }, (_, n) => i.slice(n * BLOCK, (n + 1) * BLOCK)), waitMs: () => 1, firstWritten: Infinity, ...o });
  it("gone, also for a moment, ends it there: never done with a part missing", async () => {
    for (let at = 1; at <= BLOCKS; at++) {
      let n = 0;
      const r = await sendTimed({ send: () => void n++, lost: () => (n >= at ? "The MIDI port went away for a moment." : null) }, image, await timed({ keepOnAtEnd: true }));
      expect([n, r]).toEqual([at, { is: "failed", confirmed: at, written: at === BLOCKS, stopped: false, why: "The MIDI port went away for a moment.", ...(at === BLOCKS ? { keepOn: true } : {}) }]);
    }
  });
});

describe("recipe", () => {
  const recipe = async (at: number, now: string): Promise<Recipe> => {
    const out = image.slice();
    out.set(Uint8Array.from(now.match(/../g) ?? [], (h) => parseInt(h, 16)), at);
    return { version: "x", stock: await sha256(image), result: await sha256(out), edits: [{ at, what: "test", was: { at, length: now.length / 2, sha256: await sha256(image.slice(at, at + now.length / 2)) }, now }] };
  };
  const rules = { length: image.length, keep: [[0, 8]] as const };
  it("makes ours from the maker's, and leaves the maker's as it was", async () => {
    const before = toHex(image), out = await build(image, await recipe(8, "aabb"), rules);
    expect([toHex(out.slice(8, 10)), toHex(image)]).toEqual(["aabb", before]);
  });
  it("refuses another file, a protected place, one that sticks out, a wrong original and a wrong result", async () => {
    const good = await recipe(8, "aabb");
    await expect(build(image.map((x) => x ^ 1), good, rules)).rejects.toThrow("nothing was made");
    for (const [at, now] of [[6, "aabbcc"], [0, "aa"], [7, "aa"], [23, "aabb"]] as const) {
      const r = await recipe(8, now);
      await expect(build(image, { ...r, edits: [{ ...r.edits[0]!, at }] }, rules)).rejects.toThrow("nothing was made");
    }
    await expect(build(image, { ...good, edits: [{ ...good.edits[0]!, was: { at: 9, length: 2, sha256: good.edits[0]!.was!.sha256 } }] }, rules)).rejects.toThrow("nothing was made");
    await expect(build(image, { ...good, result: good.stock }, rules)).rejects.toThrow("nothing was made");
  });
});

describe("a recipe that makes the image longer", () => {
  const rules = { length: image.length, keep: [[0, 8]] as const };
  const was = async (at: number, length: number) => ({ at, length, sha256: await sha256(image.slice(at, at + length)) });
  const longer = async (): Promise<Recipe> => {
    const out = new Uint8Array(40).fill(0xff);
    out.set(image);
    out.set([1, 2], 10);
    out.set([3], 26);
    out.set([4, 5], 30);
    out.set(image.slice(12, 16), 32);
    out.set([6, 7, 8, 9], 36);
    return { version: "x", stock: await sha256(image), result: await sha256(out), length: 40, edits: [{ at: 10, now: "0102" }, { at: 26, now: "03" }], append: { padTo: 30, pieces: ["0405", { from: 12, length: 4, was: await was(12, 4) }, "06070809"] } };
  };
  it("fills with FF, edits beyond the maker's end, and copies pieces of the maker's own", async () => {
    const out = await build(image, await longer(), rules);
    expect([out.length, toHex(out.slice(24))]).toEqual([40, "ffff03ffffff0405" + toHex(image.slice(12, 16)) + "06070809"]);
  });
  it("a check may cover less than our bytes, as the KP3+'s recipe has it: the sums of the whole decide", async () => {
    const r = await longer();
    expect((await build(image, { ...r, edits: [{ ...r.edits[0]!, was: await was(8, 3) }, r.edits[1]!] }, rules)).length).toBe(40);
    await expect(build(image, { ...r, edits: [{ ...r.edits[0]!, was: { ...(await was(8, 3)), sha256: "00" } }, r.edits[1]!] }, rules)).rejects.toThrow("nothing was made");
  });
  it("refuses what doesn't fit, lies outside what was checked, or leaves a gap at the end", async () => {
    const r = await longer(), no = (x: Partial<Recipe>) => expect(build(image, { ...r, ...x }, rules)).rejects.toThrow("nothing was made");
    await no({ length: 39 });
    await no({ length: 20 });
    await no({ append: { ...r.append!, padTo: 29 } });
    await no({ append: { ...r.append!, padTo: 20 } });
    await no({ append: { padTo: 30, pieces: ["0405", { from: 13, length: 4, was: await was(12, 4) }, "06070809"] } });
    await no({ append: { padTo: 30, pieces: ["0405", { from: 12, length: 4, was: { ...(await was(12, 4)), sha256: "00" } }, "06070809"] } });
    await no({ edits: [...r.edits, { at: 4, now: "09" }] });
  });
});

describe("USB wire", () => {
  const spec: UsbUnit = { vendorId: 1, productId: 2, interface: 0, endpoint: 2, packet: 64, sendMs: 20, words: { other: "Another unit.", taken: "It is in use." } };
  const device = (o: Partial<UsbDeviceLike> = {}) => {
    const did: string[] = [];
    const d: UsbDeviceLike = {
      vendorId: 1, productId: 2, configuration: null,
      open: async () => void did.push("open"), close: async () => void did.push("close"),
      selectConfiguration: async (n) => void did.push(`config ${n}`), claimInterface: async (n) => void did.push(`claim ${n}`),
      transferOut: async (_e, b) => ({ status: "ok", bytesWritten: b.length }), transferIn: async () => ({ status: "ok", data: new DataView(Uint8Array.of(5).buffer) }), ...o,
    };
    return { d, did };
  };
  it("opens the unit it was told to look for, and no other", async () => {
    const { d, did } = device();
    const w = await openUsb({ requestDevice: async () => d }, spec);
    expect(did).toEqual(["open", "config 1", "claim 0"]);
    expect(Array.from((await w?.receive(10)) ?? [])).toEqual([5]);
    await expect(openUsb({ requestDevice: async () => device({ productId: 3 }).d }, spec)).rejects.toThrow("Another unit.");
    expect(await openUsb({ requestDevice: async () => { throw Object.assign(new Error("none"), { name: "NotFoundError" }); } }, spec)).toBeNull();
    const busy = device({ claimInterface: async () => { throw new Error("busy"); } });
    await expect(openUsb({ requestDevice: async () => busy.d }, spec)).rejects.toThrow("It is in use. (busy)");
    expect(busy.did.at(-1)).toBe("close");
  });
  it("a missed answer closes it, so that a late one can't be taken for the next", async () => {
    const { d, did } = device({ transferIn: () => new Promise(() => undefined) });
    const w = usbWire(d, spec);
    expect(await w.receive(5)).toBeNull();
    expect(did).toEqual(["close"]);
    await expect(w.send(Uint8Array.of(1))).rejects.toThrow("closed");
  });
  it("a transfer that hangs, comes back short or damaged is a fault", async () => {
    await expect(usbWire(device({ transferOut: () => new Promise(() => undefined) }).d, spec).send(Uint8Array.of(1))).rejects.toThrow("stopped taking");
    await expect(usbWire(device({ transferOut: async () => ({ status: "ok", bytesWritten: 0 }) }).d, spec).send(Uint8Array.of(1))).rejects.toThrow("didn't take all");
    await expect(usbWire(device({ transferIn: async () => ({ status: "babble" }) }).d, spec).receive(5)).rejects.toThrow("damaged");
  });
});
