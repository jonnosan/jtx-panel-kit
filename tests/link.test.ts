import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Link, type LinkOptions, TAKEN } from "../src/core/link.js";
import { Log } from "../src/core/log.js";
import { Session } from "../src/core/session.js";
import { FakeMidi } from "../src/testing/fakemidi.js";

/** What several tabs of one browser share: its storage, which tells the others, and its locks (Node has real ones). */
const store = new Map<string, string>(), tabs = new Set<(e: unknown) => void>();
const g = globalThis as unknown as Record<string, unknown>, was: Record<string, PropertyDescriptor | undefined> = {};
const put = (k: string, value: unknown) => ((was[k] ??= Object.getOwnPropertyDescriptor(g, k)), Object.defineProperty(g, k, { configurable: true, value }));
beforeEach(() => {
  store.clear(), tabs.clear();
  put("localStorage", { getItem: (k: string) => store.get(k) ?? null, removeItem: (k: string) => void store.delete(k), setItem: (k: string, v: string) => { store.set(k, v); for (const t of [...tabs]) t({ key: k, newValue: v }); } });
  put("addEventListener", (t: string, f: (e: unknown) => void) => void (t === "storage" && tabs.add(f)));
  put("isSecureContext", true);
  Object.defineProperty(navigator, "requestMIDIAccess", { configurable: true, value: async () => null });
});
afterEach(() => {
  for (const [k, d] of Object.entries(was)) (d ? Object.defineProperty(g, k, d) : delete g[k]), delete was[k];
});
const wait = (ms = 20) => new Promise((r) => setTimeout(r, ms));
let n = 0;
/** A tab on a unit that answers its ping (F0 1 F7) and counts what it hears. */
function tab(name: string, midi: FakeMidi, o: Partial<LinkOptions> = {}, access: () => Promise<FakeMidi> = async () => midi) {
  const did: string[] = [];
  const link = new Link({ name, log: new Log(() => ({ text: "x" })), begin: (s) => { did.push("begin"); void s.run(async () => 0).catch(() => undefined); return () => void did.push("ended"); }, end: () => void did.push("end"),
    session: (p) => new Session(p, { message: Uint8Array.of(0xf0, 1, 0xf7), match: (m) => (m[1] === 2 ? true : undefined) }, 50), ...o }, access);
  return { link, did };
}
function box() {
  const midi = new FakeMidi();
  midi.plug("u", "Unit");
  const out = midi.outs.get("u")!, real = out.send.bind(out);
  out.send = (d, at) => (real(d, at), void queueMicrotask(() => midi.ins.get("u")?.feed([0xf0, 2, 0xf7])));
  return { midi, heard: () => out.got.length };
}
const choose = async (l: Link) => { await l.ports!.choose("input", "u"); await l.ports!.choose("output", "u"); await wait(); };

describe("the unit a page works with", () => {
  it("connects, answers, disconnects: what was begun ends before the session does", async () => {
    const { midi } = box(), { link, did } = tab(`t${n++}`, midi);
    expect([link.words, link.silent]).toEqual(["Not connected", false]);
    expect(await link.connect()).toBe(true);
    await wait();
    expect([link.words, link.silent]).toEqual(["Choose the ports", true]);
    await choose(link);
    await link.session!.run(async () => 0);
    expect([link.linked, link.words, link.silent]).toEqual([true, "Unit", false]);
    midi.unplug("u");
    await wait();
    expect([link.words, link.silent]).toEqual(["Unit: unplugged", true]);
    await link.disconnect();
    expect([did, link.mode, link.session]).toEqual([["begin", "end", "ended"], "none", null]);
  });
  it("a browser that has no MIDI, or whose owner said no, is told in words, and what was there stays", async () => {
    const { midi } = box(), { link } = tab(`t${n++}`, midi, {}, async () => { throw new Error("denied"); });
    const unit = { name: "demo", send: () => undefined, listen: () => () => undefined, close: () => undefined };
    link.startDemo(unit);
    expect(await link.connect()).toBe(false);
    expect([link.mode, link.message]).toEqual(["demo", expect.stringContaining("did not allow MIDI")]);
    Object.defineProperty(navigator, "requestMIDIAccess", { configurable: true, value: undefined });
    expect([await link.connect(), link.message]).toEqual([false, expect.stringContaining("no Web MIDI")]);
    link.stop();
  });
  it("the demo started while the browser still asks: the late answer connects nothing", async () => {
    const { midi } = box();
    let yes: (m: FakeMidi) => void = () => undefined;
    const { link } = tab(`t${n++}`, midi, {}, () => new Promise((r) => (yes = r)));
    const asking = link.connect();
    link.startDemo({ name: "demo", send: () => undefined, listen: () => () => undefined, close: () => undefined });
    yes(midi);
    expect([await asking, link.mode]).toEqual([false, "demo"]);
    link.stop();
  });
  it("a second tab sends nothing until it takes over; the first lets go and says why", async () => {
    const name = `t${n++}`, { midi, heard } = box(), a = tab(name, midi), b = tab(name, midi);
    await a.link.connect(), await choose(a.link);
    await b.link.connect(), await choose(b.link);
    const before = heard();
    await wait(700);
    expect([b.link.elsewhere, b.link.words, b.link.silent, b.did, heard() - before]).toEqual([true, "Unit: in use by another tab", false, [], 0]);
    b.link.takeOver();
    await wait(50);
    expect([a.link.mode, a.link.message, b.link.elsewhere, b.did]).toEqual(["none", TAKEN, false, ["begin"]]);
    expect(b.link.linked).toBe(true);
    b.link.stop();
  });
  it("a tab with a long job keeps the unit, and the other is told what runs", async () => {
    const name = `t${n++}`, { midi } = box(), a = tab(name, midi), b = tab(name, midi);
    await a.link.connect(), await choose(a.link);
    await b.link.connect(), await choose(b.link);
    let end: () => void = () => undefined;
    const job = a.link.session!.job("copying the card", () => new Promise<void>((r) => (end = r)));
    await wait(700);
    b.link.takeOver();
    await wait();
    expect([a.link.mode, b.link.elsewhere, b.link.message]).toEqual(["unit", true, "It didn't let go: copying the card. Wait until that has ended."]);
    end();
    await job;
    b.link.takeOver();
    await wait(50);
    expect([a.link.mode, b.link.linked]).toEqual(["none", true]);
    b.link.stop();
  });
  it("a running job isn't cut off by connecting again or by the demo", async () => {
    const { midi } = box(), { link } = tab(`t${n++}`, midi), demo = { name: "demo", send: () => undefined, listen: () => () => undefined, close: () => undefined };
    await link.connect(), await choose(link);
    let end: () => void = () => undefined;
    const job = link.session!.job("copying a file", () => new Promise<void>((r) => (end = r)));
    await wait();
    expect([await link.connect(), link.startDemo(demo), link.mode, link.message]).toEqual([false, false, "unit", expect.stringContaining("Not now: copying a file")]);
    end();
    await job;
    expect([link.startDemo(demo), link.mode]).toEqual([true, "demo"]);
    link.stop();
  });
  it("what must reach the unit at the end goes out at once, however it ends, and nothing new begins meanwhile", async () => {
    for (const how of ["stop", "disconnect", "demo", "again"] as const) {
      const { midi } = box(), out = midi.outs.get("u")!, x: { link?: Link } = {};
      const { link } = tab(`t${n++}`, midi, { last: () => x.link!.session!.port.send(Uint8Array.of(0xf0, 9, 0xf7)) });
      x.link = link;
      await link.connect(), await choose(link);
      const s = link.session!;
      await s.run(async () => 0); // it answers
      if (how === "stop") link.stop();
      if (how === "demo") link.startDemo({ name: "d", send: () => undefined, listen: () => () => undefined, close: () => undefined });
      if (how === "again") await link.connect();
      if (how === "disconnect") {
        const going = link.disconnect();
        const late = await Promise.allSettled([s.job("a new one", async () => 0), s.run(async () => 0, { control: true })]);
        expect(late.map((r) => r.status === "rejected" && (r.reason as Error).message)).toEqual(["disconnecting", "disconnecting"]);
        await going;
      }
      expect(out.got.filter((m) => m.d[1] === 9).length, how).toBe(1);
      link.stop();
    }
  });
  it("of several tabs that wait, the one that asked gets it", async () => {
    const name = `t${n++}`, { midi } = box(), a = tab(name, midi), c = tab(name, midi), b = tab(name, midi);
    for (const t of [a, c, b]) await t.link.connect(), await choose(t.link);
    await wait(700);
    expect([c.link.elsewhere, b.link.elsewhere]).toEqual([true, true]);
    b.link.takeOver();
    await wait(600);
    expect([a.link.mode, b.link.linked, c.link.elsewhere, c.did]).toEqual(["none", true, true, []]);
    b.link.stop();
    await wait(50);
    expect(c.link.linked).toBe(true);
    c.link.stop();
  });
  it("a tab that doesn't hear is said", async () => {
    const name = `t${n++}`, { midi } = box(), a = tab(name, midi), b = tab(name, midi);
    await a.link.connect(), await choose(a.link);
    await b.link.connect(), await choose(b.link);
    await wait(700);
    tabs.clear(); // nobody hears
    b.link.takeOver();
    await wait(3100);
    expect([b.link.elsewhere, b.link.message]).toEqual([true, expect.stringContaining("doesn't answer")]);
    a.link.stop(), b.link.stop();
  }, 10_000);
  it("what `begin` adds hears of the port after the session does, also where the lock is given at once", async () => {
    const { midi } = box(), seen: string[] = [];
    const nav = Object.getOwnPropertyDescriptor(navigator, "locks") ?? Object.getOwnPropertyDescriptor(Object.getPrototypeOf(navigator), "locks");
    Object.defineProperty(navigator, "locks", { configurable: true, value: undefined });
    try {
      const { link } = tab(`t${n++}`, midi, { begin: (s) => link.ports!.watch(() => seen.push(s.status.phase)) });
      await link.connect();
      await choose(link);
      expect(seen.length).toBeGreaterThan(0);
      expect(seen).not.toContain("unplugged");
      link.stop();
    } finally { if (nav) Object.defineProperty(navigator, "locks", nav); }
  });
  it("a take-over leaves nothing in the browser's storage", async () => {
    const { midi } = box(), name = `t${n++}`, a = tab(name, midi), b = tab(name, midi);
    await a.link.connect(), await choose(a.link);
    await b.link.connect(), await wait(700);
    expect(b.link.elsewhere).toBe(true);
    b.link.takeOver();
    await wait(600);
    expect([a.link.mode, b.link.elsewhere]).toEqual(["none", false]);
    expect([...store.keys()].filter((k) => k.includes("wanted"))).toEqual([]);
    b.link.stop();
  });
  it("the page's own words, and a message that stays", async () => {
    const { midi } = box(), { link } = tab(`t${n++}`, midi, { saySeconds: 0.02, words: { denied: "No MIDI for you." } }, async () => { throw new Error("no"); });
    await link.connect();
    expect(link.message).toBe("No MIDI for you.");
    await wait(60);
    expect(link.message).toBe("");
    link.say("Read this.", true);
    await wait(60);
    expect(link.message).toBe("Read this.");
    link.say("");
    expect(link.message).toBe("");
  });
  it("while the browser waits for its owner to allow MIDI, the page says so; not when it is allowed already", async () => {
    const { midi } = box();
    let allow: (m: FakeMidi) => void = () => undefined, refuse = () => {};
    const { link } = tab(`t${n++}`, midi, {}, () => new Promise((ok, no) => { allow = ok; refuse = () => no(new Error("no")); }));
    let c = link.connect();
    expect(link.message).toBe("");
    await wait(800);
    expect(link.message).toContain("asking whether this page may use MIDI");
    allow(midi);
    expect([await c, link.message]).toEqual([true, ""]);
    link.stop();
    c = link.connect(), await wait(800), refuse();
    expect([await c, link.message.startsWith("The browser did not allow MIDI")]).toEqual([false, true]);
    const quick = tab(`t${n++}`, midi);
    await quick.link.connect(), await wait(800);
    expect(quick.link.message).toBe("");
    quick.link.stop();
  });
  it("connects in Firefox, where opening tells of a change, and opening twice never ends", async () => {
    const { midi } = box(), { link } = tab(`t${n++}`, midi), tell = () => midi.ears.forEach((e) => e({}));
    let twice = 0;
    for (const p of [midi.ins.get("u")!, midi.outs.get("u")!] as unknown as { connection: string; open(): Promise<void> }[]) {
      p.connection = "closed";
      p.open = () => {
        if (p.connection === "open") return twice++, new Promise(() => undefined);
        return wait(2).then(() => ((p.connection = "open"), tell()));
      };
    }
    await link.connect();
    await choose(link);
    await wait(60);
    await link.session!.run(async () => 0);
    expect([link.ports!.link, link.linked, twice]).toEqual(["open", true, 0]);
    link.stop();
  });
});
