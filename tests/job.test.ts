import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { BUSY_TAB, SendJob, type JobOptions } from "../src/install/job.js";
import type { Outcome, Watch } from "../src/install/send.js";

const store = new Map<string, string>();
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
    await j.run(upTo(5, bad(5), (k) => marks.push(store.size)));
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
    await j.run(upTo(9, bad(9, { written: false, stopped: true }), () => marks.push(store.size)));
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
    await j.run(boom(0), 9);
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
    j.stop(null), j.stop(true), go();
    await run;
    expect(j.state).toMatchObject({ is: "failed", stopped: true });
  });
  it("one tab at a time: the second sends nothing", async () => {
    let held = false;
    const locks = { request: async (_n: string, _o: unknown, fn: (l: unknown) => Promise<unknown>) => { if (held) return fn(null); held = true; try { return await fn({}); } finally { held = false; } } };
    const a = make({ locks }), b = make({ locks });
    let go: () => void = () => undefined, ran = false;
    const run = a.run(async () => (await new Promise<void>((r) => (go = r)), { is: "done" }));
    await b.run(async () => ((ran = true), { is: "done" }));
    expect([ran, b.state]).toEqual([false, { is: "failed", confirmed: 0, written: false, stopped: false, why: BUSY_TAB }]);
    go();
    await run;
    expect(a.state.is).toBe("done");
  });
});
