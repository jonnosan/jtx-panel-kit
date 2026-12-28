/** What the pages on the kit first wrote for themselves: paced values, a question that is awaited, ports that aren't changed under a job, a job
 *  whose port came back, the ping's answer, hands on the page's own controls, files at fixed addresses. */
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { closedByBrowser } from "../src/app/Question.js";
import { panel } from "../src/build/vite.mjs";
import { Asking } from "../src/core/asking.js";
import { Link } from "../src/core/link.js";
import { Log } from "../src/core/log.js";
import { MidiPorts } from "../src/core/midi.js";
import { Pacer, sendPaced } from "../src/core/pace.js";
import type { Port } from "../src/core/port.js";
import { NoAnswer, PortBack, Session, type Exchange } from "../src/core/session.js";
import { sha256 } from "../src/files/bytes.js";
import { SendJob } from "../src/install/job.js";
import { sendTimed } from "../src/install/send.js";
import { FakeMidi } from "../src/testing/fakemidi.js";
import { drag, stepOf } from "../src/view/hands.js";

const wait = (ms = 5) => new Promise((r) => setTimeout(r, ms));

describe("paced values", () => {
  const rig = (gapMs = 20) => {
    const out: [string, number, number][] = [], t0 = performance.now(), failed: unknown[] = [];
    const o = { gapMs, send: (k: string, v: number): void | Promise<unknown> => void out.push([k, v, performance.now() - t0]), failed: (e: unknown) => void failed.push(e) };
    return { out, failed, o, p: new Pacer<string>(o), sent: () => out.map(([k, v]) => k + v) };
  };
  it("the first goes at once; of what waits only the newest of each control, in its first place, a gap apart", async () => {
    const { p, out, sent } = rig();
    p.set("a", 1);
    expect(sent()).toEqual(["a1"]);
    for (let v = 2; v < 50; v++) p.set("a", v), p.set("b", v);
    p.set("a", 99);
    expect([sent(), p.busy]).toEqual([["a1"], true]);
    await p.idle();
    expect([sent(), p.busy]).toEqual([["a1", "a99", "b49"], false]);
    for (let i = 1; i < out.length; i++) expect(out[i]![2] - out[i - 1]![2]).toBeGreaterThanOrEqual(19);
  });
  it("what waits can be forgotten, all of it or a part", async () => {
    const { p, sent } = rig(5);
    for (const k of ["a", "b", "c", "d"]) p.set(k, 1);
    p.clear((k) => k === "b");
    await wait(8);
    p.clear();
    await p.idle();
    expect(sent().includes("b1")).toBe(false);
    expect(sent().length).toBeLessThan(4);
    await p.idle(); // nothing to wait for
  });
  it("a value set within the last gap waits for its end", async () => {
    const { p, out } = rig();
    p.set("a", 1);
    await wait(5);
    p.set("a", 2);
    await p.idle();
    expect(out[1]![2] - out[0]![2]).toBeGreaterThanOrEqual(19);
  });
  it("where `send` waits for an answer, the gap begins after it", async () => {
    const { p, o, sent } = rig(10);
    let done: () => void = () => undefined;
    const send = o.send;
    o.send = (k, v) => (send(k, v), new Promise<void>((r) => (done = r)));
    p.set("a", 1), p.set("b", 1);
    await wait(30);
    expect(sent()).toEqual(["a1"]);
    done();
    await wait(25);
    expect(sent()).toEqual(["a1", "b1"]);
    done();
  });
  it("a failure drops what waited and is told; the next value goes again", async () => {
    const { p, o, failed, sent } = rig(5), send = o.send;
    o.send = async () => { await wait(2); throw new Error("no port"); };
    p.set("a", 1), p.set("b", 1);
    await p.idle();
    expect([sent(), failed.length]).toEqual([[], 1]);
    o.send = send;
    p.set("c", 3);
    await p.idle();
    expect(sent()).toEqual(["c3"]);
  });
  it("a list goes in its order, and stops when told", async () => {
    const out: number[] = [];
    expect(await sendPaced([[1, 0], [1, 5], [2, 9]], 1, (k, v) => void out.push(k * 10 + v))).toBe(3);
    expect(out).toEqual([10, 15, 29]);
    expect(await sendPaced([[1, 0], [2, 0]], 1, () => undefined, (sent) => sent < 1)).toBe(1);
    await expect(sendPaced([[1, 0]], 1, () => { throw new Error("gone"); })).rejects.toThrow("gone");
  });
});

describe("a question that is awaited", () => {
  const q = (t: string) => ({ lines: [t], yes: "Do it", no: "Leave it" });
  it("answers once, and a second question answers the first with no", async () => {
    let told = 0;
    const a = new Asking(() => void told++), first = a.ask(q("1")), second = a.ask(q("2"));
    expect([await first, a.now?.lines]).toEqual([false, ["2"]]);
    a.answer(true);
    a.answer(false); // a double click: nothing is asked any more
    expect([await second, a.now, told]).toEqual([true, null, 3]);
  });
  it("a page that answers while it draws isn't left waiting", async () => {
    const a: Asking = new Asking(() => void (a.now && a.answer(false)));
    expect(await a.ask(q("1"))).toBe(false);
  });
  it("only the browser's own closing counts as no", () => {
    expect(closedByBrowser({ open: false, isConnected: true }, true)).toBe(true);
    expect(closedByBrowser({ open: true, isConnected: true }, true)).toBe(false); // the next question is up already
    expect(closedByBrowser({ open: false, isConnected: false }, true)).toBe(false); // it was answered
    expect(closedByBrowser({ open: false, isConnected: true }, false)).toBe(false);
  });
});

/** Two units on a computer, each of them answering the ping (F0 1 F7) with F0 2 and its number, and F0 3 n F7 with F0 4 n F7. */
function units() {
  const midi = new FakeMidi(), heard: string[] = [];
  const plug = (id: string, build = 1) => {
    midi.plug(id, `Unit ${id}`);
    midi.outs.get(id)!.send = (d) => {
      const m = Array.from(d);
      heard.push(id + m.slice(1, -1).join("."));
      queueMicrotask(() => midi.ins.get(id)?.feed(m[1] === 1 ? [0xf0, 2, build, 0xf7] : m[1] === 3 ? [0xf0, 4, m[2]!, 0xf7] : [0xf8]));
    };
  };
  return { midi, heard, plug };
}
const PING = Uint8Array.of(0xf0, 1, 0xf7);
const ping = { message: PING, match: (m: Uint8Array) => (m[1] === 2 ? m[2] : undefined) };
const ask = (x: Exchange, n: number) => x(Uint8Array.of(0xf0, 3, n, 0xf7), (m) => (m[1] === 4 && m[2] === n ? n : undefined));

describe("ports that aren't changed under a job", () => {
  it("a guard hears of a choice before the port is changed, and may refuse it", async () => {
    const { midi, plug, heard } = units();
    plug("a"), plug("b");
    const ports = new MidiPorts(midi, null), seen: unknown[] = [];
    await ports.choose("input", "a"), await ports.choose("output", "a");
    let yes = true;
    const off = ports.guard((side, id) => { seen.push([side, id, ports.chosen.output?.id]); ports.port.send(Uint8Array.of(0xf0, 9, 0xf7)); return yes; });
    await ports.choose("output", "b");
    expect([seen, heard, ports.chosen.output?.id, ports.refused]).toEqual([[["output", "b", "a"]], ["a9"], "b", false]);
    yes = false;
    await ports.choose("output", "a");
    expect([ports.chosen.output?.id, ports.refused, ports.link]).toEqual(["b", true, "open"]);
    off();
    await ports.choose("output", "a");
    expect([ports.chosen.output?.id, ports.refused, seen.length]).toEqual(["a", false, 2]);
  });
  const g = globalThis as unknown as { isSecureContext?: boolean };
  const linked = async (midi: FakeMidi, leave: (l: Link) => void, name = `pages${Math.random()}`) => {
    g.isSecureContext = true;
    Object.defineProperty(navigator, "requestMIDIAccess", { configurable: true, value: async () => null });
    const link: Link = new Link({ name, log: new Log(() => ({ text: "" })), session: (p) => new Session(p, ping, 50), begin: () => () => undefined, leave: () => leave(link) }, async () => midi);
    await link.connect();
    return link;
  };
  afterEach(() => void delete g.isSecureContext);
  it("Link lets go on the unit that is left, and keeps the ports while a long job runs", async () => {
    const { midi, plug, heard } = units();
    plug("a"), plug("b");
    let left = 0;
    const link = await linked(midi, (l) => (left++, l.session!.port.send(Uint8Array.of(0xf0, 9, 0xf7)))), ports = link.ports!;
    await ports.choose("input", "a"), await ports.choose("output", "a");
    await wait(20);
    expect(left).toBe(0); // no unit was there yet
    let end: () => void = () => undefined;
    const job = link.session!.job("copying", () => new Promise<void>((r) => (end = r)));
    await wait();
    await ports.choose("output", "b");
    expect([ports.chosen.output?.id, link.message, left]).toEqual(["a", expect.stringContaining("Not now: copying"), 0]);
    end();
    await job;
    heard.length = 0;
    await ports.choose("output", "b");
    expect([ports.chosen.output?.id, left, heard]).toEqual(["b", 1, ["a9"]]);
    link.stop();
  });
  it("a tab that only waits for the unit tells it nothing", async () => {
    const { midi, plug, heard } = units();
    plug("a"), plug("b");
    let free: () => void = () => undefined;
    const held = navigator.locks.request("pages-held", () => new Promise<void>((r) => (free = r))); // another tab has it
    await wait();
    const link = await linked(midi, () => void heard.push("left"), "pages-held");
    for (const id of ["a", "b"]) await link.ports!.choose("input", id), await link.ports!.choose("output", id);
    expect(heard).toEqual([]);
    link.stop();
    free();
    await held;
  });
});

describe("a job whose port came back", () => {
  async function rig(o: { ownOnly?: boolean } = {}) {
    const u = units();
    u.plug("a", 7);
    const ports = new MidiPorts(u.midi, null), told: unknown[] = [];
    const s = new Session(ports.port, ping, 50, undefined, { ...o, heard: (b) => told.push(b) });
    ports.watch((link, back) => { if (link !== "open") s.unplugged(); if (back) s.recheck(); });
    await ports.choose("input", "a"), await ports.choose("output", "a");
    const flap = async (build = 7) => { u.midi.unplug("a"); await wait(); u.plug("a", build); await wait(); };
    return { ...u, ports, s, told, flap };
  }
  it("asks nothing more: nothing but the next ping goes out", async () => {
    const { s, heard, flap } = await rig();
    const e = await s.job("reading", async (x) => {
      await ask(x, 1);
      await flap();
      await ask(x, 2).catch(() => undefined); // also one that doesn't give up at once
      return ask(x, 3);
    }).catch((e: unknown) => e);
    expect(e).toBeInstanceOf(PortBack);
    expect(e).toBeInstanceOf(NoAnswer); // what pages look for already
    expect(heard).toEqual(["a1", "a3.1"]);
    expect(await s.run((x) => ask(x, 4))).toBe(4);
    expect(heard).toEqual(["a1", "a3.1", "a1", "a3.4"]);
  });
  it("the same when the owner chose another port, for polling too", async () => {
    const { s, heard, plug, ports } = await rig();
    plug("b");
    const job = s.run(async (x) => { await ask(x, 1); await ports.choose("output", "b"); await ports.choose("input", "b"); return ask(x, 2); }, { low: true });
    await expect(job).rejects.toThrow(PortBack);
    expect(heard).toEqual(["a1", "a3.1"]);
  });
  it("one that said it can go on does, behind a ping", async () => {
    for (const how of ["job", "run"] as const) {
      const { s, heard, flap } = await rig({ ownOnly: true });
      const fn = async (x: Exchange) => { await ask(x, 1); await flap(); await ask(x, 2); return ask(x, 3); };
      expect(await (how === "job" ? s.job("reading", fn, { goesOn: true }) : s.run(fn, { goesOn: true }))).toBe(3);
      expect(heard).toEqual(["a1", "a3.1", "a1", "a3.2", "a3.3"]);
    }
  });
  it("a job that goes on may lose the unit twice, and one whose unit stays silent fails without sending its question", async () => {
    const { s, heard, flap, midi } = await rig();
    expect(await s.job("reading", async (x) => { await flap(); await ask(x, 1); await flap(); return ask(x, 2); }, { goesOn: true })).toBe(2);
    expect(heard).toEqual(["a1", "a1", "a3.1", "a1", "a3.2"]);
    heard.length = 0;
    const e = await s.job("reading", async (x) => { await flap(); midi.outs.get("a")!.send = (d) => void heard.push(`mute${d[1]}`); return ask(x, 3); }, { goesOn: true }).catch((e: unknown) => e);
    expect([heard, e, s.status.phase]).toEqual([["mute1"], expect.any(NoAnswer), "silent"]);
  });
  it("a job that pings by itself and is answered may tidy up", async () => {
    const { s, heard, flap } = await rig();
    await s.job("writing", async (x) => {
      await flap();
      await expect(ask(x, 1)).rejects.toThrow(PortBack);
      await x(Uint8Array.from(PING), ping.match);
      expect(await ask(x, 2)).toBe(2);
      await flap(); // and once more: shut again
      await expect(ask(x, 3)).rejects.toThrow(PortBack);
    });
    expect(heard).toEqual(["a1", "a1", "a3.2"]);
  });
  it("while the port is away it is a missed answer, as before", async () => {
    const { s, midi } = await rig();
    const e = await s.job("x", async (x) => { await ask(x, 1); midi.unplug("a"); return ask(x, 2); }).catch((e: unknown) => e);
    expect(e).toBeInstanceOf(NoAnswer);
    expect(e).not.toBeInstanceOf(PortBack);
  });
  it("a job that sends by itself asks its line", async () => {
    const { s, flap, midi } = await rig(), line = s.line();
    line.check();
    expect(line.broken).toBe(false);
    midi.unplug("a");
    expect(line.broken).toBe(true);
    await flap();
    expect(() => line.check()).toThrow(PortBack);
    expect(s.line().broken).toBe(false);
    await s.job("writing", async (x) => {
      const own = s.line(x), first = s.line();
      own.check();
      await flap();
      expect(own.broken).toBe(true);
      await x(Uint8Array.from(PING), ping.match);
      own.check();
      expect(first.broken).toBe(true);
    });
    s.close();
    expect(s.line().broken).toBe(true);
  });
  it("a firmware on its way beside the session keeps its own rule: it ends at the break, and not even a ping goes out before it has", async () => {
    vi.stubGlobal("addEventListener", () => undefined);
    const { s, ports, heard, flap } = await rig({ ownOnly: true });
    await s.run((x) => ask(x, 1));
    heard.length = 0;
    const image = Uint8Array.of(5, 6, 7, 8), job = new SendJob({ name: "pages-send", blocks: 4, firstWritten: 1, silent: true, tell: () => undefined, locks: null, awake: { start: async () => undefined, stop: () => undefined } });
    const end = s.busy.begin("sending the firmware", { job: true }), sum = await sha256(image);
    const waiting = s.run((x) => ask(x, 9)).catch((e: unknown) => e), to = ports.stream();
    const run = job.run((w) => sendTimed(to, image, { allowed: [sum], messages: (i) => Array.from(i, (b) => Uint8Array.of(0xf0, b, 0xf7)), waitMs: () => 30, firstWritten: 1 }, w));
    await wait(45); // the second is out
    await flap();
    const poll = s.run(async () => 0, { low: true }); // a page goes on asking
    await run;
    expect(heard).toEqual(["a5", "a6"]);
    expect([job.state, job.hurt]).toEqual([expect.objectContaining({ is: "failed", written: true, why: "The MIDI port went away for a moment." }), true]);
    expect(await waiting).toBeInstanceOf(NoAnswer);
    end();
    await poll;
    expect(heard).toEqual(["a5", "a6", "a1"]);
    vi.unstubAllGlobals();
  });
});

describe("the ping's answer", () => {
  it("is there when the session is ready, goes with the unit, and is told both ways", async () => {
    const u = units();
    u.plug("a", 7);
    const ports = new MidiPorts(u.midi, null), told: (number | null)[] = [], seen: unknown[] = [];
    const s = new Session(ports.port, ping, 50, undefined, { heard: (build) => told.push(build) });
    s.subscribe((now) => seen.push([now.phase, s.answer]));
    ports.watch((link, back) => { if (link !== "open") s.unplugged(); if (back) s.recheck(); });
    await ports.choose("input", "a"), await ports.choose("output", "a");
    expect(s.answer).toBe(null);
    await s.run(async () => 0);
    expect([s.answer, told, seen.at(-1)]).toEqual([7, [7], ["ready", 7]]);
    u.midi.unplug("a");
    expect([s.answer, seen.at(-1)]).toEqual([null, ["unplugged", null]]);
    u.plug("a", 8);
    await wait();
    await s.run(async () => 0);
    expect([s.answer, told]).toEqual([8, [7, null, 8]]);
    s.close();
    expect(told).toEqual([7, null, 8, null]);
  });
  it("a unit that only fell silent keeps it, and a build of 0 is an answer", async () => {
    const ears = new Set<(m: Uint8Array) => void>();
    let mute = false;
    const port: Port = { name: "p", send: () => void (mute || queueMicrotask(() => ears.forEach((e) => e(Uint8Array.of(0xf0, 2, 0, 0xf7))))), listen: (f) => (ears.add(f), () => void ears.delete(f)), close: () => undefined };
    const s = new Session(port, ping, 20);
    await s.run(async () => 0);
    mute = true;
    await s.run((x) => ask(x, 1)).catch(() => undefined);
    expect([s.status.phase, s.answer]).toEqual(["silent", 0]);
  });
});

describe("a hand on the page's own control", () => {
  /** As much of an element as `drag` uses. */
  function knob() {
    const page = new EventTarget(), captured: number[] = [];
    const el = Object.assign(new EventTarget(), { ownerDocument: page, setPointerCapture: (id: number) => void captured.push(id) });
    const pointer = (type: string, clientY: number, pointerId = 1) => Object.assign(new Event(type), { clientY, pointerId });
    const press = (button = 0) => ({ currentTarget: el, clientY: 100, pointerId: 1, button }) as unknown as PointerEvent;
    return { page, el, captured, pointer, press };
  }
  it("up is more, until the pointer is lost: heard at the page, so also when the knob is gone", () => {
    const { page, el, captured, pointer, press } = knob(), to: number[] = [], held: boolean[] = [];
    drag(press(), 64, (v) => to.push(v), (on) => held.push(on));
    el.dispatchEvent(pointer("pointermove", 90));
    el.dispatchEvent(pointer("pointermove", 300, 2)); // another finger
    page.dispatchEvent(pointer("lostpointercapture", 0, 2));
    el.dispatchEvent(pointer("pointermove", 110));
    expect([to, held, captured]).toEqual([[74, 54], [true], [1]]);
    page.dispatchEvent(pointer("lostpointercapture", 0));
    el.dispatchEvent(pointer("pointermove", 0));
    page.dispatchEvent(pointer("lostpointercapture", 0));
    expect([to.length, held]).toEqual([2, [true, false]]);
  });
  it("slower where asked, and only by the first button", () => {
    const { el, pointer, press } = knob(), to: number[] = [];
    drag(press(2), 0, (v) => to.push(v));
    el.dispatchEvent(pointer("pointermove", 0));
    drag(press(), 10, (v) => to.push(v), undefined, 4);
    el.dispatchEvent(pointer("pointermove", 80));
    expect(to).toEqual([15]);
  });
  it("arrow keys are steps, other keys aren't ours", () => {
    expect(["ArrowUp", "ArrowRight", "ArrowDown", "ArrowLeft", "PageUp", "PageDown", "Tab", "toString"].map((k) => stepOf(k))).toEqual([1, 1, -1, -1, 10, -10, 0, 0]);
    expect(stepOf("PageUp", 16)).toBe(16);
  });
});

it("nothing in the kit writes tabIndex on an SVG element: Preact drops it there, and no key would reach the control", () => {
  const files = ["src/view", "src/app"].flatMap((d) => readdirSync(d).map((f) => `${d}/${f}`));
  for (const f of files) expect(readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\//g, ""), f).not.toMatch(/<(svg|g|path|rect|circle|text|line|use)\b[^>]*\btabIndex/);
  expect(readFileSync("src/view/Panel.tsx", "utf8")).not.toContain("tabIndex");
});

it("a page's tests get time: on the machine that publishes, one at its limit would keep the page from going out", () => {
  expect(panel(import.meta.url).test?.testTimeout).toBeGreaterThanOrEqual(60_000);
});

describe("files at fixed addresses", () => {
  const dir = mkdtempSync(join(tmpdir(), "kit-files-")), here = pathToFileURL(`${dir}/vite.config.ts`).href;
  mkdirSync(`${dir}/dsp`);
  for (const [f, t] of [["package.json", '{"version":"1.2.3"}'], ["dsp/b.syx", "b"], ["dsp/a 1.syx", "a"], ["dsp/.hidden.syx", "x"], ["dsp/a.asm", "no"], ["note.txt", "n"]] as const) writeFileSync(`${dir}/${f}`, t);
  type Emitted = { fileName: string; source: Uint8Array };
  const build = (o: Parameters<typeof panel>[1]) => {
    const out: Record<string, string> = {}, p = (panel(here, o).plugins as unknown as { name: string; generateBundle?: (this: unknown) => void }[]).find((x) => x.name === "panel-files")!;
    p.generateBundle!.call({ emitFile: (f: Emitted) => void (out[f.fileName] = String(f.source)) });
    return out;
  };
  it("a folder's files keep their names, one file may have a new one, and the single file has none", () => {
    const files = { "dsp/": "./dsp/*.syx", "notes/": "./note.txt", "read-me.txt": "./note.txt" };
    expect(build({ files })).toEqual({ "dsp/a 1.syx": "a", "dsp/b.syx": "b", "notes/note.txt": "n", "read-me.txt": "n" });
    expect(build({ files, demoOnly: true })).toEqual({});
    expect(build({})).toEqual({});
  });
  it("what isn't there, or has no clear address, stops the build", () => {
    for (const files of [{ "x/": "./dsp/*.bin" }, { "x.txt": "./gone.txt" }, { "x.syx": "./dsp/*.syx" }, { "/abs/": "./dsp/*.syx" }, { "../up/": "./dsp/*.syx" }, { "x/": "./*/a.syx" }] as Record<string, string>[]) expect(() => build({ files }), JSON.stringify(files)).toThrow(/files:/);
  });
  it("the dev server has them too, and leaves the rest alone", () => {
    type Handler = (q: { url: string }, a: object, next: () => void) => void;
    let use: Handler = () => undefined;
    const p = (panel(here, { files: { "dsp/": "./dsp/*.syx" } }).plugins as unknown as { name: string; configureServer?: (s: object) => void }[]).find((x) => x.name === "panel-files")!;
    p.configureServer!({ middlewares: { use: (f: Handler) => (use = f) } });
    const get = (url: string) => { let said = "next"; use({ url }, { setHeader: () => undefined, end: (b: Uint8Array) => (said = String(b)) }, () => undefined); return said; };
    expect(["/dsp/a%201.syx?v=1", "/dsp/a.asm", "/dsp/../package.json", "/"].map(get)).toEqual(["a", "next", "next", "next"]);
    rmSync(dir, { recursive: true });
  });
});
