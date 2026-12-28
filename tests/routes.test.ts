/** The installer on every kind of route, beside a Link that another part of the page works with: what may touch the unit meanwhile, and what a reload, another
 *  tab or a browser that keeps nothing leaves of an install. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Link } from "../src/core/link.js";
import { Log } from "../src/core/log.js";
import { Poller } from "../src/core/poller.js";
import { NoAnswer, PortBack, Session } from "../src/core/session.js";
import { Installer, type Route, type Way } from "../src/install/installer.js";
import { lineWire, openUsb, type UsbDeviceLike, WireError } from "../src/install/wire.js";
import { FakeMidi } from "../src/testing/fakemidi.js";
import { HastyUnit, isUpdate, lastPartRoute, message, PARTS, PIECES, RunningUnit, runningRoute, sendToHasty, sysexRoute } from "./routes.js";

const store = new Map<string, string>(), tabs = new Set<(e: unknown) => void>();
const g = globalThis as unknown as Record<string, unknown>, was: Record<string, PropertyDescriptor | undefined> = {};
const put = (k: string, value: unknown) => ((was[k] ??= Object.getOwnPropertyDescriptor(g, k)), Object.defineProperty(g, k, { configurable: true, value }));
// a browser tells the other tabs only, and a moment later. Here they are all on one page: this tab hears its own word too, which must do no harm
const tellTabs = (k: string, v: string | null) => void setTimeout(() => { for (const t of [...tabs]) t({ key: k, newValue: v }); }, 2);
const storage = { getItem: (k: string) => store.get(k) ?? null, removeItem: (k: string) => { if (store.delete(k)) tellTabs(k, null); }, setItem: (k: string, v: string) => { store.set(k, v); tellTabs(k, v); } };
beforeEach(() => {
  store.clear(), tabs.clear();
  put("localStorage", storage);
  put("addEventListener", (t: string, f: (e: unknown) => void) => void (t === "storage" && tabs.add(f)));
  put("isSecureContext", true);
  Object.defineProperty(navigator, "requestMIDIAccess", { configurable: true, value: async () => null });
});
const open: (() => void)[] = [], made: Installer<any>[] = [];
afterEach(async () => {
  for (const f of made.splice(0)) await until(() => !f.job.running, 5000).catch(() => undefined); // a test that failed leaves nothing running for the next one
  for (const end of open.splice(0)) end();
  for (const [k, d] of Object.entries(was)) (d ? Object.defineProperty(g, k, d) : delete g[k]), delete was[k];
});
const wait = (ms = 10) => new Promise((r) => setTimeout(r, ms));
const until = async (ok: () => unknown, ms = 3000) => { for (const end = Date.now() + ms; !ok(); await wait(3)) if (Date.now() > end) throw new Error(`waited for: ${ok}`); };

const PING = [0xf0, 1, 0xf7], READ = [0xf0, 4, 0xf7];
let n = 0;
/** A page on a unit that answers a ping and is read all the time, and a second unit that nobody has chosen. */
function page(name = `page${n++}`, midi = new FakeMidi()) {
  for (const id of ["a", "b"]) {
    if (midi.outs.has(id)) continue;
    midi.plug(id, `Unit ${id}`);
    const out = midi.outs.get(id)!, real = out.send.bind(out);
    out.send = (d, at) => (real(d, at), void queueMicrotask(() => (d[1] === 1 || d[1] === 4) && midi.ins.get(id)?.feed([0xf0, (d[1] ?? 0) + 1, 0xf7])));
  }
  const log = new Log(() => ({ text: "x" }));
  const link = new Link({
    name, log, session: (p) => new Session(p, { message: Uint8Array.from(PING), match: (m) => (m[1] === 2 ? 1 : undefined) }, 40),
    begin: (s) => { const p = new Poller(s, [{ every: 1, job: (x) => x(Uint8Array.from(READ), (m) => (m[1] === 5 ? 1 : undefined)) }], { gapMs: 2, retryMs: 20, paused: () => false }); return () => p.stop(); },
  }, async () => midi);
  open.push(() => link.stop());
  const heard = (id = "a") => midi.outs.get(id)!.got.map((x) => x.d);
  const connect = async (id = "a") => { await link.connect(); await link.ports!.choose("input", id); await link.ports!.choose("output", id); await until(() => link.linked || link.hushed); };
  return { link, log, midi, heard, connect };
}
async function installer<U>(route: Route<U>, link?: Link) {
  const f = new Installer(route);
  made.push(f);
  if (link) f.tie(link);
  await f.job.ready;
  return f;
}
const file = new Blob([Uint8Array.of(1)]);
async function toFind(f: Installer<any>, way: Way = "on", practice = false) {
  f.begin(way, practice);
  f.next(), f.walk.tick("risk", true), f.next(), f.walk.tick("own", true), f.next();
  await f.choose(practice ? null : file);
  f.next();
  expect(f.walk.at).toBe("find");
}
const toSend = async (f: Installer<any>, way: Way = "on", practice = false) => { await toFind(f, way, practice), await f.find(), expect([f.found, f.said]).toEqual([true, null]), f.next(), expect(f.walk.at).toBe("send"); };
const demo = () => ({ name: "demo", send: () => undefined, listen: () => () => undefined, close: () => undefined });
const sysex = Array.from({ length: PARTS }, (_, i) => [...message(i, (i * 5 + 1) & 127)]);

describe("a firmware over the page's own MIDI connection", () => {
  it("goes out whole, and alone: no ping, no reading and no key in between, from the step where the unit is in its update mode until it is asked", async () => {
    const { link, log, heard, connect } = page(), f = await installer(sysexRoute(() => link), link);
    await connect();
    await until(() => heard().length > 6);
    await toFind(f);
    await wait(20);
    const from = heard().length;
    link.session!.port.send(Uint8Array.of(0x90, 60, 100)); // a page's own key
    const waits = link.session!.run((x) => x(Uint8Array.of(0xf0, 9, 0xf7), () => 1)).catch((e: unknown) => e);
    await wait(30);
    expect([link.linked, link.words, link.silent]).toEqual([false, "Unit a: kept quiet", false]);
    await f.find(), f.next(), await f.send();
    expect(f.job.state.is).toBe("done");
    await wait(30);
    expect(heard().slice(from)).toEqual(sysex);
    expect(log.entries.filter((e) => e.dir === "out").length).toBeGreaterThanOrEqual(PARTS);
    f.next();
    await wait(30);
    expect([f.walk.at, heard().length, f.job.unasked, link.holds]).toEqual(["check", from + PARTS, true, null]);
    f.ask();
    await until(() => link.linked);
    expect(heard()[from + PARTS]).toEqual(PING); // the unit may have started anew: who is there comes first
    await waits;
  });
  it("is not cut off by anything on the page, nor by another tab", async () => {
    const name = `page${n++}`, a = page(name), b = page(name, a.midi), f = await installer(sysexRoute(() => a.link, { waitMs: 60 }), a.link);
    await a.connect();
    void b.link.connect().then(async () => { await b.link.ports!.choose("input", "a"); await b.link.ports!.choose("output", "a"); });
    await until(() => b.link.elsewhere);
    await toSend(f);
    const from = a.heard().length, go = f.send();
    await wait(25);
    expect([a.link.holds, a.link.powerOn]).toEqual(["a firmware is being written", "a firmware is being written"]);
    await a.link.ports!.choose("output", "b");
    b.link.takeOver();
    await until(() => b.link.message);
    expect([await a.link.disconnect(), await a.link.connect(), a.link.startDemo(demo()), a.link.ports!.refused, a.link.mode]).toEqual([false, false, false, true, "unit"]);
    expect([a.link.message, b.link.message]).toEqual([expect.stringContaining("Not now: a firmware is being written"), expect.stringContaining("It didn't let go: a firmware is being written")]);
    await go;
    expect([f.job.state.is, a.heard().slice(from), a.heard("b")]).toEqual(["done", sysex, []]);
    f.next(), f.ask();
    expect([await a.link.disconnect(), a.link.mode]).toEqual([true, "none"]);
  });
  it("the unit is held as soon as it is looked for, and let go of by a step back", async () => {
    const { link, connect } = page(), f = await installer(sysexRoute(() => link), link);
    await connect();
    await toFind(f);
    expect(link.holds).toBe(null); // the ports can still be chosen
    await f.find();
    expect([f.found, link.holds, link.powerOn]).toEqual([true, expect.stringContaining("the Firmware tab keeps the unit"), null]);
    f.go("file");
    expect([f.found, link.holds, link.hushed]).toEqual([false, null, null]);
    await until(() => link.linked);
  });
  it("without ports, or with another tab on the unit, it says so and nothing is found", async () => {
    const name = `page${n++}`, a = page(name), b = page(name, a.midi), f = await installer(sysexRoute(() => b.link), b.link);
    await toFind(f);
    await f.find();
    expect([f.found, f.said?.text]).toEqual([false, "Choose the MIDI ports of the unit first."]);
    await a.connect();
    await b.link.connect(), await b.link.ports!.choose("input", "a"), await b.link.ports!.choose("output", "a");
    await until(() => b.link.elsewhere);
    await f.find();
    expect([f.found, f.said?.text]).toEqual([false, expect.stringContaining("Another tab")]);
  });
  it("not while the page's own long job has the unit", async () => {
    const { link, connect } = page(), f = await installer(sysexRoute(() => link), link);
    await connect();
    let end: () => void = () => undefined;
    const job = link.session!.job("copying the sounds", () => new Promise<void>((r) => (end = r)));
    await toFind(f), await f.find();
    expect([f.found, f.said?.text]).toEqual([false, expect.stringContaining("Not now: copying the sounds")]);
    end(), await job;
    await f.find();
    expect(f.found).toBe(true);
  });
  it("a port that goes after the unit was found is said; one that goes in the last part leaves its power on", async () => {
    const { link, midi, connect } = page(), f = await installer(sysexRoute(() => link, { lastMs: 60 }), link);
    await connect(), await toSend(f);
    const u = [midi.ins.get("a")!, midi.outs.get("a")!] as const;
    const unplug = () => midi.unplug("a"), plug = async () => { midi.ins.set("a", u[0]), midi.outs.set("a", u[1]), midi.ears.forEach((e) => e({})); await wait(); };
    unplug(), await wait();
    expect([f.found, f.walk.at, f.said?.bad, link.holds]).toEqual([false, "find", true, null]);
    await plug();
    await f.find(), f.next();
    const go = f.send();
    await until(() => f.job.state.is === "running" && f.job.state.confirmed === PARTS);
    unplug();
    await go;
    expect([f.job.held, link.powerOn, store.get("sysex-unit:half-written")]).toEqual([true, expect.stringContaining("power must stay on"), "last"]);
    await plug();
    const quiet = u[1].got.length;
    f.job.release(false);
    expect([f.mustGo, link.hushed]).toEqual([true, expect.stringContaining("switched off first")]);
    await wait(40);
    expect(u[1].got.length).toBe(quiet); // half a firmware in it: not a ping before it was off
  });
  it("after a reload the page connects, but says nothing to a unit with half an install in it until its owner has switched it off", async () => {
    store.set("sysex-unit:half-written", "written"), store.set("sysex-unit:way", "on");
    const { link, heard, connect } = page(), f = await installer(sysexRoute(() => link), link);
    await connect();
    await wait(60);
    expect([heard(), link.hushed]).toEqual([[], expect.stringContaining("switched off first")]);
    await f.job.runs(); // "it was finished since, some other way"
    await until(() => link.linked);
    expect(heard()[0]).toEqual(PING);
  });
});

describe("a firmware by another road than MIDI", () => {
  it("nothing connects while it runs or its power must stay on; then everything does", async () => {
    const { link, connect } = page(), f = await installer(lastPartRoute({ dieAt: () => PARTS - 1, blockMs: 8 }), link);
    await toSend(f);
    const go = f.send();
    await wait(12);
    expect([await link.connect(), link.startDemo(demo()), link.mode, link.powerOn]).toEqual([false, false, "none", "a firmware is being written"]);
    await go;
    expect([f.job.held, await link.connect(), link.message]).toEqual([true, false, expect.stringContaining("power must stay on")]);
    f.job.release(true);
    expect([f.job.state.is, link.holds, store.get("last-part-unit:way")]).toEqual(["done", null, undefined]);
    f.next();
    expect(f.walk.at).toBe("check");
    await connect();
    expect(link.linked).toBe(true);
  });
  it("on the pretend unit the same, but nothing is said of a real unit's power, and a real one that is connected goes on", async () => {
    const { link, heard, connect } = page(), f = await installer(lastPartRoute({ blockMs: 8 }), link);
    await connect(), await toSend(f, "on", true);
    const go = f.send();
    await wait(12);
    expect([await link.connect(), link.powerOn, link.hushed]).toEqual([false, null, null]);
    const before = heard().length;
    await wait(15);
    expect(heard().length).toBeGreaterThan(before);
    await go;
    expect([f.job.state.is, link.holds]).toEqual(["done", null]);
  });
  it("the pretend unit breaks off as the real one would, on either road, and leaves nothing behind for a real one", async () => {
    for (const make of [(l: Link): Installer<any> => new Installer(sysexRoute(() => l)), (): Installer<any> => new Installer(lastPartRoute())]) {
      const { link, connect } = page(), f = make(link);
      made.push(f), f.tie(link);
      await f.job.ready, await connect(), await toFind(f, "off", true);
      f.pull = true;
      await f.find(), f.next(), await f.send();
      expect([f.job.state.is, link.hushed, link.powerOn, link.linked]).toEqual(["failed", null, null, true]);
      if (f.job.held) f.job.release(false); // its last blocks
      expect([f.mustGo, link.holds, [...store.keys()].filter((k) => /half|way/.test(k))]).toEqual([false, null, []]);
      f.again(), await f.find(), f.next(), await f.send(), f.next();
      expect([f.walk.at, f.job.state.is]).toEqual(["check", "done"]);
      f.finish();
      expect([f.practice, f.asks]).toEqual([false, true]);
    }
  });
  it("a unit that is unplugged after it was found is no longer found", async () => {
    let gone: (e: { device: unknown }) => void = () => undefined, ears = 0;
    const d = { vendorId: 1, productId: 2, configuration: 1, open: async () => undefined, close: async () => undefined, claimInterface: async () => undefined } as unknown as UsbDeviceLike;
    const usb = { requestDevice: async () => d, addEventListener: (_: string, f: typeof gone) => (ears++, void (gone = f)), removeEventListener: () => void ears-- };
    const spec = { vendorId: 1, productId: 2, interface: 0, endpoint: 1, packet: 64, sendMs: 50, words: { other: "", taken: "" } };
    const f = await installer(lastPartRoute({}, { open: (told) => openUsb(usb, spec, told) }));
    await toSend(f);
    gone({ device: {} });
    expect(f.found).toBe(true);
    gone({ device: d });
    expect([f.found, f.walk.at, f.said?.text]).toEqual([false, "find", expect.stringContaining("unplugged or switched off")]);
    await f.find();
    f.go("file");
    expect(ears).toBe(0);
    // and by the route's own word, where `open` says nothing
    let told: () => void = () => undefined;
    const h = await installer(lastPartRoute({}, { whenGone: (t) => (told = t) }));
    await toSend(h), told();
    expect(h.found).toBe(false);
  });
});

describe("a reload in the last part", () => {
  const left = async (way: Way | null, more: Partial<Route<any>> = {}) => {
    store.set("last-part-unit:half-written", "last");
    if (way) store.set("last-part-unit:way", way);
    const { link } = page(), f = await installer(lastPartRoute({}, more), link);
    return { f, link };
  };
  it("shows the step that says to leave the power on, the way it was going, and nothing else can be done", async () => {
    const { f, link } = await left("off");
    expect([f.job.held, f.walk.at, f.way, link.powerOn, await link.connect()]).toEqual([true, "send", "off", expect.any(String), false]);
    f.go("find"), f.next(), f.finish(), f.again(), f.begin("on", true);
    expect([f.walk.at, f.practice, f.way]).toEqual(["send", false, "off"]);
  });
  it("it finished: on to the last step, and nothing of it is remembered", async () => {
    const { f, link } = await left("on");
    f.job.release(true);
    f.next();
    expect([f.walk.at, f.job.hurt, store.size, link.holds]).toEqual(["check", false, 0, null]);
    f.go("find"); // what the steps before held isn't there any more
    expect([f.walk.at, f.past, f.walk.missing("risk").length]).toEqual(["choose", false, 1]);
  });
  it("it didn't: from the first step, the same way, to the end", async () => {
    const { f } = await left("off");
    f.job.release(false);
    f.again();
    expect([f.walk.at, f.way, f.walk.open("own")]).toEqual(["choose", "off", false]);
    f.next(), f.walk.tick("risk", true), f.next(), f.walk.tick("own", true), f.next(), await f.choose(file), f.next();
    await f.find();
    expect([f.found, f.mustGo]).toEqual([false, true]);
    f.wasOff();
    await f.find(), f.next(), await f.send(), f.next();
    expect([f.walk.at, f.job.hurt]).toEqual(["check", false]);
  });
  it("it starts normally, or its owner has said so in another tab: the first step", async () => {
    const one = await left("on"), two = await installer(lastPartRoute());
    expect(two.walk.at).toBe("send");
    one.f.job.release("starts");
    await until(() => !two.job.held);
    expect([one.f.walk.at, one.f.past, one.link.holds, two.walk.at, two.past]).toEqual(["choose", false, null, "choose", false]);
  });
  it("a tab on the pretend unit says it too, and leads there", async () => {
    const { link } = page(), f = await installer(lastPartRoute(), link);
    f.begin("on", true);
    store.set("last-part-unit:way", "off");
    storage.setItem("last-part-unit:half-written", "last");
    await until(() => link.powerOn);
    expect([f.job.held, link.powerOn]).toEqual([false, expect.stringContaining("power must stay on")]);
    f.begin("on", false);
    await until(() => f.job.held);
    expect([f.walk.at, f.way, f.job.warns]).toEqual(["send", "off", false]);
  });
});

describe("finishing an install that broke off", () => {
  const breaks = () => { let first = true; return () => (first ? ((first = false), 2) : Infinity); };
  it("goes the way it was going, also in a browser that keeps nothing", async () => {
    for (const keeps of [true, false]) {
      store.clear();
      if (!keeps) put("localStorage", { getItem: () => null, setItem: () => { throw new Error("off"); }, removeItem: () => { throw new Error("off"); } });
      const f = await installer(lastPartRoute({ dieAt: breaks() }));
      await toSend(f, "off"), await f.send();
      expect([f.job.broke, f.way]).toEqual([true, "off"]);
      f.begin("on", true); // practising in between
      f.finish();
      expect([f.way, f.practice, f.asks]).toEqual(["off", false, false]);
    }
  });
  it("asks where nobody knows it", async () => {
    store.set("last-part-unit:half-written", "written");
    const f = await installer(lastPartRoute());
    f.finish();
    expect([f.asks, f.walk.missing("choose").length]).toEqual([true, 1]);
    f.next();
    expect(f.walk.at).toBe("choose");
    f.begin("on");
    f.next();
    expect([f.asks, f.walk.at]).toEqual([false, "risk"]);
  });
  it("an attempt that wrote nothing doesn't change which way broke off", async () => {
    store.set("last-part-unit:half-written", "written"), store.set("last-part-unit:way", "off");
    const f = await installer(lastPartRoute({ dieAt: () => -1 }));
    f.wasOff();
    await toSend(f, "on"), await f.send();
    expect([f.job.state, f.mustGo]).toEqual([expect.objectContaining({ is: "failed", written: false }), true]); // the start went out, so it must be off once more
    f.finish();
    expect(f.way).toBe("off");
  });
  it("the unit is spoken to only after a power cycle: also after a reload and in another tab, by the page's eyes or its owner's word", async () => {
    let asked = 0, told: () => void = () => undefined;
    const make = (more: Partial<Route<any>> = {}) => installer(lastPartRoute({ dieAt: breaks() }, { greet: async () => (asked++, null), whenGone: (t) => (told = t), goneIsOff: true, ...more }));
    const a = await make(), b = await make();
    await toSend(a), await a.send();
    expect([asked, a.mustGo, b.mustGo]).toEqual([1, true, true]);
    await until(() => !b.job.elsewhere);
    const c = await make({ whenGone: undefined }); // loaded after it, and a browser that can't see it go
    for (const f of [b, c]) {
      await toFind(f), await f.find();
      expect([f.found, f.said?.bad, asked]).toEqual([false, true, 1]);
    }
    c.wasOff(), await c.find();
    expect([c.found, asked]).toEqual([true, 2]);
    const d = await make();
    await toFind(d), told(), await d.find();
    expect([d.found, asked]).toEqual([true, 3]);
    // a file on a card: the unit has nothing to do with it
    expect((await make({ powerCycle: false })).mustGo).toBe(false);
  });
});

describe("another tab's install", () => {
  it("is known in practice too: nothing is found, connected or begun there, and it is over when that tab says so", async () => {
    const route = lastPartRoute({ blockMs: 15 }), a = await installer(route), { link } = page(), b = await installer(lastPartRoute({ blockMs: 12 }), link);
    await toSend(b, "on", true);
    await toSend(a);
    const go = a.send(), practice = b.send(); // the pretend one runs meanwhile, and doesn't hide it
    await until(() => b.job.elsewhere);
    expect([b.job.running, link.holds]).toEqual([true, "the pretend install is running"]);
    await practice;
    expect([b.busy, link.powerOn, await link.connect()]).toEqual([true, "another tab of this page is writing a firmware", false]);
    await go;
    await until(() => !b.job.elsewhere);
    expect([b.busy, link.holds]).toEqual([false, null]);
  });
});

describe("what waits when the port is changed", () => {
  const rig = async (gone = false) => {
    const midi = new FakeMidi();
    for (const id of ["a", "b"]) midi.plug(id, id);
    const link = new Link({ name: `wait${n++}`, log: new Log(() => ({ text: "x" })), begin: () => () => undefined, session: (p) => new Session(p, { message: Uint8Array.from(PING), match: (m) => (m[1] === 2 ? 1 : undefined) }, 60) }, async () => midi);
    open.push(() => link.stop());
    await link.connect(), await link.ports!.choose("input", "a"), await link.ports!.choose("output", "a");
    const s = link.session!, got = (id: string) => midi.outs.get(id)!.got.map((x) => x.d[1]);
    const slow = s.run((x) => x(Uint8Array.of(0xf0, 7, 0xf7), () => undefined)).catch((e: unknown) => e);
    midi.ins.get("a")!.feed([0xf0, 2, 0xf7]);
    await wait(1);
    const store = s.run((x) => x(Uint8Array.of(0xf0, 0x33, 0xf7), () => 1), { key: "store" }).catch((e: unknown) => e);
    expect([got("a"), gone]).toEqual([[1, 7], gone]);
    return { midi, link, s, got, slow, store };
  };
  it("another port: it fails, and never reaches the other unit", async () => {
    for (const slowly of [false, true]) {
      const { midi, link, s, got, slow, store } = await rig(), p = link.ports!;
      // a browser that opens slowly, and tells of the opening before it is done
      const b = midi.outs.get("b") as { connection?: string; open?: () => Promise<unknown> };
      if (slowly) b.open = async () => { await wait(5); b.connection = "open"; midi.ears.forEach((e) => e({})); };
      await p.choose("input", "b"), await p.choose("output", "b"), await wait(15);
      expect([await store, await slow]).toEqual([expect.any(PortBack), expect.any(NoAnswer)]);
      const next = s.run(async (x) => x(Uint8Array.of(0xf0, 0x34, 0xf7), () => 1));
      await wait(1);
      midi.ins.get("b")!.feed([0xf0, 2, 0xf7]), await wait(1), midi.ins.get("b")!.feed([0xf0, 9, 0xf7]);
      await next;
      expect([got("a"), got("b")]).toEqual([[1, 7], [1, 0x34]]);
    }
  });
  it("a job whose ping was out already doesn't reach it either, though the old unit answers between the two choices; polling goes on there", async () => {
    const { midi, link, s, got, slow } = await rig(), p = link.ports!, feed = async (id: string, ...m: number[]) => { midi.ins.get(id)!.feed([0xf0, ...m, 0xf7]); await wait(1); };
    await slow; // unanswered: the next one asks who is there first
    const write = s.run((x) => x(Uint8Array.of(0xf0, 0x33, 0xf7), () => 1)).catch((e: unknown) => e), poll = s.run((x) => x(Uint8Array.of(0xf0, 0x34, 0xf7), () => 1), { low: true });
    await wait(1);
    await p.choose("output", "b");
    const sofar = got("a").length;
    await feed("a", 2);
    expect([s.status.phase, got("b")]).toEqual(["checking", [1]]);
    await p.choose("input", "b");
    await feed("b", 2), await feed("b", 2), await feed("b", 9);
    expect([await write, await poll, got("a").length, got("b")]).toEqual([expect.any(PortBack), 1, sofar, [1, 1, 0x34]]);
  });
  it("the same port, gone and back: it failed when the port went, and nothing old goes out afterwards", async () => {
    const { midi, s, got, store } = await rig(true), u = [midi.ins.get("a")!, midi.outs.get("a")!] as const;
    midi.unplug("a"), await wait(1);
    expect(await store).toBeInstanceOf(Error);
    midi.ins.set("a", u[0]), midi.outs.set("a", u[1]), midi.ears.forEach((e) => e({})), await wait(80);
    expect([s.status.phase, got("a")]).toEqual(["checking", [1, 7]]);
  });
  it("a page that only wants its unit asked again keeps what waits", async () => {
    const { midi, s, got, store } = await rig();
    s.recheck();
    await wait(70); // the one before has given up
    midi.ins.get("a")!.feed([0xf0, 2, 0xf7]), await wait(1), midi.ins.get("a")!.feed([0xf0, 9, 0xf7]);
    expect([await store, got("a")]).toEqual([1, [1, 7, 1, 0x33]]);
  });
});

describe("a part of a file in the unit, though nothing was written", () => {
  const FW = (d: number[]) => d[2] === 0x55;
  /** a SysEx install that is under way, three of its six messages out */
  const half = async (waitMs = 30) => {
    const p = page(), f = await installer(sysexRoute(() => p.link, { waitMs }), p.link);
    await p.connect(), await toSend(f);
    const from = p.heard().length, go = f.send();
    await until(() => f.job.state.is === "running" && f.job.state.confirmed === 3);
    return { ...p, f, go, since: () => p.heard().slice(from) };
  };
  it("stopped: nothing goes to the unit, neither a file nor a ping, by whatever step, until it was off", async () => {
    const { f, go, since, link } = await half();
    f.job.stop(true), await go;
    expect([f.job.state, f.job.hurt, f.job.broke, f.job.sentPart, f.mustGo]).toEqual([expect.objectContaining({ is: "failed", written: false, stopped: true }), false, false, true, true]);
    f.again(), await f.find();
    expect([f.found, f.said?.text]).toEqual([false, expect.stringContaining("Switch the unit off first")]);
    f.go("file"), await wait(40);
    f.begin("on", true), await wait(20); // practising
    f.begin("on", false), await wait(20);
    expect([since(), link.hushed]).toEqual([sysex.slice(0, 3), expect.stringContaining("switched off first")]);
    f.wasOff();
    await until(() => link.linked);
    expect([f.mustGo, [...store.keys()].filter((k) => /begun|half/.test(k))]).toEqual([false, []]);
    await toSend(f), await f.send();
    expect([f.job.state.is, since().filter(FW)]).toEqual(["done", [...sysex.slice(0, 3), ...sysex]]);
  });
  it("unplugged half-way: the same", async () => {
    const { f, go, midi } = await half(), u = [midi.ins.get("a")!, midi.outs.get("a")!] as const;
    midi.unplug("a"), await go;
    midi.ins.set("a", u[0]), midi.outs.set("a", u[1]), midi.ears.forEach((e) => e({})), await wait(40);
    expect([f.job.state, f.mustGo, u[1].got.filter((x) => !FW(x.d)).length]).toEqual([expect.objectContaining({ written: false }), true, u[1].got.length - 3]);
  });
  it("the page gone half-way: it is remembered before the first message goes out, and the next page and other tabs keep quiet", async () => {
    const seen: (string | undefined)[] = [], p = page(), out = p.midi.outs.get("a")!, real = out.send.bind(out);
    out.send = (d, at) => (FW([...d]) && seen.push(store.get("sysex-unit:begun")), real(d, at));
    const f = await installer(sysexRoute(() => p.link, { waitMs: 30 }), p.link);
    await p.connect(), await toSend(f);
    expect(store.has("sysex-unit:begun")).toBe(false); // finding it sent nothing
    const go = f.send();
    await until(() => f.job.state.is === "running" && f.job.state.confirmed === 3);
    p.link.stop(), await go;
    expect(seen).toEqual(["yes", "yes", "yes"]);
    const q = page(undefined, p.midi), g = await installer(sysexRoute(() => q.link), q.link), from = p.heard().length;
    await q.connect(), await wait(40);
    expect([g.mustGo, g.canSayOff, q.link.hushed, p.heard().length]).toEqual([true, true, expect.stringContaining("switched off first"), from]);
    await g.job.runs(); // or it was put right some other way
    await until(() => q.link.linked);
    expect(g.mustGo).toBe(false);
  });
  it("in a browser that keeps nothing it is remembered as long as the page is open", async () => {
    put("localStorage", { getItem: () => null, setItem: () => { throw new Error("off"); }, removeItem: () => { throw new Error("off"); } });
    const { f, go } = await half(5);
    f.job.stop(true), await go;
    expect(f.mustGo).toBe(true);
    f.wasOff();
    expect(f.mustGo).toBe(false);
  });
  it("where nothing went out nothing is owed, nor on the pretend unit, nor by a card", async () => {
    const f = await installer(lastPartRoute({}, { send: async () => ({ is: "failed", confirmed: 0, written: false, stopped: false, why: "Another unit." }) }));
    await toSend(f), await f.send();
    expect([f.mustGo, f.job.sentPart, store.has("last-part-unit:begun")]).toEqual([false, false, false]);
    const fails = async () => ({ is: "failed", confirmed: 2, written: false, stopped: false, why: "Gone." }) as const, card = await installer(lastPartRoute({}, { name: "card", powerCycle: false, send: fails }));
    await toSend(card), await card.send();
    expect([card.mustGo, store.has("card:begun")]).toEqual([false, false]);
    const demo = await installer(sysexRoute(() => page().link));
    await toFind(demo, "on", true), demo.pull = true, await demo.find(), demo.next(), await demo.send();
    expect([demo.job.state.is, demo.job.sentPart, demo.mustGo, store.has("sysex-unit:begun")]).toEqual(["failed", true, false, false]);
  });
});

describe("the real unit, while this tab does something else", () => {
  it("practising doesn't end the quiet that a broken install needs", async () => {
    store.set("sysex-unit:half-written", "written"), store.set("sysex-unit:way", "on");
    const { link, heard, connect } = page(), f = await installer(sysexRoute(() => link), link);
    await connect();
    f.begin("on", true), await wait(40);
    expect([f.practice, f.mustGo, f.canSayOff, link.hushed, heard()]).toEqual([true, false, true, expect.stringContaining("switched off first"), []]);
    f.wasOff();
    await until(() => link.linked);
    f.begin("on", false); // and the word holds in both
    expect(f.mustGo).toBe(false);
  });
  it("nor the one after a whole install, until its owner says that it runs", async () => {
    const { link, heard, connect } = page(), f = await installer(sysexRoute(() => link), link);
    await connect(), await toSend(f), await f.send();
    const from = heard().length;
    f.begin("on", true), await wait(30), f.begin("on", false), await wait(30);
    expect([heard().length - from, link.hushed]).toEqual([0, expect.stringContaining("starting")]);
    f.ask();
    await until(() => link.linked);
  });
  it("a unit found here before another tab wrote to it is let go of, and not sent to before it was off if that broke", async () => {
    for (const dies of [true, false]) {
      store.clear();
      let sends = 0, closed = 0;
      const good = lastPartRoute(), a = await installer(lastPartRoute({ dieAt: () => (dies ? 2 : Infinity), blockMs: 10 }));
      const b = await installer(lastPartRoute({}, { close: () => void closed++, send: (...x) => (sends++, good.send(...x)) }));
      await toSend(b), await toSend(a);
      const go = a.send();
      await until(() => b.job.elsewhere);
      expect([b.found, closed]).toEqual([false, 1]);
      await go, await until(() => !b.job.elsewhere, 4000);
      expect([b.found, b.walk.at, b.mustGo, b.said?.text]).toEqual([false, "find", dies, expect.stringContaining("Another tab")]);
      await b.send();
      expect(sends).toBe(0);
    }
  });
  it("not even where this tab hasn't heard of the other's install, or had the browser's list open", async () => {
    let sends = 0, greets = 0, pick: () => void = () => undefined;
    const b = await installer(lastPartRoute({}, { send: async () => (sends++, { is: "done" }), greet: async () => (greets++, null) }));
    await toSend(b);
    store.set("last-part-unit:half-written", "written"); // without a word to it
    await b.send();
    expect([sends, b.found]).toEqual([0, false]);
    store.clear();
    const c = await installer(lastPartRoute({}, { open: () => new Promise((r) => (pick = () => r({ send: async () => undefined, receive: async () => null, close: async () => undefined }))), greet: async () => (greets++, null) }));
    await toFind(c);
    const looking = c.find();
    store.set("last-part-unit:half-written", "written"), pick(), await looking;
    expect([c.found, greets, c.said?.text]).toEqual([false, 1, expect.stringContaining("Switch the unit off first")]);
  });
  it("another tab that is connected over MIDI says nothing while this one writes by another road, nor after a break until the unit was off", async () => {
    const { link, heard, connect } = page(), b = await installer(lastPartRoute(), link), a = await installer(lastPartRoute({ blockMs: 15, dieAt: () => 4 }));
    await connect(), await toSend(a);
    const go = a.send();
    await until(() => b.job.elsewhere), await wait(5);
    const from = heard().length;
    await wait(40), await go, await until(() => !b.job.elsewhere, 4000), await wait(30);
    expect([heard().length - from, link.hushed]).toEqual([0, expect.stringContaining("switched off first")]);
    b.wasOff();
    await until(() => link.linked);
    const again = await installer(lastPartRoute({ blockMs: 15 }));
    again.wasOff(), await toSend(again);
    const whole = again.send();
    await until(() => link.hushed === "another tab of this page is writing a firmware");
    await whole, await until(() => link.linked, 4000); // asked again by itself
  });
  it("a cable that came out isn't a unit that was off, except where the cable is its power", async () => {
    for (const goneIsOff of [false, true]) {
      store.clear();
      let told: () => void = () => undefined;
      const f = await installer(lastPartRoute({ dieAt: () => 2, blockMs: 10 }, { whenGone: (t) => (told = t), goneIsOff }));
      await toSend(f);
      const go = f.send();
      await wait(15), told(), await go;
      expect([f.job.state, f.mustGo]).toEqual([expect.objectContaining({ is: "failed", written: true }), !goneIsOff]);
      told();
      expect(f.mustGo).toBe(!goneIsOff);
      f.again(), await f.find();
      expect(f.found).toBe(goneIsOff);
      if (!goneIsOff) f.wasOff(), await f.find(), expect(f.found).toBe(true);
    }
  });
});

describe("a unit that takes its firmware while it runs, and must stay on after a break", () => {
  /** a page on such a unit. `cut`: its cable comes out as block n arrives, before or after the unit has written it */
  function rig(p = page(), u = new RunningUnit()) {
    const ports = [p.midi.ins.get("a")!, p.midi.outs.get("a")!] as const, real = ports[1].send.bind(ports[1]), cut = { at: -1, after: false };
    const plug = async (on: boolean) => { if (on) p.midi.ins.set("a", ports[0]), p.midi.outs.set("a", ports[1]), p.midi.ears.forEach((e) => e({})); else p.midi.unplug("a"); await wait(); };
    ports[1].send = (d, at) => {
      real(d, at);
      const now = d[2] === 0x68 && d[3] === cut.at;
      if (now && !cut.after) return void (cut.at = -1, p.midi.unplug("a"));
      const a = u.hears(d);
      if (now) return void (cut.at = -1, p.midi.unplug("a"));
      if (a) queueMicrotask(() => ports[0].feed(a));
    };
    return { ...p, u, cut, plug, pings: () => ports[1].got.filter((x) => !isUpdate(x.d)).length };
  }
  const stays = expect.stringContaining("needs the file once more"), whole = [0, 1, 2, 3, 4, 5];

  it("a break at every block: it is kept on and quiet, the file goes in again from its first block, and it starts", async () => {
    for (const after of [false, true]) for (let n = 0; n < PARTS; n++) {
      store.clear();
      const r = rig(), f = await installer(runningRoute(() => r.link), r.link);
      await r.connect(), await toSend(f);
      Object.assign(r.cut, { at: n, after });
      await f.send();
      expect([f.job.state, f.job.held, f.mustGo, f.canSayOff, f.mustStay], `${n} ${after}`).toEqual([expect.objectContaining({ is: "failed", written: true, confirmed: n }), false, false, false, true]);
      expect([r.link.powerOn, r.link.holds, store.get("running-unit:half-written"), store.has("running-unit:begun")]).toEqual([stays, null, "written", false]);
      const quiet = r.pings();
      await r.plug(true), await wait(20);
      expect([r.pings(), r.link.hushed]).toEqual([quiet, stays]);
      f.again(), await f.find(), f.next();
      r.u.written.length = 0;
      await f.send();
      expect([f.job.state.is, r.u.written, f.mustStay, r.link.powerOn, r.u.cuts]).toEqual(["done", whole, false, null, 0]);
      r.u.off(), r.u.on();
      expect(r.u.runs).toBe("ours");
      f.next(), f.ask();
      await until(() => r.link.linked);
    }
  });
  it("a sender or a route that says its owner must say how it ended is not heard: he need not", async () => {
    const r = rig(), f = await installer(runningRoute(() => r.link, {}, { keepOnFrom: 0, send: async (_u, _i, w) => (w.progress?.(2, PARTS), { is: "failed", confirmed: 2, written: true, stopped: false, keepOn: true, why: "gone" }) }), r.link);
    await r.connect(), await toSend(f), await f.send();
    expect([f.job.held, f.mustStay]).toEqual([false, true]);
  });
  it("loaded again: it connects, says nothing to the unit, and leads to the end the way it was going", async () => {
    const r = rig(), f = await installer(runningRoute(() => r.link), r.link);
    await r.connect(), await toSend(f, "off");
    r.cut.at = 3, await f.send();
    r.link.stop(), await r.plug(true);
    const q = page(undefined, r.midi), g = await installer(runningRoute(() => q.link), q.link), from = r.pings();
    expect([g.mustStay, g.job.held, q.link.powerOn, q.link.holds]).toEqual([true, false, stays, null]);
    await q.connect(), await wait(30);
    expect([r.pings() - from, q.link.hushed, q.link.linked]).toEqual([0, stays, false]);
    g.finish();
    expect([g.way, g.asks]).toEqual(["off", false]);
    g.next(), g.walk.tick("risk", true), g.next(), g.walk.tick("own", true), g.next(), await g.choose(file), g.next(), await g.find(), g.next(), await g.send();
    r.u.off(), r.u.on();
    expect([g.job.state.is, g.mustStay, r.u.runs]).toEqual(["done", false, "original"]);
  });
  it("a second tab says it too, also while it practises or stands at its last step, and its owner may say there that it is over", async () => {
    const r = rig(), a = await installer(runningRoute(() => r.link), r.link), two = page(), b = await installer(runningRoute(() => two.link), two.link);
    b.begin("on", true);
    await r.connect(), await toSend(a), r.cut.at = 2, await a.send();
    await until(() => b.mustStay);
    expect([b.practice, two.link.powerOn, b.job.hurt]).toEqual([true, stays, false]);
    expect(await b.job.runs(true)).toBe(true);
    await until(() => !r.link.powerOn); // told a moment later
    expect([b.mustStay, two.link.powerOn, r.link.powerOn, b.practice]).toEqual([false, null, null, true]);
  });
  it("while another tab writes to it, that is what is said, and no step in between has it said that its power may be cut", async () => {
    const r = rig(), a = await installer(runningRoute(() => r.link, { blockMs: 15 }), r.link), two = page(), b = await installer(runningRoute(() => two.link), two.link), said: (string | null)[] = [];
    await r.connect(), await toSend(a);
    const go = a.send();
    await until(() => b.job.elsewhere);
    two.link.on(() => void (said.at(-1) !== two.link.powerOn && said.push(two.link.powerOn)));
    r.cut.at = 4, await go;
    await until(() => b.mustStay, 4000);
    expect(said.filter((x) => x === null)).toEqual([]);
    expect([two.link.powerOn, b.busy]).toEqual([stays, false]);
  });
  it("switched off all the same: it comes up in its update mode, and the same steps bring it back", async () => {
    const r = rig(), f = await installer(runningRoute(() => r.link), r.link);
    await r.connect(), await toSend(f), r.cut.at = 3, await f.send(), await r.plug(true);
    r.u.off();
    f.again(), await f.find();
    expect([f.found, f.said?.text, f.mustStay]).toEqual([false, "The unit doesn't answer. Nothing was changed. Keep the unit switched on.", true]);
    r.u.on();
    expect(r.u.runs).toBe("update mode");
    await f.find(), f.next(), await f.send();
    r.u.off(), r.u.on();
    expect([f.job.state.is, r.u.runs, f.mustStay]).toEqual(["done", "ours", false]);
  });
  it("ours over ours: its answer proves nothing until the unit was off and on, by its owner's word or because the other firmware answered in between", async () => {
    const r = rig(), f = await installer(runningRoute(() => r.link), r.link);
    r.u.runs = "ours";
    const install = async (way: Way) => { await toSend(f, way), await f.send(), expect(f.job.state.is).toBe("done"), f.next(), f.ask(); };
    await r.connect(), await install("on");
    f.hears(true);
    expect([f.proof(null), f.proof(true), f.proof(false)]).toEqual([null, "before", "other"]);
    f.restarted();
    expect(f.proof(true)).toBe("yes");
    await install("on"); // the word was of the install before
    expect(f.proof(true)).toBe("before");
    await install("off");
    f.hears(true), expect([f.proof(true), f.proof(false)]).toEqual(["other", "before"]);
    f.hears(null), f.hears(false);
    expect(f.proof(false)).toBe("yes");
    f.begin("on", true);
    expect(f.proof(true)).toBe("yes"); // the pretend unit is started anew
  });
  it("an older build of ours is not the one that was sent, and proves by answering in between that the unit was off and on", async () => {
    const r = rig(), f = await installer(runningRoute(() => r.link), r.link);
    r.u.runs = "ours";
    const install = async (way: Way) => { await toSend(f, way), await f.send(), expect(f.job.state.is).toBe("done"), f.next(), f.ask(); };
    await r.connect(), await install("on");
    expect([f.proof(true, true), f.proof(true, false), f.proof(true, null), f.proof(false, false)]).toEqual(["before", "other", null, "other"]);
    f.hears(true, null), f.hears(true, true);
    expect(f.proof(true, true)).toBe("before"); // not known yet is no other one
    f.hears(true, false);
    expect(f.proof(true, true)).toBe("before"); // it is still the old one that runs
    f.hears(true, true);
    expect(f.proof(true, true)).toBe("yes");
    expect(f.proof(true, false)).toBe("other"); // never, whatever its owner says
    await install("off"); // going back, any build of ours is the wrong one
    expect([f.proof(true, true), f.proof(true, false), f.proof(true, null), f.proof(false)]).toEqual(["other", "other", "other", "before"]);
  });
  it("what ran when it was sent, by the route's word: the new one's answer is proof, of that install only, and not after one that broke off", async () => {
    let other = true;
    const asked: unknown[] = [], r = rig(), f = await installer(runningRoute(() => r.link, {}, { ranOther: (u, way) => (asked.push(!!u, way), other) }), r.link);
    const install = async (way: Way) => { await toSend(f, way), await f.send(), f.next(), f.ask(); };
    await r.connect(), await install("on");
    expect([asked, f.proof(true)]).toEqual([[true, "on"], "before"]); // nothing has answered yet
    f.hears(false);
    expect(f.proof(false)).toBe("other");
    f.hears(true);
    expect(f.proof(true)).toBe("yes");
    other = false, await install("on"), f.hears(true);
    expect(f.proof(true)).toBe("before");
    other = true, asked.length = 0, await toSend(f), r.cut.at = 3, await f.send();
    expect([f.job.state.is, asked]).toEqual(["failed", []]);
    f.hears(true);
    expect(f.proof(true)).toBe("before");
    f.begin("on", true), await f.choose(null), f.walk.tick("risk", true), f.walk.tick("own", true), await f.find(), await f.send();
    expect(asked).toEqual([]); // nor is it asked of the pretend unit
  });
  it("a route that fails to say what ran: the install is over all the same, the page is free, and its owner is asked", async () => {
    const r = rig(), f = await installer(runningRoute(() => r.link, {}, { ranOther: () => { throw new Error("oops"); } }), r.link);
    await r.connect(), await toSend(f), await f.send();
    expect([f.job.state.is, f.busy, f.found, r.link.powerOn]).toEqual(["done", false, false, null]);
    f.next(), f.ask(), f.hears(true);
    expect([f.walk.at, f.proof(true)]).toEqual(["check", "before"]);
  });
  it("a unit that stays silent: which way it went is known after a reload, whatever is chosen on the page, until it has answered for it", async () => {
    const r = rig(), silent = { silent: true }, f = await installer(runningRoute(() => r.link, {}, silent), r.link);
    await r.connect(), await toSend(f, "off"), await f.send();
    expect([f.job.unasked, store.get("running-unit:way")]).toEqual([true, "off"]);
    f.begin("on");
    expect([f.way, f.proof(true), f.proof(false)]).toEqual(["on", "other", "before"]);
    const g = await installer(runningRoute(() => r.link, {}, silent));
    expect([g.way, g.proof(true), g.proof(false)]).toEqual(["on", "other", "before"]);
    g.restarted();
    expect([g.proof(true), g.proof(false)]).toEqual(["other", "yes"]);
    expect([await g.runs(), g.job.unasked, store.has("running-unit:way")]).toEqual([true, false, false]);
    store.set("running-unit:half-written", "sent"); // from a page that kept no way
    expect((await installer(runningRoute(() => r.link, {}, silent))).proof(true)).toBe(null);
  });
  it("the tab where it broke off says no more to leave it on, once it was finished in another tab or some other way", async () => {
    for (const how of ["tab", "word"]) {
      store.clear();
      const r = rig(), a = await installer(runningRoute(() => r.link), r.link);
      await r.connect(), await toSend(a), r.cut.at = 2, await a.send();
      expect(a.job.state.is).toBe("failed");
      if (how === "word") await a.runs(true);
      else {
        r.link.stop(), await r.plug(true);
        const q = page(undefined, r.midi), b = await installer(runningRoute(() => q.link), q.link);
        await q.connect(), await toSend(b);
        expect(a.job.state.is, "not before").toBe("failed");
        await b.send(), expect(b.job.state.is).toBe("done");
      }
      await until(() => a.job.state.is === "none"), await wait(20);
      await until(() => !r.link.powerOn); // here a tab hears its own word too, and takes itself for another one for a second
      expect([a.mustStay, r.link.powerOn, a.walk.at, a.said]).toEqual([false, null, "choose", { text: expect.stringContaining("finished since"), bad: false }]);
    }
  });
  it("nothing leads towards switching it off: the step, the way back to it and a unit that wasn't found are named without an update mode", async () => {
    const r = rig(), f = await installer(runningRoute(() => r.link), r.link);
    await r.connect(), await toSend(f);
    expect([f.findTitle, f.backLabel, r.link.holds]).toEqual(["Find the unit", "Back to finding the unit", expect.stringContaining('a step before "Find the unit"')]);
    const usb = await installer(runningRoute(() => r.link, {}, { midi: false, open: async () => null }));
    await toFind(usb), await usb.find();
    expect([usb.found, usb.said?.text]).toEqual([false, expect.stringMatching(/^No unit was chosen\. (?!.*update mode)/)]);
  });
  it("on the pretend unit nothing is kept, and in a browser that keeps nothing the page still knows", async () => {
    const r = rig(), f = await installer(runningRoute(() => r.link), r.link);
    await toFind(f, "on", true), f.pull = true, await f.find(), f.next(), await f.send();
    expect([f.job.state, f.mustStay, r.link.powerOn, store.size]).toEqual([expect.objectContaining({ is: "failed", confirmed: 2 }), false, null, 0]);
    put("localStorage", { getItem: () => null, setItem: () => { throw new Error("off"); }, removeItem: () => { throw new Error("off"); } });
    const q = rig(), g = await installer(runningRoute(() => q.link), q.link);
    await q.connect(), await toSend(g), q.cut.at = 1, await g.send();
    expect([g.mustStay, q.link.powerOn]).toEqual([true, stays]);
  });
});

describe("the step that finds the unit", () => {
  it("has the words it always had, or the route's own, also where the page says what holds the unit", async () => {
    const { link, connect } = page(), named = (more: Partial<Route<any>>) => installer(sysexRoute(() => link, {}, more), link), names = (f: Installer<any>) => [f.findTitle, f.backLabel];
    await connect();
    const f = await named({ findTitle: "Say hello" });
    await toFind(f), await f.find();
    expect(link.holds).toContain('a step before "Say hello"');
    f.go("file");
    expect([names(f), names(await named({ findTitle: "Say hello", backLabel: "Once more" })), names(await named({}))]).toEqual([["Say hello", 'Back to "Say hello"'], ["Say hello", "Once more"], ["Update mode", "Back to update mode"]]);
    const usb = await installer(lastPartRoute({}, { open: async () => null }));
    await toFind(usb), await usb.find();
    expect(usb.said?.text).toBe("No unit was chosen. If the list was empty, the unit isn't in its update mode yet.");
  });
});

describe("a line that hears what the unit answers", () => {
  const rig = async () => { const p = page(); await p.connect(); p.link.hush("a job"); await wait(5); return { ...p, line: p.link.line()!, feed: (...d: number[]) => p.midi.ins.get("a")!.feed(d) }; };
  it("gives each message with the time it came, waits no longer than it was told to, and drains", async () => {
    const { line, feed, heard } = await rig(), before = performance.now();
    feed(0xf0, 9, 0xf7);
    await wait(15);
    const got = await line.receive(50);
    expect([[...got!.m], got!.at >= before && got!.at < performance.now() - 5]).toEqual([[0xf0, 9, 0xf7], true]);
    expect([await line.receive(10), await line.receive(0)]).toEqual([null, null]);
    const next = line.receive(1000);
    feed(0xf0, 8, 0xf7);
    expect([...(await next)!.m]).toEqual([0xf0, 8, 0xf7]);
    feed(0xf0, 7, 0xf7), line.drain();
    expect(await line.receive(5)).toBe(null);
    line.send(Uint8Array.of(0xf0, 0x33, 0xf7));
    expect(heard().at(-1)).toEqual([0xf0, 0x33, 0xf7]);
    line.close(), feed(0xf0, 6, 0xf7);
    expect(await line.receive(5)).toBe(null);
  });
  it("the time is when a message came, not when a busy page got round to it, unless the browser's time can't be right", async () => {
    const { line, midi } = await rig(), a = midi.ins.get("a")!, came = performance.now() - 80;
    a.feed([0xf0, 9], came - 5), a.feed([0xf7], came);
    expect((await line.receive(5))!.at).toBe(came);
    for (const wrong of [0, performance.now() + 60_000]) {
      const before = performance.now();
      a.feed([0xf0, 9, 0xf7], wrong);
      const { at } = (await line.receive(5))!;
      expect(at >= before && at <= performance.now()).toBe(true);
    }
  });
  it("a port that goes ends the waiting at once, and the line stays lost when it comes back", async () => {
    const { line, feed, midi, link } = await rig(), u = [midi.ins.get("a")!, midi.outs.get("a")!] as const, t = performance.now();
    feed(0xf0, 9, 0xf7), await line.receive(5);
    const next = line.receive(5000).catch((e: Error) => e.message);
    midi.unplug("a");
    expect([await next, performance.now() - t < 1000]).toEqual(["The MIDI port has gone.", true]);
    expect(link.line()).toBe(null);
    midi.ins.set("a", u[0]), midi.outs.set("a", u[1]), midi.ears.forEach((e) => e({})), await wait();
    expect(line.lost()).toBe("The MIDI port went away for a moment.");
    expect(() => line.send(Uint8Array.of(0xf0, 1, 0xf7))).toThrow("for a moment");
    await expect(line.receive(5)).rejects.toThrow("for a moment");
  });
  it("as a wire it passes over what isn't an answer, without waiting longer for that, and is closed after a silence", async () => {
    const { line, feed, midi } = await rig(), w = lineWire(line, (m) => m[1] === 9), t = performance.now();
    const meters = setInterval(() => feed(0xf0, 5, 0xf7), 3), got = w.receive(500);
    await wait(12), feed(0xf0, 9, 0xf7);
    expect([...(await got)!]).toEqual([0xf0, 9, 0xf7]);
    expect([await w.receive(30), performance.now() - t < 400]).toEqual([null, true]);
    clearInterval(meters), feed(0xf0, 9, 0xf7);
    expect(await w.receive(5)).toBe(null);
    midi.unplug("a");
    await expect(w.send(Uint8Array.of(0xf0, 1, 0xf7))).rejects.toBeInstanceOf(WireError);
    await expect(w.receive(5)).rejects.toBeInstanceOf(WireError);
  });
  it("a false OK that a busy page got round to 40 ms late doesn't pass for a real write: the block goes in again", async () => {
    const { line, midi } = await rig(), blocks = Array.from({ length: 5 }, (_, b) => Array.from({ length: PIECES }, (_, i) => b * 10 + i));
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
    try {
      let lost = 1, trial = true;
      const u = new HastyUnit({
        lost: (m) => m[3] === 3 && m[4] === 2 && lost-- > 0,
        // the browser has it on time; the page is busy whenever a false one comes, but for the trial's
        reply: (ms, answer, isFalse) => { const at = performance.now() + ms, late = isFalse && !trial ? 40 : 0; trial = false; setTimeout(() => midi.ins.get("a")!.feed(answer, at), ms + late); },
      });
      midi.outs.get("a")!.send = (d) => void setTimeout(() => u.hears(Uint8Array.from(d)), 0);
      let end: unknown = null;
      void sendToHasty(line, blocks).then((again) => (end = again), (e: unknown) => (end = e));
      for (let i = 0; i < 2000 && !end; i++) await vi.advanceTimersByTimeAsync(1);
      expect([end, u.falseOks, [...u.flash.values()]]).toEqual([[3], 2, blocks]);
    } finally {
      vi.useRealTimers();
    }
  });
});
