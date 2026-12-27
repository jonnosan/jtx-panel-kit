import { afterEach, describe, expect, it } from "vitest";
import { Busy } from "../src/core/busy.js";
import { KeepAwake, guardJobs, holdUnit, warnOnLeave } from "../src/core/guards.js";
import { Keys, keyRules, type KeySender } from "../src/core/keys.js";
import { checkFree, freeList, NotFree } from "../src/core/memory.js";
import { MidiPorts, samePort, type MidiAccessLike, type MidiInputLike, type MidiOutputLike } from "../src/core/midi.js";
import { reportUrl } from "../src/core/report.js";
import { Monitor, from7 } from "../src/core/monitor.js";
import { Inbox, MidiReassembler, type Port, tellAll } from "../src/core/port.js";
import { NoAnswer, Refused, Session, type Exchange } from "../src/core/session.js";
import { later, resetTimers, sleep, timersInWorker, yieldNow, type TimerWorker } from "../src/core/timer.js";
import { Log } from "../src/core/log.js";

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const mon = new Monitor([0xf0, 0x7d, 0x01], 64, freeList([{ from: 0x100, to: 0x200, proof: "a test area" }]));
const call = (a: number) => mon.encode({ op: "call", address: a, args: [] });
const result = (m: Uint8Array) => {
  const r = mon.decodeReply(m);
  return r?.op === "call" ? r.result : undefined;
};
const ping = { message: mon.encode({ op: "ping" }), match: (m: Uint8Array) => (mon.decodeReply(m)?.op === "ping" ? true : undefined) };

/** A unit that answers every ping and call after `after` ms, and keeps what it was sent. */
class Unit implements Port {
  name = "test unit";
  sent: Uint8Array[] = [];
  at: (number | undefined)[] = [];
  silent = false;
  after = 1;
  ears = new Set<(m: Uint8Array) => void>();
  send(m: Uint8Array, at?: number) {
    this.sent.push(m);
    this.at.push(at);
    if (this.silent) return;
    const r = mon.decodeRequest(m);
    const reply = r?.op === "ping" ? mon.encodeReply({ op: "ping", info: [1] }) : r?.op === "call" ? mon.encodeReply({ op: "call", result: r.address }) : null;
    if (reply) setTimeout(() => this.ears.forEach((e) => e(reply)), this.after);
  }
  listen(f: (m: Uint8Array) => void) {
    this.ears.add(f);
    return () => void this.ears.delete(f);
  }
  close() {}
  /** the addresses of the calls sent, pings left out */
  calls() {
    return this.sent.filter((m) => mon.decodeRequest(m)?.op === "call").map((m) => from7(m, 4, 5));
  }
  pings() {
    return this.sent.filter((m) => mon.decodeRequest(m)?.op === "ping").length;
  }
}
const DOWN = 1000, UP = 2000, INC = 16, DEC = 8, MUTE = 48, STOP = 19, FROZE = 9;
const sender: KeySender = {
  down: (x: Exchange, code: number) => x(call(DOWN + code), result),
  up: (x: Exchange, code: number) => x(call(UP + code), result),
  name: (c) => `key ${c}`,
};
const rules = keyRules({ refused: { [FROZE]: "it froze the unit twice" }, latchable: [MUTE], wheel: { inc: INC, dec: DEC, most: 12 }, stop: STOP });
function rig(o: { timeoutMs?: number } = {}) {
  const u = new Unit();
  const s = new Session(u, ping, o.timeoutMs ?? 100, undefined, { refused: rules.refused });
  const k = new Keys(s, { ...sender, upAtOnce: (c) => (u.send(call(UP + c)), true) }, rules);
  return { u, s, k };
}
const settle = async (s: Session, ms = 40) => {
  await wait(ms);
  await s.run(async () => 0);
};

afterEach(() => resetTimers());

describe("G1 the port: whole messages", () => {
  it("joins a SysEx split over several pieces and takes real-time bytes out of it", () => {
    const got: number[][] = [];
    const r = new MidiReassembler((m) => got.push(Array.from(m)));
    r.push([0xf0, 0x7d, 0xf8, 1]);
    r.push([2, 0xfe]);
    r.push([3, 0xf7, 0xf8]);
    expect(got).toEqual([[0xf0, 0x7d, 1, 2, 3, 0xf7]]);
    expect(r.realtime).toBe(3);
  });
  it("expands running status, drops junk and a SysEx cut short", () => {
    const got: number[][] = [];
    const r = new MidiReassembler((m) => got.push(Array.from(m)));
    r.push([5, 6, 0x90, 60, 100, 62, 0, 0xf0, 1, 2, 0x80, 60, 0, 0xf7]);
    expect(got).toEqual([[0x90, 60, 100], [0x90, 62, 0], [0x80, 60, 0]]);
    expect(r.dropped).toBe(2 + 3 + 1);
  });
  it("an inbox receives with a time-out and drains", async () => {
    const u = new Unit();
    const box = new Inbox(u);
    u.ears.forEach((e) => e(Uint8Array.of(1)));
    u.ears.forEach((e) => e(Uint8Array.of(2)));
    expect(Array.from((await box.recv(10)) ?? [])).toEqual([1]);
    box.drain();
    expect(await box.recv(10)).toBeNull();
    setTimeout(() => u.ears.forEach((e) => e(Uint8Array.of(3))), 5);
    expect(Array.from((await box.recv(100)) ?? [])).toEqual([3]);
    box.close();
  });
});

/** A browser's MIDI, by hand: ports can be plugged, unplugged and made to refuse to open. */
class FakeMidi implements MidiAccessLike {
  ins = new Map<string, MidiInputLike & { state: string; feed(d: number[]): void }>();
  outs = new Map<string, MidiOutputLike & { state: string; got: { d: number[]; at?: number }[]; refuse: boolean }>();
  ears = new Set<(e: unknown) => void>();
  inputs = { forEach: (f: (p: MidiInputLike) => void) => this.ins.forEach((p) => f(p)), get: (id: string) => this.ins.get(id) };
  outputs = { forEach: (f: (p: MidiOutputLike) => void) => this.outs.forEach((p) => f(p)), get: (id: string) => this.outs.get(id) };
  addEventListener(_t: "statechange", f: (e: unknown) => void) {
    this.ears.add(f);
  }
  removeEventListener(_t: "statechange", f: (e: unknown) => void) {
    this.ears.delete(f);
  }
  plug(id: string, name: string) {
    const fns = new Set<(e: { data: Uint8Array | null }) => void>();
    this.ins.set(id, {
      id, name, state: "connected",
      addEventListener: (_t, f) => void fns.add(f), removeEventListener: (_t, f) => void fns.delete(f),
      feed: (d) => fns.forEach((f) => f({ data: Uint8Array.from(d) })),
    });
    const out = { id, name, state: "connected", got: [] as { d: number[]; at?: number }[], refuse: false,
      open: async () => { if (out.refuse) throw new Error("in use"); },
      send: (d: number[] | Uint8Array, at?: number) => void out.got.push({ d: Array.from(d), ...(at !== undefined ? { at } : {}) }) };
    this.outs.set(id, out);
    this.ears.forEach((e) => e({}));
  }
  unplug(id: string) {
    this.ins.delete(id);
    this.outs.delete(id);
    this.ears.forEach((e) => e({}));
  }
}
const tick = () => wait(0);

/** Run `job` with a browser storage holding `kept`. */
function withStorage<T>(kept: Record<string, string>, job: () => T): T {
  const was = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => kept[k] ?? null, setItem: (k: string, v: string) => void (kept[k] = v) } });
  try {
    return job();
  } finally {
    if (was) Object.defineProperty(globalThis, "localStorage", was);
    else delete (globalThis as { localStorage?: unknown }).localStorage;
  }
}

describe("report a bug", () => {
  it("opens a new issue in the repo with the page, the firmware and the browser filled in", () => {
    const url = new URL(reportUrl({ repo: "someone/some-panel", page: "Panel & co, 1", firmware: "2.0 #3", browser: "Test/1" }));
    expect(url.origin + url.pathname).toBe("https://github.com/someone/some-panel/issues/new");
    const body = url.searchParams.get("body") ?? "";
    for (const part of ["What happened", "What I expected", "MIDI log", "Page: Panel & co, 1", "Firmware: 2.0 #3", "Browser: Test/1"]) expect(body).toContain(part);
  });
});

describe("leaving the page", () => {
  it("two jobs warn apart: the end of one leaves the other's warning", () => {
    const fns = new Set<unknown>();
    const win = { addEventListener: (_t: string, f: unknown) => void fns.add(f), removeEventListener: (_t: string, f: unknown) => void fns.delete(f) };
    const one = warnOnLeave(win), two = warnOnLeave(win);
    one();
    expect(fns.size).toBe(1);
    two();
    expect(fns.size).toBe(0);
  });
});

describe("G1 choosing ports", () => {
  it("remembers the owner's choice by itself, by name; a side unchosen is forgotten; null remembers nothing", async () => {
    const midi = new FakeMidi(), kept: Record<string, string> = {};
    midi.plug("a", "Interface A");
    midi.plug("b", "Interface B");
    const first = withStorage(kept, () => new MidiPorts(midi));
    withStorage(kept, () => (void first.choose("input", "b"), void first.choose("output", "a")));
    await tick();
    const next = withStorage(kept, () => new MidiPorts(midi));
    await tick();
    expect([next.link, next.chosen.input?.name, next.chosen.output?.name]).toEqual(["open", "Interface B", "Interface A"]);
    withStorage(kept, () => void first.choose("input", null));
    expect(Object.values(kept)).toEqual(['{"output":"Interface A"}']);
    const own = withStorage(kept, () => new MidiPorts(midi, { input: "Interface A", output: "Interface A" }));
    withStorage(kept, () => void own.choose("output", "b"));
    expect([own.chosen.input?.name, Object.values(kept)]).toEqual(["Interface A", ['{"output":"Interface A"}']]); // an app that keeps them itself
    const off = withStorage(kept, () => new MidiPorts(midi, null));
    withStorage(kept, () => void off.choose("input", "a"));
    expect([off.chosen.output, Object.values(kept)]).toEqual([null, ['{"output":"Interface A"}']]);
  });
  it("a broken or strange memory, or none, chooses nothing", async () => {
    const midi = new FakeMidi();
    midi.plug("a", "Interface A");
    for (const text of ["{broken", "null", "[1]", '{"input":5}']) {
      const p = withStorage({ t: text }, () => new MidiPorts(midi, "t"));
      expect([p.link, p.chosen.input, p.chosen.output]).toEqual(["none", null, null]);
    }
    const p = new MidiPorts(midi, "t");
    await p.choose("input", "a");
    expect(p.chosen.input?.name).toBe("Interface A");
  });
  it("chooses nothing by itself: no first port, nothing sent", async () => {
    const midi = new FakeMidi();
    midi.plug("a", "Interface A");
    midi.plug("b", "Interface B");
    const p = new MidiPorts(midi);
    await tick();
    expect([p.link, p.chosen.input, p.chosen.output]).toEqual(["none", null, null]);
    p.port.send(Uint8Array.of(0xf0, 0xf7));
    expect([midi.outs.get("a")?.got.length, midi.outs.get("b")?.got.length, p.unsent]).toEqual([0, 0, 1]);
  });
  it("finds a remembered port by its name, only when one port has it", async () => {
    const midi = new FakeMidi();
    midi.plug("x1", "Unit");
    midi.plug("x2", "Other");
    const p = withStorage({ t: '{"input":"Unit","output":"Unit"}' }, () => new MidiPorts(midi, "t"));
    const seen: boolean[] = [];
    p.watch((_l, back) => seen.push(back));
    await tick();
    expect([p.link, p.chosen.output?.id, seen]).toEqual(["open", "x1", [true]]); // opened by itself: the unit is asked first
    midi.plug("x3", "Unit");
    const q = withStorage({ t: '{"input":"Unit","output":"Unit"}' }, () => new MidiPorts(midi, "t"));
    await tick();
    expect(q.link).toBe("none");
    expect(samePort([{ id: "1", name: "A" }], { id: "9", name: "B" })).toBeNull();
  });
  it("two interfaces of one name: unplugged, neither the other nor one with a new id is taken; the same id is", async () => {
    const midi = new FakeMidi();
    midi.plug("a1", "Interface");
    midi.plug("b1", "Interface");
    const p = new MidiPorts(midi, null);
    await p.choose("input", "a1");
    await p.choose("output", "a1");
    midi.unplug("a1");
    await tick();
    expect(p.link).toBe("unplugged");
    p.port.send(Uint8Array.of(0xf0, 0xf7));
    expect(midi.outs.get("b1")?.got.length).toBe(0);
    midi.unplug("b1"); // a hub taken away, and one of them back first with another id
    midi.plug("x9", "Interface");
    await tick();
    expect(p.link).toBe("unplugged");
    midi.plug("a1", "Interface");
    await tick();
    expect([p.link, p.chosen.output?.id]).toEqual(["open", "a1"]);
  });
  it("a port that opens slowly doesn't undo a later choice, and the session is told to ask again", async () => {
    const midi = new FakeMidi();
    for (const id of ["a", "b", "c"]) midi.plug(id, id.toUpperCase());
    const p = new MidiPorts(midi, null), backs: boolean[] = [];
    await p.choose("input", "c");
    await p.choose("output", "c");
    let open: () => void = () => undefined;
    (midi.outs.get("a") as { open?: () => Promise<unknown> }).open = () => new Promise<void>((r) => (open = r));
    p.watch((_l, back) => backs.push(back));
    const slow = p.choose("output", "a"), quick = p.choose("output", "b");
    midi.ears.forEach((e) => e({})); // the browser tells of a port being opened
    await quick;
    await tick();
    open();
    await slow;
    await tick();
    p.port.send(Uint8Array.of(0xf0, 0xf7));
    expect([p.chosen.output?.id, midi.outs.get("a")?.got.length, midi.outs.get("b")?.got.length, backs.includes(true)]).toEqual(["b", 0, 1, true]);
  });
  it("a stream ends when its port went, also if it came straight back", async () => {
    const midi = new FakeMidi();
    midi.plug("a", "A");
    const p = new MidiPorts(midi, null);
    await p.choose("input", "a");
    await p.choose("output", "a");
    const s = p.stream();
    s.send(Uint8Array.of(0xf0, 1, 0xf7));
    midi.unplug("a");
    await tick();
    expect(s.lost()).toMatch(/gone/);
    midi.plug("a", "A");
    await tick();
    expect(p.link).toBe("open");
    expect(() => s.send(Uint8Array.of(0xf0, 2, 0xf7))).toThrow(/for a moment/);
    expect(midi.outs.get("a")?.got.length).toBe(0);
  });
  it("a remembered port that turns up later is taken then; with two of the name, or once the owner chose, none is", async () => {
    const kept = { input: "Unit", output: "Unit" };
    const midi = new FakeMidi(), p = new MidiPorts(midi, kept);
    let lists = 0;
    p.watchList(() => lists++);
    await tick();
    expect([p.link, p.waitingFor("input")]).toEqual(["none", "Unit"]);
    midi.plug("o", "Other");
    await tick();
    expect([p.link, lists]).toEqual(["none", 1]);
    midi.plug("u", "Unit");
    await tick();
    expect([p.link, p.chosen.input?.id, p.waitingFor("input")]).toEqual(["open", "u", null]);

    const two = new FakeMidi();
    two.plug("1", "Unit");
    two.plug("2", "Unit");
    const q = new MidiPorts(two, kept);
    two.unplug("1");
    await tick();
    expect(q.link).toBe("none");

    const late = new FakeMidi();
    late.plug("o", "Other");
    const r = new MidiPorts(late, kept);
    await r.choose("input", "o");
    await r.choose("output", "o");
    late.plug("u", "Unit");
    await tick();
    expect(r.chosen.output?.id).toBe("o");
  });
  it("one listener that throws doesn't keep the message from the others", async () => {
    const heard: string[] = [], thrown: unknown[] = [];
    const real = globalThis.queueMicrotask;
    globalThis.queueMicrotask = (f) => { try { f(); } catch (e) { thrown.push(e); } };
    try {
      tellAll([() => { throw new Error("bad"); }, (m: string) => void heard.push(m)], "x");
    } finally {
      globalThis.queueMicrotask = real;
    }
    expect([heard, thrown.length]).toEqual([["x"], 1]);
  });
  it("in and out apart; sends with the time given; the reassembler in front of the input", async () => {
    const midi = new FakeMidi();
    midi.plug("i", "Unit In");
    midi.plug("o", "Unit Out");
    const p = new MidiPorts(midi);
    const seen: string[] = [];
    p.watch((l, back) => seen.push(`${l}${back ? " back" : ""}`));
    await p.choose("input", "i");
    expect(p.link).toBe("none");
    await p.choose("output", "o");
    expect(seen).toEqual(["open back"]);
    p.port.send(Uint8Array.of(0x90, 60, 1), 1234.5);
    expect(midi.outs.get("o")?.got).toEqual([{ d: [0x90, 60, 1], at: 1234.5 }]);
    expect(midi.outs.get("i")?.got).toEqual([]);
    const got: number[][] = [];
    p.port.listen((m) => got.push(Array.from(m)));
    midi.ins.get("i")?.feed([0xf0, 1, 0xf8]);
    midi.ins.get("i")?.feed([2, 0xf7]);
    expect(got).toEqual([[0xf0, 1, 2, 0xf7]]);
    expect(p.port.name).toBe("Unit In / Unit Out");
  });
  it("never switches port: unplugged sends nothing, another port changes nothing, the same port back is taken again", async () => {
    const midi = new FakeMidi();
    midi.plug("u", "Unit");
    midi.plug("v", "Something else");
    const p = new MidiPorts(midi);
    const seen: string[] = [];
    p.watch((l, back) => seen.push(`${l}${back ? " back" : ""}`));
    await p.choose("input", "u");
    await p.choose("output", "u");
    midi.unplug("u");
    await tick();
    expect(p.link).toBe("unplugged");
    p.port.send(Uint8Array.of(0xf0, 0xf7));
    expect(midi.outs.get("v")?.got).toEqual([]);
    midi.plug("w", "Third");
    await tick();
    expect([p.link, p.chosen.output?.name]).toEqual(["unplugged", "Unit"]);
    midi.plug("u2", "Unit"); // the same interface back, with a new id
    await tick();
    expect([p.link, p.chosen.output?.id]).toEqual(["open", "u2"]);
    expect(seen).toEqual(["open back", "unplugged", "open back"]);
    p.port.send(Uint8Array.of(0xf0, 0xf7));
    expect(midi.outs.get("u2")?.got.length).toBe(1);
  });
  it("a port that won't open is 'failed', with the likely reason", async () => {
    const midi = new FakeMidi();
    midi.plug("u", "Unit");
    const out = midi.outs.get("u");
    if (out) out.refuse = true;
    const p = new MidiPorts(midi);
    await p.choose("input", "u");
    await p.choose("output", "u");
    expect(p.link).toBe("failed");
    expect(p.problem).toMatch(/another program/i);
  });
  it("with a session: unplugged fails what waits; back, only a ping goes first", async () => {
    const u = new Unit();
    const s = new Session(u, ping, 100);
    expect(await s.run((x) => x(call(5), result))).toBe(5);
    u.after = 50;
    const waiting = s.run((x) => x(call(6), result));
    await wait(5);
    s.unplugged();
    await expect(waiting).rejects.toThrow(NoAnswer);
    await expect(s.run((x) => x(call(7), result))).rejects.toThrow(NoAnswer);
    expect(s.status.phase).toBe("unplugged");
    u.after = 1;
    s.recheck();
    const before = u.sent.length;
    expect(await s.run((x) => x(call(8), result))).toBe(8);
    expect(u.sent.slice(before).map((m) => mon.decodeRequest(m)?.op)).toEqual(["ping", "call"]);
  });
});

class FakeWorker implements TimerWorker {
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onerror: ((ev: { preventDefault?(): void }) => void) | null = null;
  timers = new Map<number, ReturnType<typeof setTimeout>>();
  posted = 0;
  postMessage(m: { id: number; ms?: number }) {
    this.posted++;
    if (m.ms === undefined) return clearTimeout(this.timers.get(m.id));
    this.timers.set(m.id, setTimeout(() => this.onmessage?.({ data: m.id }), m.ms));
  }
}

describe("G2 timers", () => {
  it("run on the worker where there is one", async () => {
    const w = new FakeWorker();
    resetTimers(() => w);
    let n = 0;
    later(() => n++, 5);
    const cancel = later(() => (n += 10), 5);
    cancel();
    await wait(20);
    expect([n, timersInWorker(), w.posted]).toEqual([1, true, 3]);
  });
  it("fall back to the page's timers with no worker, and move waiting ones over when it dies", async () => {
    resetTimers(() => null);
    let n = 0;
    later(() => n++, 2);
    await wait(10);
    expect([n, timersInWorker()]).toEqual([1, false]);
    const w = new FakeWorker();
    resetTimers(() => w);
    later(() => n++, 10);
    w.onerror?.({});
    for (const t of w.timers.values()) clearTimeout(t);
    await wait(25);
    expect([n, timersInWorker()]).toEqual([2, false]);
  });
  it("sleep can be cut short; yieldNow lets other tasks run", async () => {
    const ac = new AbortController();
    const s = sleep(1000, ac.signal);
    ac.abort(new Error("stop"));
    await expect(s).rejects.toThrow("stop");
    let ran = false;
    setTimeout(() => (ran = true), 0);
    await yieldNow();
    await yieldNow();
    expect(ran).toBe(true);
  });
  it("the session times out on them", async () => {
    const w = new FakeWorker();
    resetTimers(() => w);
    const u = new Unit();
    u.silent = true;
    const s = new Session(u, ping, 20);
    await expect(s.run((x) => x(call(1), result))).rejects.toThrow(NoAnswer);
    expect(w.posted).toBeGreaterThan(0);
  });
});

describe("G3 busy", () => {
  it("is a counter: nested reasons, each with its own end", () => {
    const b = new Busy();
    const a = b.begin("backing up");
    const c = b.begin("reading a bank");
    expect([b.count, b.why]).toEqual([2, "backing up"]);
    a();
    a();
    expect([b.count, b.why]).toEqual([1, "reading a bank"]);
    c();
    expect([b.count, b.why]).toEqual([0, null]);
  });
  it("controls are refused with the reason; polling waits and goes on after", async () => {
    const u = new Unit();
    const s = new Session(u, ping, 100);
    const end = s.busy.begin("the unit is busy saving");
    expect(s.status.busy).toBe("the unit is busy saving");
    await expect(s.run((x) => x(call(1), result), { control: true })).rejects.toThrow(/saving/);
    let polled = false;
    const poll = s.run(async (x) => ((polled = true), x(call(2), result)), { low: true });
    expect(await s.run((x) => x(call(3), result))).toBe(3); // a read of the job's own may go
    await wait(20);
    expect(polled).toBe(false);
    end();
    expect(await poll).toBe(2);
    expect(s.status.busy).toBeNull();
  });
  it("a reason may hold nothing back (the unit playing), and a long job is refused while any is open", async () => {
    const u = new Unit();
    const s = new Session(u, ping, 100);
    const playing = s.busy.begin("the unit is playing", { controls: false, polls: false });
    expect(await s.run((x) => x(call(1), result), { control: true })).toBe(1);
    expect(await s.run((x) => x(call(2), result), { low: true })).toBe(2);
    await expect(s.job("backing up", async () => 0)).rejects.toThrow(Refused);
    playing();
    const job = s.job("backing up", async (x) => {
      await expect(s.run((y) => y(call(9), result), { control: true })).rejects.toThrow(/backing up/);
      return x(call(4), result);
    });
    expect(await job).toBe(4);
    expect(s.busy.count).toBe(0);
  });
  it("another tab holding the unit: busy only after the grace, free when it lets go", async () => {
    let held = true;
    let letGo: () => void = () => undefined;
    const locks = {
      request: async (_n: string, o: { ifAvailable?: boolean; signal?: AbortSignal }, fn: (l: unknown) => Promise<unknown>) => {
        if (o.ifAvailable) return fn(held ? null : {});
        await new Promise<void>((r) => (letGo = r));
        return fn({});
      },
    };
    const b = new Busy();
    const release = holdUnit("unit", b, { graceMs: 30, locks });
    await wait(10);
    expect(b.why).toBeNull();
    await wait(40);
    expect(b.why).toMatch(/another tab/i);
    held = false;
    letGo();
    await wait(5);
    expect(b.why).toBeNull();
    release();
  });
  it("a long job keeps the screen awake and asks before the tab closes", async () => {
    const added: string[] = [];
    const win = { addEventListener: () => void added.push("on"), removeEventListener: () => void added.push("off") };
    let taken = 0;
    const doc = { visibilityState: "visible", addEventListener: () => undefined, removeEventListener: () => undefined };
    const awake = new KeepAwake(doc, { wakeLock: { request: async () => (taken++, { released: false, release: async () => undefined }) } });
    const u = new Unit();
    const s = new Session(u, ping, 100);
    const stop = guardJobs(s, { awake, win });
    await s.job("backing up", async (x) => {
      await wait(5);
      expect(awake.held).toBe(true);
      return x(call(1), result);
    });
    expect([added, taken, awake.held]).toEqual([["on", "off"], 1, false]);
    stop();
  });
});

describe("G4 held keys", () => {
  it("down and up for any key, in order", async () => {
    const { u, s, k } = rig();
    k.down(21);
    k.down(22);
    k.up(22);
    k.up(21);
    await settle(s);
    expect(u.calls()).toEqual([DOWN + 21, DOWN + 22, UP + 22, UP + 21]);
    expect(k.state().down.size).toBe(0);
  });
  it("latch: a latchable key stays down until pressed again; others are pressed, not held", async () => {
    const { u, s, k } = rig();
    k.down(MUTE, { latch: true });
    k.up(MUTE);
    await settle(s);
    expect([...k.state().latched]).toEqual([MUTE]);
    expect(u.calls()).toEqual([DOWN + MUTE]);
    k.down(MUTE);
    k.up(MUTE);
    await settle(s);
    expect(u.calls()).toEqual([DOWN + MUTE, UP + MUTE]);
    k.setLatchMode(true);
    k.down(45);
    k.up(45);
    await settle(s);
    expect(k.state().note?.text).toMatch(/pressed, not held/);
    expect(u.calls().slice(2)).toEqual([DOWN + 45, UP + 45]);
  });
  it("release all, and the stop key lets go of everything before it goes", async () => {
    const { u, s, k } = rig();
    k.down(MUTE, { latch: true });
    k.down(30);
    await settle(s);
    k.releaseAll();
    await settle(s);
    expect(u.calls()).toEqual([DOWN + MUTE, DOWN + 30, UP + MUTE, UP + 30]);
    k.down(MUTE, { latch: true });
    await settle(s);
    k.press(STOP);
    await settle(s);
    expect(u.calls().slice(4)).toEqual([DOWN + MUTE, UP + MUTE, DOWN + STOP, UP + STOP]);
  });
  it("lets go on busy (the ups still go), on the port going (says the unit may hold it) and on the tab closing", async () => {
    const { u, s, k } = rig();
    k.down(MUTE, { latch: true });
    await settle(s);
    const end = s.busy.begin("backing up");
    await settle(s);
    expect(u.calls()).toEqual([DOWN + MUTE, UP + MUTE]);
    end();
    k.down(MUTE, { latch: true });
    await settle(s);
    s.unplugged();
    expect(k.state().note?.text).toMatch(/may still hold/);
    expect(k.state().latched.size).toBe(0);
    s.recheck();
    k.down(MUTE, { latch: true });
    await settle(s);
    const before = u.calls().length;
    expect(k.releaseAtOnce()).toBe(true);
    expect(u.calls().slice(before)).toEqual([UP + MUTE]);
  });
  it("the unit going silent: the ups go as soon as it answers again", async () => {
    const { u, s, k } = rig({ timeoutMs: 30 });
    k.down(MUTE, { latch: true });
    await settle(s);
    u.silent = true;
    await s.run((x) => x(call(1), result)).catch(() => undefined);
    expect(s.status.phase).toBe("silent");
    expect(k.state().note?.text).toMatch(/as soon as it answers/);
    u.silent = false;
    expect(u.calls().includes(UP + MUTE)).toBe(false);
    await s.run((x) => x(call(2), result)); // the next poll: a ping, and it answers
    await settle(s);
    expect(u.calls().slice(-2)).toEqual([2, UP + MUTE]);
  });
  it("the tab closing while an up is owed or on its way: it is sent at once all the same", async () => {
    const { u, s, k } = rig({ timeoutMs: 30 });
    k.down(MUTE, { latch: true });
    await settle(s);
    u.silent = true;
    await s.run((x) => x(call(1), result)).catch(() => undefined);
    const owed = u.calls().length;
    k.releaseAtOnce(); // still silent
    expect(u.calls().slice(owed)).toEqual([UP + MUTE]);

    // answered again, the up asked for, but its sender waits before it sends (a device that has to clear the line first)
    const v = new Unit(), t = new Session(v, ping, 30), slow = new Keys(t, { ...sender, up: async (x, c) => (await wait(200), sender.up(x, c)), upAtOnce: (c) => (v.send(call(UP + c)), true) }, rules);
    slow.down(MUTE, { latch: true });
    await settle(t);
    v.silent = true;
    await t.run((x) => x(call(1), result)).catch(() => undefined);
    v.silent = false;
    void t.run((x) => x(call(2), result));
    await wait(60);
    expect([t.status.phase, v.calls().includes(UP + MUTE)]).toEqual(["ready", false]);
    expect(slow.releaseAtOnce()).toBe(true);
    expect(v.calls().at(-1)).toBe(UP + MUTE);
    // and an up that was answered isn't sent once more
    await wait(300);
    const n = v.calls().length;
    slow.releaseAtOnce();
    expect(v.calls().length).toBe(n);
  });
  it("silent again before an owed up has gone out: it stays owed, until one is answered or its sender says that it went", async () => {
    // a sender that clears the line with two questions first; the unit falls silent after each of the first few messages it answers again
    for (let good = 0; good < 8; good++) {
      const u = new Unit(), s = new Session(u, ping, 30);
      const two = async (x: Exchange, c: number) => (await x(call(3), result), await x(call(4), result), sender.up(x, c));
      const k = new Keys(s, { ...sender, up: two }, rules);
      k.down(MUTE, { latch: true });
      await settle(s);
      u.silent = true;
      const poll = () => s.run((x) => x(call(1), result)).catch(() => undefined);
      await poll();
      let left = good;
      const send = u.send.bind(u);
      u.send = (m) => ((u.silent = left-- <= 0), send(m));
      await poll();
      await wait(60);
      await poll();
      const out = u.calls().includes(UP + MUTE);
      if (!out) expect(k.state().note?.text, `after ${good}`).toMatch(/as soon as it answers/);
      left = Infinity;
      await poll();
      await settle(s);
      expect(u.calls().at(-1) === UP + MUTE || out, `after ${good}`).toBe(true);
      const n = u.calls().length;
      await poll();
      await settle(s);
      expect(u.calls().slice(n), `after ${good}`).toEqual([1]); // answered: owed no more
    }
  });
  it("silent for good: the port going, or the page let go, then names the key too", async () => {
    const { u, s, k } = rig({ timeoutMs: 30 });
    k.down(MUTE, { latch: true });
    await settle(s);
    u.silent = true;
    k.releaseAll();
    await wait(60);
    expect(k.state().note?.text).toMatch(/key 48 held.*as soon as it answers/);
    s.unplugged();
    expect(k.state().note?.text).toMatch(/key 48 held.*press it on the unit/);
    s.recheck();
    u.silent = false;
    const n = u.calls().length;
    await s.run((x) => x(call(2), result));
    await settle(s);
    expect(u.calls().slice(n)).toEqual([2]);
  });
  it("pressed again while its up is owed: the old up doesn't let go of the new press", async () => {
    const { u, s, k } = rig({ timeoutMs: 30 });
    k.down(MUTE, { latch: true });
    await settle(s);
    u.silent = true;
    await s.run((x) => x(call(1), result)).catch(() => undefined);
    u.silent = false;
    k.down(MUTE, { latch: true });
    await settle(s);
    expect(u.calls().at(-1)).toBe(DOWN + MUTE);
    expect([...k.state().down]).toEqual([MUTE]);
  });
  it("latched while the unit misses one answer: the key isn't left down", async () => {
    for (const [name, r] of [["", rules], ["with taps", keyRules({ latchable: [MUTE], tap: { afterMs: 20, forMs: 1 } })]] as const) {
      const u = new Unit(), s = new Session(u, ping, 30), k = new Keys(s, sender, r);
      u.silent = true;
      const poll = s.run((x) => x(call(1), result)).catch(() => undefined);
      await wait(5);
      k.down(MUTE, { latch: true }); // waits behind the poll whose answer never comes
      u.silent = false; // one answer is missed; the ping after it is answered
      await poll;
      await s.run((x) => x(call(2), result)).catch(() => undefined);
      await settle(s);
      await wait(60);
      const ours = u.calls().filter((c) => c === DOWN + MUTE || c === UP + MUTE);
      expect(ours.at(-1) ?? UP + MUTE, `${name} ${ours}`).toBe(UP + MUTE);
      const { down, latched } = k.state();
      expect([down.size, latched.size], name).toEqual([0, 0]);
      // and it can be latched again
      k.down(MUTE, { latch: true });
      await settle(s);
      expect([u.calls().at(-1), [...k.state().latched]], name).toEqual([DOWN + MUTE, [MUTE]]);
    }
  });
  it("a down that the unit took with its answer lost is let go, held by hand or by a latch, with taps or without", async () => {
    for (const tap of [false, true]) for (const latch of [false, true]) for (const deaf of [1, 2, 6]) {
      const what = `tap ${tap}, latch ${latch}, ${deaf} answers lost`;
      const u = new Unit(), s = new Session(u, ping, 30), k = new Keys(s, sender, keyRules({ latchable: [MUTE], ...(tap ? { tap: { afterMs: 10, forMs: 1 } } : {}) }));
      const send = u.send.bind(u);
      let left = 0;
      u.send = (m) => {
        u.silent = left > 0; // it is only not heard: the unit does what it is told, and `calls` counts it
        send(m);
        if (u.silent) left--;
      };
      await s.run((x) => x(call(1), result));
      left = deaf;
      k.down(MUTE, { latch });
      await wait(40);
      if (!latch) k.up(MUTE);
      for (let i = 0; i < 8; i++) (await s.run((x) => x(call(1), result)).catch(() => undefined), await wait(10));
      await settle(s);
      const ours = u.calls().filter((c) => c === DOWN + MUTE || c === UP + MUTE);
      if (ours.includes(DOWN + MUTE)) expect(ours.at(-1), what).toBe(UP + MUTE);
      expect([...k.state().down], what).toEqual([]);
    }
  });
  it("a key held down by hand too long is let go", async () => {
    const u = new Unit();
    const s = new Session(u, ping, 100);
    const k = new Keys(s, sender, keyRules({ holdMs: 30 }));
    k.down(21);
    await settle(s, 60);
    expect(u.calls()).toEqual([DOWN + 21, UP + 21]);
    k.up(21); // the late pointer-up sends nothing more
    await settle(s);
    expect(u.calls().length).toBe(2);
    expect(k.state().note?.text).toMatch(/let it go/);
  });
});

describe("G5 the data wheel", () => {
  it("steps add up while waiting, are bounded, and go one at a time", async () => {
    const { u, s, k } = rig();
    u.after = 5;
    for (let i = 0; i < 5; i++) k.turn(1);
    k.turn(-2);
    await settle(s, 120);
    expect(u.calls()).toEqual([DOWN + INC, UP + INC, DOWN + INC, UP + INC, DOWN + INC, UP + INC]);
    k.turn(40);
    expect(k.state().pending).toBeGreaterThanOrEqual(11); // 12 wait; the first may be on its way already
    expect(k.state().note?.text).toMatch(/at most 12/);
  });
  it("its steps are dropped on stop, busy and the port going", async () => {
    const { u, s, k } = rig();
    u.after = 10;
    k.turn(6);
    await wait(3);
    k.press(STOP);
    await settle(s, 80);
    expect(u.calls().filter((c) => c === DOWN + INC).length).toBeLessThanOrEqual(1);
    k.turn(6);
    s.busy.begin("backing up");
    expect(k.state().pending).toBe(0);
    k.turn(1);
    expect(k.state().note?.text).toMatch(/backing up/);
  });
  // it counts messages against a clock, so a busy computer can make it late: tried again before it counts as failed
  it("a wheel kept turning can't hold a key back", { retry: 4 }, async () => {
    const { u, s, k } = rig();
    const spin = setInterval(() => k.turn(1), 1);
    await wait(10);
    k.press(30);
    await wait(40);
    clearInterval(spin);
    const c = u.calls();
    const at = c.indexOf(DOWN + 30);
    expect(at).toBeGreaterThan(0);
    expect(at).toBeLessThan(8); // behind at most the step in flight and the next
    await settle(s, 120);
  });
  it("a knob kept moving goes to the back: it can't overtake a command sent before it, nor starve it", async () => {
    const u = new Unit();
    const s = new Session(u, ping, 100);
    const all: Promise<unknown>[] = [];
    all.push(s.run((x) => x(call(1), result)));
    all.push(s.run((x) => x(call(500), result), { key: "cutoff" }));
    all.push(s.run((x) => x(call(2), result)));
    all.push(s.run((x) => x(call(501), result), { key: "cutoff" }));
    await Promise.all(all);
    expect(u.calls()).toEqual([1, 2, 501]);
    let v = 600;
    const spin = setInterval(() => void s.run((x) => x(call(v++), result), { key: "cutoff" }), 1);
    await wait(8);
    const button = s.run((x) => x(call(3), result));
    expect(await button).toBe(3);
    clearInterval(spin);
    await settle(s);
    expect(u.calls().filter((c) => c >= 600).length).toBeGreaterThan(0);
  });
});

describe("G7 refused codes", () => {
  it("are never sent: down, up, latch, wheel, or straight to the session", async () => {
    const { u, s, k } = rig();
    k.down(FROZE);
    k.up(FROZE);
    k.down(FROZE, { latch: true });
    k.press(FROZE);
    expect(k.state().note?.text).toMatch(/froze the unit twice/);
    await expect(s.run((x) => x(call(DOWN + FROZE), result), { code: FROZE })).rejects.toThrow(Refused);
    const w = new Keys(s, sender, keyRules({ refused: { [INC]: "no" }, wheel: { inc: INC, dec: DEC, most: 4 } }));
    w.turn(1);
    w.turn(-1);
    await settle(s);
    expect(u.calls()).toEqual([]);
  });
});

describe("G8 memory proven free", () => {
  it("lists are checked, and only pokes wholly inside one area go", () => {
    expect(() => freeList([{ from: 10, to: 10, proof: "x" }])).toThrow();
    expect(() => freeList([{ from: 0, to: 10, proof: " " }])).toThrow();
    expect(() => freeList([{ from: 0, to: 10, proof: "a" }, { from: 5, to: 20, proof: "b" }])).toThrow(/overlaps/);
    const free = freeList([{ from: "0x100", to: "0x200", proof: "a" }]);
    expect(() => checkFree(free, 0x100, 0x100)).not.toThrow();
    expect(() => checkFree(free, 0x1ff, 2)).toThrow(NotFree);
    expect(() => checkFree(free, 0xff, 1)).toThrow(NotFree);
  });
  it("the monitor refuses a poke outside it before any byte is made, and with no list refuses every poke", () => {
    expect(() => mon.encode({ op: "poke", address: 0x1f0, data: new Uint8Array(32) })).toThrow(NotFree);
    expect(mon.encode({ op: "poke", address: 0x1e0, data: new Uint8Array(32) }).length).toBeGreaterThan(64);
    expect(() => new Monitor([0xf0, 0x7d], 64).encode({ op: "poke", address: 0, data: Uint8Array.of(1) })).toThrow(NotFree);
  });
});

describe("the log", () => {
  it("folds a run of one group into a counting line and keeps only the header of hidden contents", () => {
    const log = new Log((_d, m) => (m[0] === 2 ? { text: "block", group: "firmware blocks", hidden: 3 } : { text: "other" }), 2048);
    log.add("out", Uint8Array.of(1));
    for (let i = 0; i < 50; i++) log.add("out", new Uint8Array(100).fill(2));
    log.add("out", Uint8Array.of(1));
    expect(log.entries.map((e) => [e.count, e.bytes.length])).toEqual([[1, 1], [50, 3], [1, 1]]);
    expect(log.entries[1]?.text).toBe("firmware blocks: 50 messages, 5,000 bytes");
  });
});

describe("the simulator base", () => {
  it("drops a command that arrives while one waits, unless it has an input buffer", async () => {
    const { Simulator } = await import("../src/core/simulator.js");
    class Echo extends Simulator {
      name = "echo";
      got: number[] = [];
      protected loop() {}
      protected short() {}
      protected answer(m: Uint8Array) {
        this.got.push(m[1] ?? 0);
        return null;
      }
    }
    const one = new Echo(5);
    const buffered = new Echo(5, { queue: 4 });
    for (const u of [one, buffered]) for (const n of [1, 2, 3]) u.send(Uint8Array.of(0xf0, n, 0xf7));
    one.step(3);
    buffered.step(3);
    expect([one.got, one.faults.dropped, buffered.got, buffered.faults.dropped]).toEqual([[1], 2, [1, 2, 3], 0]);
  });
});
