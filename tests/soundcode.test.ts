/** Programs of ours for a sound chip: the loader and the tab's model, on a pretend chip (pretendchip.ts). */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { panel } from "../src/build/vite.mjs";
import type { Exchange } from "../src/core/session.js";
import { type CodeDevice, type Entry, SoundCode } from "../src/soundcode/code.js";
import { Loader, LoadFault, NOTHING, type Progress, STOCK, UNKNOWN } from "../src/soundcode/loader.js";
import type { Control } from "../src/soundcode/program.js";
import { backSteps, type Fault, keepSteps, loadSteps, ping, plugged, sameRuns, setCoef } from "./pretendchip.js";

const PROGRAM = Array.from({ length: 18 }, (_, i) => i * 7 + 1), VALUES = [[1, 5], [2, 6]] as const;
function rig(o: { ping?: boolean } = {}) {
  const p = plugged(), shown: Progress[] = [];
  const loader: Loader<Exchange> = new Loader({ job: (why, fn) => p.session.job(why, fn), ...(o.ping === false ? {} : { ping: (x: Exchange) => x(ping.message, ping.match) }), tell: () => { if (loader.now) shown.push(loader.now); } });
  return { ...p, loader, shown, load: () => loader.do("loading bells", loadSteps("bells", "Bells", PROGRAM, VALUES)) };
}

describe("the loader", () => {
  it("sends a program in pieces and switches over last, and says how far it is", async () => {
    const { chip, loader, load, shown, session } = rig();
    expect(loader.runs).toEqual(UNKNOWN);
    const job = load();
    expect([loader.now?.why, session.busy.holds("job")]).toEqual(["loading bells", "loading bells"]);
    expect(await job).toMatchObject({ is: "done", words: "", left: [] });
    expect([chip.heard, chip.plays, [...chip.coefs]]).toEqual([[1, 1, 1, 1, 1, 2, 4, 4], PROGRAM, [[1, 5], [2, 6]]]);
    expect([loader.runs, loader.now, session.busy.why]).toEqual([{ is: "ours", id: "bells", name: "Bells" }, null, null]);
    const shares = shown.map((s) => s.share);
    expect(shares).toEqual([...shares].sort((a, b) => a - b));
    expect(shown.filter((s) => s.words === "Sending the program").at(-1)).toMatchObject({ done: 5, of: 5, share: 8 / 9, canStop: true });
    expect(shown.at(-1)).toMatchObject({ words: "Starting it", canStop: false });
    expect(await loader.do("going back", backSteps())).toMatchObject({ is: "done" });
    expect([loader.runs, chip.plays]).toEqual([STOCK, "stock"]);
  });
  it("whatever goes wrong, and wherever: what it says runs is what runs, or it says that it doesn't know", async () => {
    let backs = 0, unknown = 0;
    for (const was of ["stock", "ours"] as const) for (const is of ["lost", "mute", "wrong", "refuse", "cut", "off"] as Fault[]) for (let at = 1; at <= 8; at++) {
      const { chip, loader, load, session } = rig(), what = `${was} ${is} at ${at}`;
      await loader.do("before", was === "ours" ? loadSteps("old", "Old", [1, 2, 3]) : backSteps());
      const before = chip.plays;
      chip.heard = [];
      chip.fault = { at, is };
      const out = await load(), harmless = is === "wrong" && at > 6; // a wrong value for a coefficient, which this chip doesn't check
      expect(out.is, what).toBe(harmless ? "done" : "failed");
      expect([loader.now, session.busy.why], what).toEqual([null, null]);
      if (is !== "off") expect(sameRuns(loader.runs, chip), what).toBe(true);
      if (harmless) continue;
      expect(chip.heard.slice(0, 5).every((op) => op === 1), what).toBe(true);
      if (at <= 5) {
        // nothing had been switched over: what played goes on, and nothing more was sent than the piece that failed
        expect([out.step, chip.heard.length, loader.runs.is, out.left.length], what).toEqual([0, at, was, 0]);
        if (is !== "off") expect(chip.plays).toBe(before);
      } else if (is === "off") {
        expect([loader.runs, out.left.map((l) => l.words)], what).toEqual([UNKNOWN, ["Going back to the stock sound"]]);
        unknown++;
      } else {
        expect([out.step, chip.heard.at(-1), chip.plays, loader.runs, out.left], what).toEqual([1, 3, "stock", STOCK, []]);
        backs++;
      }
    }
    expect([backs, unknown]).toEqual([(5 * 3 - 2) * 2, 3 * 2]);
  });
  it("after a break nothing but the ping goes first; without one it can't put anything back, and says so", async () => {
    const { chip, loader, load } = rig({ ping: false });
    chip.fault = { at: 6, is: "cut" };
    const out = await load();
    expect([out.left.length, loader.runs, chip.heard]).toEqual([1, UNKNOWN, [1, 1, 1, 1, 1, 2]]);
  });
  it("is stopped by its owner only while nothing has been switched over", async () => {
    const { chip, loader, load, shown } = rig();
    let stopped: boolean | null = null;
    const job = load(), look = setInterval(() => { if (stopped === null && (loader.now?.done ?? 0) >= 2) stopped = loader.stop(); }, 0);
    expect(await job).toMatchObject({ is: "stopped", words: "Stopped.", left: [] });
    clearInterval(look);
    expect([stopped, chip.plays, chip.heard.includes(2), loader.stop()]).toEqual([true, "stock", false, false]);
    shown.length = 0;
    const late = load();
    while (loader.now?.words !== "Starting it") await new Promise((r) => setTimeout(r, 0));
    expect(loader.stop()).toBe(false);
    expect((await late).is).toBe("done");
  });
  it("code that takes a signal is stopped by it", async () => {
    const loader = new Loader<null>({ job: (_, fn) => fn(null) }), undone: string[] = [];
    const job = loader.do("x", [{ words: "Writing", run: async (c) => { c.undo({ words: "back", run: async (b) => { b.check(); undone.push("back"); } }); await new Promise((_, no) => c.signal.addEventListener("abort", () => no(new Error("Cancelled")))); } }]);
    await Promise.resolve();
    loader.stop();
    expect([(await job).is, undone]).toEqual(["stopped", ["back"]]);
  });
  it("another job has the unit: nothing is sent, and what runs is as it was", async () => {
    const { chip, loader, load, session } = rig();
    await load();
    const n = chip.heard.length, end = session.busy.begin("reading the sounds", { job: true });
    expect(await load()).toMatchObject({ is: "refused", words: "reading the sounds", step: -1 });
    end();
    const first = load();
    expect(await loader.do("a second one", backSteps())).toMatchObject({ is: "refused", words: "loading bells" });
    await first;
    expect([chip.heard.length, loader.runs.is]).toEqual([2 * n, "ours"]);
  });
  it("the unit's own word counts for what runs; promises are kept in their order, and one that was taken back isn't", async () => {
    const did: string[] = [], loader = new Loader<null>({ job: (_, fn) => fn(null) });
    loader.know(STOCK);
    const undo = (words: string, leaves?: typeof STOCK, fails = false) => ({ words, ...(leaves ? { leaves } : {}), run: async () => { did.push(words); if (fails) throw new Error("no"); } });
    const steps = (e: Error) => [
      { words: "one", run: async (c: { undo(u: ReturnType<typeof undo>): () => void }) => { c.undo(undo("memory")); c.undo(undo("never"))(); } },
      { words: "two", leaves: { is: "ours", id: "a", name: "A" } as const, run: async () => { throw e; } },
    ];
    await loader.do("x", steps(new LoadFault("Refused.", STOCK)));
    expect([did, loader.runs]).toEqual([["memory"], STOCK]);
    await loader.do("x", steps(new LoadFault("Dead.", NOTHING)));
    expect(loader.runs).toEqual(NOTHING);
    await loader.do("x", steps(new Error("no answer")));
    expect(loader.runs).toEqual(UNKNOWN);
    did.length = 0;
    const out = await loader.do("x", [{ words: "one", run: async (c) => { c.undo(undo("first", undefined, true)); c.undo(undo("second", STOCK)); throw new Error("Boom"); } }]);
    expect([did, out.words, out.left.map((l) => l.words), loader.runs]).toEqual([["first", "second"], "Boom.", ["first"], STOCK]);
  });
  it("the unit may have been switched off in the middle: what was true before isn't said any more", async () => {
    const loader = new Loader<null>({ job: (_, fn) => fn(null) });
    loader.know(STOCK);
    await loader.do("x", [{ words: "one", run: async (c) => { loader.forget(); throw new LoadFault("Refused.", c.was); } }]);
    expect(loader.runs).toEqual(UNKNOWN);
  });
  it("what the device says while the switch-over or the way back is under way counts more than what the step was to leave", async () => {
    const ours = { is: "ours", id: "a", name: "A" } as const, loader = new Loader<null>({ job: (_, fn) => fn(null) });
    expect((await loader.do("x", [{ words: "go", leaves: ours, run: async () => loader.forget() }])).is).toBe("done");
    expect(loader.runs).toEqual(UNKNOWN);
    await loader.do("x", [{ words: "go", leaves: ours, run: async () => loader.know(STOCK) }]);
    expect(loader.runs).toEqual(STOCK);
    await loader.do("x", [{ words: "go", leaves: ours, run: async () => undefined }]);
    expect(loader.runs).toEqual(ours);
    await loader.do("x", [{ words: "go", run: async (c) => { c.undo({ words: "back", leaves: STOCK, run: async () => loader.forget() }); throw new Error("Boom"); } }]);
    expect(loader.runs).toEqual(UNKNOWN);
  });
  it("a fault in the page's drawing doesn't break a job off", async () => {
    const loader = new Loader<null>({ job: (_, fn) => fn(null), tell: () => { throw new Error("drawing"); } }), was = process.listeners("uncaughtException");
    process.removeAllListeners("uncaughtException");
    process.on("uncaughtException", () => undefined);
    try {
      expect((await loader.do("x", [{ words: "one", run: async () => undefined }])).is).toBe("done");
      await new Promise((r) => setTimeout(r, 5));
    } finally {
      process.removeAllListeners("uncaughtException");
      for (const l of was) process.on("uncaughtException", l);
    }
  });
  it("storing in the unit: what was there comes back on any fault, and what plays is never in doubt", async () => {
    for (const is of ["none", "lost", "mute", "wrong", "refuse", "cut"] as const) for (let at = 1; at <= 3; at++) {
      const { chip, loader } = rig();
      loader.know(STOCK);
      if (is !== "none") chip.fault = { at, is };
      const out = await loader.do("storing bells", keepSteps(PROGRAM)), good = is === "none" || (is === "wrong" && at !== 2);
      expect([out.is, out.left, loader.runs], `${is} ${at}`).toEqual([good ? "done" : "failed", [], STOCK]);
      expect(chip.kept, `${is} ${at}`).toEqual(good ? PROGRAM : [9, 9, 9]);
    }
  });
});

describe("the Sound code tab's model", () => {
  interface P extends Entry { words: number[] }
  const knob = (id: string, slot: number, d: number): Control => ({ id, label: id, slot, curve: "raw", min: 0, max: 100, default: d, scale: 1, help: "" });
  const BELLS: P = { id: "bells", name: "Bells", words: PROGRAM, controls: [knob("tone", 1, 50), knob("level", 2, 60)] }, DRUM: P = { id: "drum", name: "Drum", words: [1, 2, 3] };
  function page(more: Partial<CodeDevice<P, Exchange>> = {}) {
    let r: ReturnType<typeof rig> | null = rig();
    const device: CodeDevice<P, Exchange> = {
      programs: [BELLS, DRUM], loader: () => r?.loader ?? null, cannot: () => "", stock: "the stock sound", lost: "", back: backSteps,
      load: (p, v) => loadSteps(p.id, p.name, p.words, (p.controls ?? []).map((c) => [c.slot, v.get(c.id) as number] as const)),
      set: (_, c, v) => r?.session.run((x) => setCoef(x, c.slot, v), { key: c.id, control: true }),
      store: { label: "Store", about: "", done: "Stored.", steps: (p) => keepSteps(p.words) },
      files: { accept: ".json", most: 100, read: (_, b) => ({ program: { id: "", name: "Own", words: [...b] }, errors: b[0] === 0 ? [{ code: "x", message: "it begins with 0" }] : [], warnings: [] }) }, ...more,
    };
    return { code: new SoundCode<P, Exchange>(device, () => undefined), get r() { return r as ReturnType<typeof rig>; }, plug: (next: ReturnType<typeof rig> | null) => (r = next) };
  }
  const file = (name: string, ...b: number[]) => ({ name, size: b.length, arrayBuffer: async () => Uint8Array.from(b).buffer }) as File;

  it("loads a program with its starting values, moves its controls, and goes back", async () => {
    const { code, r } = page();
    expect([code.running, code.runs]).toEqual([null, UNKNOWN]);
    await code.load(BELLS);
    expect([code.said, code.running, [...r.chip.coefs]]).toEqual([expect.objectContaining({ text: "Bells runs.", bad: false }), BELLS, [[1, 50], [2, 60]]]);
    for (let v = 0; v < 30; v++) code.set(BELLS, BELLS.controls![0]!, v);
    code.set(BELLS, BELLS.controls![1]!, 1000);
    await r.session.run(async () => 0);
    expect([r.chip.coefs.get(1), r.chip.coefs.get(2), r.chip.heard.filter((op) => op === 4).length <= 5, code.value(BELLS, BELLS.controls![1]!)]).toEqual([29, 100, true, 100]);
    code.reset(BELLS);
    await r.session.run(async () => 0);
    expect([...r.chip.coefs]).toEqual([[1, 50], [2, 60]]);
    code.set(BELLS, BELLS.controls![0]!, 7);
    await code.load(BELLS); // again: from its starting values
    expect(r.chip.coefs.get(1)).toBe(50);
    await code.back();
    expect([code.said?.text, code.running, code.runs]).toEqual(["Back to the stock sound.", null, STOCK]);
    code.set(BELLS, BELLS.controls![0]!, 9); // it doesn't run: nothing is sent
    expect(r.chip.heard.at(-1)).toBe(3);
  });
  it("a page may keep where the controls stood", async () => {
    const { code, r } = page({ keepValues: true });
    code.set(BELLS, BELLS.controls![0]!, 7);
    await code.load(BELLS);
    expect(r.chip.coefs.get(1)).toBe(7);
  });
  it("asks first, and looks again afterwards whether it is the same unit", async () => {
    let answer: (yes: boolean) => void = () => undefined;
    const p = page({ ask: () => new Promise((ok) => (answer = ok)) }), first = p.r;
    let job = p.code.load(BELLS);
    answer(false);
    expect([await job, first.chip.heard]).toEqual([null, []]);
    job = p.code.load(BELLS);
    p.plug(rig());
    answer(true);
    expect([await job, first.chip.heard, p.r.chip.heard]).toEqual([null, [], []]);
  });
  it("says why not, without a unit, on the wrong firmware, and while something else runs", async () => {
    const p = page({ cannot: (w) => (w === "load" ? "This needs our firmware." : "") });
    await p.code.load(BELLS);
    expect([p.code.said, p.code.why("back")]).toEqual([expect.objectContaining({ text: "This needs our firmware.", bad: true }), ""]);
    const end = p.r.session.busy.begin("sending the firmware", { job: true });
    await p.code.back();
    expect(p.code.said?.text).toBe("Not now: sending the firmware.");
    end();
    p.plug(null);
    expect(p.code.why("load")).toMatch(/^Connect a unit/);
  });
  it("a fault is said, with what couldn't be put right", async () => {
    const { code, r } = page();
    r.chip.fault = { at: 6, is: "off" };
    await code.load(BELLS);
    expect(code.said?.text).toBe("The unit did not answer. Going back to the stock sound failed: The unit did not answer.");
    expect(code.runs).toEqual(UNKNOWN);
  });
  it("what was said of one unit isn't said beside another, nor good news once nobody can tell", async () => {
    const p = page();
    await p.code.load(BELLS);
    p.r.loader.forget();
    expect([p.code.said, p.code.running]).toEqual([null, null]);
    await p.code.load(BELLS);
    p.plug(rig());
    expect([p.code.said, p.code.running, p.code.runs]).toEqual([null, null, UNKNOWN]);
  });
  it("the owner's own file: read, checked, refused or loaded; the one that runs keeps its controls when another is chosen", async () => {
    const { code, r } = page();
    await code.open(file("bad.json", 0, 1));
    expect([code.file?.program, code.file?.errors[0]?.message]).toEqual([null, "it begins with 0"]);
    await code.open(file("big.json", ...Array(101).fill(1)));
    expect(code.file?.errors[0]?.message).toBe("it is too big: at most 100 bytes");
    await code.open(file("a.json", 5, 6));
    const a = code.file!.program!;
    await code.load(a);
    await code.open(file("b.json", 7));
    expect([r.chip.plays, code.running, code.file?.program?.id === a.id]).toEqual([[5, 6], a, false]);
  });
  it("two files chosen quickly: the last one counts", async () => {
    let first: () => void = () => undefined;
    const { code } = page(), slow = { ...file("slow", 1), arrayBuffer: () => new Promise((ok) => (first = () => ok(new ArrayBuffer(1)))) } as unknown as File, a = code.open(slow);
    await code.open(file("quick", 2));
    first();
    await a;
    expect(code.file?.name).toBe("quick");
  });
  it("stores one in the unit", async () => {
    const { code, r } = page();
    await code.store(DRUM);
    expect([code.said?.text, r.chip.kept]).toEqual(["Stored.", [1, 2, 3]]);
  });
});

it("the licence of what a chip's folder has from others goes beside every page that uses it, and only there", async () => {
  const { build } = await import("vite"), dir = mkdtempSync(join(tmpdir(), "kit-chip-"));
  try {
    for (const uses of [true, false]) {
      const at = join(dir, String(uses));
      mkdirSync(at);
      writeFileSync(join(at, "package.json"), '{"version":"1.0.0"}');
      writeFileSync(join(at, "THIRD-PARTY.md"), "# Third-party notices\n");
      writeFileSync(join(at, "index.html"), '<!doctype html><html><head><meta charset="utf-8" /></head><body><script type="module" src="./main.ts"></script></body></html>');
      writeFileSync(join(at, "main.ts"), uses ? `import { assemble } from ${JSON.stringify(join(process.cwd(), "src/chips/tms57002/asm.ts"))};\ndocument.title = String(assemble("nop").words);` : "document.title = 'x';");
      const { test: _, ...config } = panel(`file://${at}/vite.config.ts`);
      await build({ ...config, root: at, configFile: false, logLevel: "silent" });
      expect(existsSync(join(at, "dist/index.html"))).toBe(true);
      expect(/Copyright Olivier Galibert[^]*AS IS/.test(readFileSync(join(at, "dist/THIRD-PARTY.txt"), "utf8")), String(uses)).toBe(uses);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
