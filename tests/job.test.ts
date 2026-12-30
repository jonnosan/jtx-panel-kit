import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BUSY_TAB, SendJob, type JobOptions } from "../src/install/job.js";
import type { Outcome, Watch } from "../src/install/send.js";

const store = new Map<string, string>();
const marked = () => Number(store.has("box:half-written"));
const was = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
beforeEach(() => {
  store.clear();
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) } });
});
afterEach(() => void (was ? Object.defineProperty(globalThis, "localStorage", was) : delete (globalThis as { localStorage?: unknown }).localStorage));

const awake = { on: 0, start: async () => void awake.on++, stop: () => void awake.on-- };
const make = (o: Partial<JobOptions> = {}) => new SendJob({ name: "box", blocks: 10, firstWritten: 3, tell: () => undefined, awake, locks: null, ...o });
const bad = (confirmed: number, o = {}): Outcome => ({ is: "failed", confirmed, written: confirmed >= 3, stopped: false, why: "it broke", ...o });
/** Goes to `n` blocks, then ends as told. */
const upTo = (n: number, end: Outcome, seen?: (k: number) => void) => async (w: Watch) => {
  for (let k = 1; k <= n; k++) (w.progress?.(k, 10), seen?.(k));
  return end;
};

describe("one firmware on its way", () => {
  it("a whole one leaves nothing behind", async () => {
    const j = make();
    await j.run(upTo(10, { is: "done" }));
    expect([j.state, j.hurt, store.size, awake.on]).toEqual([{ is: "done" }, false, 0, 0]);
  });
  it("the mark is there before the block that may erase goes out, and a reload finds it", async () => {
    const j = make(), marks: number[] = [];
    await j.run(upTo(5, bad(5), () => marks.push(marked())));
    expect(marks).toEqual([0, 0, 1, 1, 1]); // three confirmed: the fourth, block 3, is next
    expect([j.hurt, j.unhurt, make().hurt]).toEqual([true, false, true]);
    const next = make();
    await next.run(upTo(10, { is: "done" }));
    expect([next.hurt, make().hurt]).toEqual([false, false]);
  });
  it("broken before anything was written: nothing is said that isn't so, and an earlier break still stands", async () => {
    const j = make();
    await j.run(upTo(2, bad(2)));
    expect([j.hurt, j.unhurt, store.size]).toEqual([false, true, 0]);
    await j.run(upTo(4, bad(4)));
    await j.run(upTo(1, bad(1)));
    expect([j.hurt, j.unhurt, make().hurt]).toEqual([true, false, true]);
  });
  it("a unit that writes only at the end is marked only for the last block; stopped before it, nothing was written", async () => {
    const j = make({ firstWritten: Infinity }), marks: number[] = [];
    await j.run(upTo(9, bad(9, { written: false, stopped: true }), () => marks.push(marked())));
    expect([marks.lastIndexOf(0), marks.at(-1), j.hurt, store.size]).toEqual([7, 1, false, 0]);
  });
  it("the demo unit's troubles aren't the real one's, nor the other way round", async () => {
    const j = make();
    j.use(false);
    await j.run(upTo(6, bad(6)));
    expect([j.hurt, store.size]).toEqual([true, 0]);
    j.use(true);
    expect(j.hurt).toBe(false);
    await j.run(upTo(6, bad(6)));
    j.use(false);
    expect(j.hurt).toBe(false);
    j.use(true);
    expect(j.hurt).toBe(true);
  });
  it("power that must stay on: nothing else begins until the owner says what it shows", async () => {
    for (const well of [true, false]) {
      const j = make();
      await j.run(upTo(9, bad(9, { keepOn: true })));
      expect(j.held).toBe(true);
      let ran = false;
      await j.run(async () => ((ran = true), { is: "done" }));
      j.reset();
      expect([ran, j.held]).toEqual([false, true]);
      j.release(well);
      expect([j.held, j.hurt, make().hurt, j.state.is]).toEqual([false, !well, !well, well ? "done" : "failed"]);
    }
  });
  it("a fault of the page's own is taken for the worst: written, and near the end the power stays on", async () => {
    const j = make(), boom = (n: number) => async (w: Watch) => { for (let k = 1; k <= n; k++) w.progress?.(k, 10); throw new Error("oops"); };
    await j.run(boom(3), 9);
    expect(j.state).toMatchObject({ is: "failed", written: true, why: expect.stringContaining("oops") });
    expect([j.held, j.hurt, awake.on]).toEqual([false, true, 0]);
    await j.run(boom(9), 9);
    expect(j.held).toBe(true);
  });
  it("stopping is asked twice", async () => {
    const j = make();
    let go: () => void = () => undefined;
    const run = j.run(async (w) => { await new Promise<void>((r) => (go = r)); return w.signal?.aborted ? bad(0, { stopped: true }) : { is: "done" }; });
    j.stop(null);
    expect(j.stopping).toBe(true);
    j.stop(false);
    expect(j.stopping).toBe(false);
    j.stop(null), j.stop(true);
    await new Promise((r) => setTimeout(r, 0));
    go();
    await run;
    expect(j.state).toMatchObject({ is: "failed", stopped: true });
  });
  it("a unit that answers nothing: done isn't known until it is asked", async () => {
    const j = make({ firstWritten: Infinity, silent: true });
    await j.run(upTo(10, { is: "done" }));
    expect([j.state.is, j.unasked, j.hurt, make({ silent: true }).unasked]).toEqual(["done", true, false, true]);
    expect([await j.runs(), j.unasked]).toEqual([true, false]);
  });
  it("a browser that keeps nothing: it is remembered as long as the page is open, also through the demo", async () => {
    Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: () => null, setItem: () => { throw new Error("off"); }, removeItem: () => undefined } });
    const j = make();
    await j.run(upTo(5, bad(5)));
    j.use(false);
    expect(j.hurt).toBe(false);
    j.use(true);
    expect(j.hurt).toBe(true);
  });
  it("closed during the last part: the next page still says to leave the power on, until its owner answers", async () => {
    const j = make();
    void j.run(async (w) => { for (let k = 1; k <= 9; k++) w.progress?.(k, 10); return new Promise<Outcome>(() => undefined); }, 9);
    await Promise.resolve();
    let shown = 0;
    const next = make({ restored: () => shown++ });
    await next.ready;
    expect([next.held, next.broke, shown]).toEqual([true, false, 1]);
    next.release(false);
    expect([next.held, next.broke]).toEqual([false, true]);
  });
  it("broken before the last part, or a fault before anything was sent, leaves only what is true", async () => {
    const j = make();
    await j.run(async () => { throw new Error("oops"); }, 9);
    expect([j.state, j.hurt]).toEqual([expect.objectContaining({ written: false }), false]);
  });

  /** The browser's locks, for several "tabs" at once. */
  const tabs = () => {
    let held = false, asked = 0;
    const wait: (() => void)[] = [];
    return {
      get asked() { return asked; },
      shared: false,
      query: async function () { asked++; return { held: [...(held ? [{ name: "box:send", mode: "exclusive" }] : []), ...(this.shared ? [{ name: "box:send", mode: "shared" }] : [])] }; },
      request: async (_n: string, o: { ifAvailable?: boolean }, fn: (l: unknown) => Promise<unknown>) => {
        if (held && o.ifAvailable) return fn(null);
        while (held) await new Promise<void>((r) => wait.push(r));
        held = true;
        try { return await fn({}); } finally { held = false; wait.splice(0).forEach((w) => w()); }
      },
    };
  };
  const settle = () => new Promise((r) => setTimeout(r, 5));
  /** the other tabs look again every second */
  const second = () => new Promise((r) => setTimeout(r, 1100));
  const sending = (j: SendJob, blocks: number, keepOnFrom?: number) => {
    let end: (o: Outcome) => void = () => undefined;
    const run = j.run(async (w) => { for (let k = 1; k <= blocks; k++) w.progress?.(k, 10); return new Promise<Outcome>((r) => (end = r)); }, keepOnFrom);
    return { run, end: (o: Outcome) => end(o) };
  };
  it("a short question goes out only while no other tab is sending, and keeps them out meanwhile", async () => {
    const locks = tabs(), a = make({ locks }), b = make({ locks });
    let asked = 0;
    expect(await b.alone(async () => ++asked)).toEqual({ said: 1 });
    const s = sending(a, 5);
    await settle();
    expect([await b.alone(async () => ++asked), asked]).toEqual([null, 1]);
    s.end({ is: "done" });
    await s.run;
    let answer = () => {};
    const asking = b.alone(() => new Promise<void>((r) => (answer = r)));
    await a.run(async () => ({ is: "done" }));
    expect(a.state).toMatchObject({ is: "failed", refused: "tab", written: false });
    answer();
    await asking;
    await expect(b.alone(async () => { throw new Error("oops"); })).rejects.toThrow("oops");
    expect(await b.alone(async () => ++asked)).toEqual({ said: 2 }); // it let go all the same
  });
  it("a browser that can't say whether another tab sends: known until it can, or its owner says that none does; beginning again or practising doesn't end it", async () => {
    const locks = tabs(), real = locks.request, j = make({ locks }), broken = async () => { throw new Error("no locks"); };
    let ran = 0;
    locks.request = broken;
    expect([await j.alone(async () => ++ran), j.unsure, j.elsewhere]).toEqual([null, true, false]);
    locks.request = real;
    expect([await j.alone(async () => ++ran), j.unsure]).toEqual([{ said: 1 }, false]);
    locks.request = broken;
    await j.run(async () => (ran++, { is: "done" }));
    expect([ran, j.unsure, j.state]).toEqual([1, true, expect.objectContaining({ refused: "browser", written: false })]);
    j.reset();
    expect(j.unsure).toBe(true);
    j.use(false);
    await j.alone(async () => 0);
    await j.run(async () => (ran++, { is: "done" }));
    expect([ran, j.unsure]).toEqual([2, true]); // the pretend unit asks nobody, and says nothing of the real one
    j.use(true);
    await j.run(async () => (ran++, { is: "done" }));
    j.sure();
    expect([ran, j.unsure, j.state]).toEqual([2, false, { is: "none" }]);
  });
  it("it couldn't say, and then another tab is seen sending: that is said instead, and is over when that one ends", async () => {
    const locks = tabs(), real = locks.request, b = make({ locks });
    await settle();
    locks.request = async () => { throw new Error("no locks"); };
    await b.alone(async () => 0);
    expect([b.unsure, b.elsewhere]).toEqual([true, false]);
    locks.request = real;
    const a = make({ locks });
    let end = () => undefined as void;
    const going = a.run(() => new Promise((r) => (end = () => r({ is: "done" }))));
    await b.alone(async () => 0); // makes it look; in a page the other tab's news does
    await vi.waitFor(() => expect([b.unsure, b.elsewhere]).toEqual([false, true]), 3000);
    end();
    await going;
    await vi.waitFor(() => expect([b.unsure, b.elsewhere]).toEqual([false, false]), 3000);
  });
  it("while one tab sends, another sends nothing, doesn't call it broken, and can't clear the mark", async () => {
    const locks = tabs(), a = make({ locks }), s = sending(a, 5);
    await settle();
    const b = make({ locks });
    await b.ready;
    expect([b.elsewhere, b.hurt, b.broke]).toEqual([true, true, false]);
    let ran = false;
    await b.run(async () => ((ran = true), { is: "done" }));
    expect([ran, b.state]).toEqual([false, { is: "failed", confirmed: 0, written: false, stopped: false, refused: "tab", why: BUSY_TAB }]);
    b.reset();
    expect([await b.runs(), marked()]).toEqual([false, 1]);
    s.end(bad(5));
    await s.run;
    await second();
    expect([a.broke, b.elsewhere, b.broke]).toEqual([true, false, true]);
  });
  it("as long as the power must stay on, the other tabs wait", async () => {
    const locks = tabs(), a = make({ locks }), s = sending(a, 9, 9);
    await settle();
    s.end(bad(9, { keepOn: true }));
    await s.run;
    const b = make({ locks });
    await b.ready;
    expect([a.held, b.elsewhere]).toEqual([true, true]);
    a.release(true);
    await second();
    expect([b.elsewhere, b.broke, store.size]).toEqual([false, false, 0]);
  });
  it("a retry is told to tabs that knew of the broken attempt already", async () => {
    const heard: string[] = [], ls = globalThis.localStorage as unknown as { setItem(k: string, v: string): void }, set = ls.setItem;
    ls.setItem = (k, v) => ((store.get(k) !== v && heard.push(k)), set(k, v)); // the browser tells other tabs only of a value that changed
    const j = make({ locks: tabs() });
    await j.run(upTo(5, bad(5)));
    heard.length = 0;
    await j.run(upTo(5, bad(5)));
    expect(heard).toEqual(["box:sending"]);
  });
  it("a tab that shows an outcome of its own still takes over the power warning of one that died", async () => {
    const b = make();
    await b.ready;
    await b.run(upTo(10, { is: "done" }));
    store.set("box:half-written", "last");
    b.use(true); // looks again
    await settle();
    expect([b.held, b.broke, b.state]).toEqual([true, false, expect.objectContaining({ cutOff: true })]);
    b.release("starts");
    expect([b.state, b.hurt, store.size]).toEqual([{ is: "none" }, false, 0]);
  });
  it("another tab's shared lock is nobody sending, and looking doesn't spin", async () => {
    const locks = tabs();
    locks.shared = true;
    const j = make({ locks });
    await second();
    expect([j.elsewhere, locks.asked]).toEqual([false, 1]);
    const a = make({ locks }), s = sending(a, 5);
    await settle();
    const before = locks.asked, b = make({ locks });
    await second();
    expect(b.elsewhere).toBe(true);
    expect(locks.asked - before).toBeLessThanOrEqual(3);
    for (let i = 0; i < 20; i++) b.use(true); // looks each time
    await settle();
    const now = locks.asked;
    await second();
    expect(locks.asked - now).toBeLessThanOrEqual(2);
    s.end(bad(5));
    await s.run;
  });
  it("an attempt that broke in another tab since still stands when this one's ends before writing", async () => {
    const a = make(), b = make();
    await a.run(upTo(5, bad(5)));
    await b.run(upTo(1, bad(1, { stopped: true })));
    expect([b.hurt, store.size]).toEqual([true, 1]);
  });
  it("locks that fail: nothing is sent, and it says so; a stop asked for meanwhile counts", async () => {
    const j = make({ locks: { request: async () => { throw new Error("not now"); } } });
    let ran = false;
    await j.run(async () => ((ran = true), { is: "done" }));
    expect([ran, j.running, j.state]).toEqual([false, false, expect.objectContaining({ is: "failed", written: false, why: expect.stringContaining("Nothing was sent") })]);
    let grant: () => void = () => undefined;
    const slow = make({ locks: { request: async (_n, _o, fn) => (await new Promise<void>((r) => (grant = r)), fn({})) } });
    const run = slow.run(async (w) => (w.signal?.aborted ? bad(0, { stopped: true }) : { is: "done" }));
    slow.stop(true);
    grant();
    await run;
    expect(slow.state).toMatchObject({ stopped: true });
  });
});
