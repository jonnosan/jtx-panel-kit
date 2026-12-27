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
});
