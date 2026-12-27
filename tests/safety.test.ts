/** The parts a page needs for a unit that must hear nothing but the job (first user: the A-Station DSP page, 27 Dec 2026):
 *  `holdUnit`'s `onHeld`, `Keys` with no up without a down and `forget`, `Session`'s `held`, `ownOnly` and `idle`, and the
 *  port picker's `locked`. */
import { describe, expect, it, vi } from "vitest";

vi.mock("preact/hooks", () => ({ useReducer: () => [0, () => undefined], useEffect: () => undefined }));

import { holdUnit } from "../src/core/guards.js";
import { Keys, keyRules } from "../src/core/keys.js";
import type { MidiPorts } from "../src/core/midi.js";
import type { Port } from "../src/core/port.js";
import { Session, type Exchange } from "../src/core/session.js";
import { PortPicker } from "../src/view/PortPicker.js";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (ok: () => boolean, ms = 2000) => {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) throw new Error("timed out");
    await sleep(5);
  }
};
const hex = (x: Uint8Array) => Array.from(x, (b) => b.toString(16).padStart(2, "0")).join(" ");
/** Answers [a, b] with [a + 1, b] after `after` ms, while `answer`. */
function answering(after = 0) {
  const sent: string[] = [];
  const ears = new Set<(m: Uint8Array) => void>();
  const o = { answer: true };
  const port: Port = {
    name: "fake",
    send: (m) => {
      sent.push(hex(m));
      if (o.answer) setTimeout(() => ears.forEach((e) => e(Uint8Array.from([(m[0] ?? 0) + 1, m[1] ?? 0]))), after);
    },
    listen: (fn) => (ears.add(fn), () => void ears.delete(fn)),
    close: () => undefined,
  };
  return { port, sent, o };
}
const PING = { message: Uint8Array.from([0x10]), match: (m: Uint8Array) => (m[0] === 0x11 ? true : undefined) };
const ask = (b: number) => (x: Exchange) => x(Uint8Array.from([b, 0]), (m) => (m[0] === b + 1 ? b : undefined));
const sender = {
  down: (x: Exchange, c: number) => x(Uint8Array.from([0x20, c]), (m) => (m[0] === 0x21 ? true : undefined)),
  up: (x: Exchange, c: number) => x(Uint8Array.from([0x30, c]), (m) => (m[0] === 0x31 ? true : undefined)),
};

describe("holdUnit: onHeld", () => {
  it("is told just after holdUnit returns without locks, and only once the lock is this tab's with them", async () => {
    const told: string[] = [];
    const busy = new Session(answering().port, PING).busy;
    let ret: (() => void) | null = null;
    ret = holdUnit("x", busy, { locks: null, onHeld: () => told.push(ret ? "none, after return" : "none, before return") });
    expect(told).toEqual([]);
    await Promise.resolve();
    let fn: ((l: unknown) => Promise<unknown>) | null = null;
    holdUnit("y", busy, { locks: { request: (_n, o, f) => (o.ifAvailable ? f(null) : ((fn = f), new Promise(() => undefined))) }, onHeld: () => told.push("got") });
    expect(told).toEqual(["none, after return"]);
    void fn!({});
    expect(told).toEqual(["none, after return", "got"]);
  });
  it("without locks, a hold released at once is never told (R14 of a1905ad)", async () => {
    const told: string[] = [];
    const busy = new Session(answering().port, PING).busy;
    holdUnit("w", busy, { locks: null, onHeld: () => told.push("told") })();
    await sleep(5);
    expect(told).toEqual([]);
  });
  it("a release from inside onHeld lets go of the lock (R14 F2)", async () => {
    const busy = new Session(answering().port, PING).busy;
    let settled = false;
    let release: () => void = () => undefined;
    release = holdUnit("z", busy, {
      locks: { request: (_n, _o, f) => Promise.resolve().then(() => f({})).then(() => void (settled = true)) },
      onHeld: () => release(),
    });
    await sleep(20);
    expect(settled).toBe(true);
  });
});

describe("Keys: no up without a down, and forget", () => {
  it("an up owed from a silent spell still goes as soon as the key is let go (R14 F1)", async () => {
    const { port, sent, o } = answering();
    const s = new Session(port, PING, 50);
    const k = new Keys(s, sender, keyRules());
    k.down(5);
    await sleep(20);
    o.answer = false;
    await s.run(ask(0x40)).catch(() => undefined); // the unit falls silent with the key held
    o.answer = true;
    sent.length = 0;
    k.up(5);
    await sleep(100);
    expect(sent).toEqual(["10", "30 05"]);
    expect(s.status.phase).toBe("ready");
    k.dispose();
  });
  it("an up whose down never went out queues nothing, so a doubtful session sends no ping", async () => {
    const { port, sent } = answering();
    const s = new Session(port, PING, 100);
    const k = new Keys(s, sender, keyRules({ latchable: [5] }));
    k.up(5);
    k.releaseAll();
    await sleep(50);
    expect(sent).toEqual([]);
    k.dispose();
  });
  it("an up asked for while its down is still on its way goes after it", async () => {
    const { port, sent } = answering(20);
    const s = new Session(port, PING, 200);
    const k = new Keys(s, sender, keyRules());
    k.down(5);
    k.up(5); // the ping is out, the down waits behind it
    await until(() => sent.length === 3);
    await sleep(40);
    expect(sent).toEqual(["10", "20 05", "30 05"]);
    k.dispose();
  });
  it("forget: held and latched keys are forgotten, and the downs and taps still queued send nothing", async () => {
    const { port, sent } = answering(20);
    const s = new Session(port, PING, 200);
    const k = new Keys(s, sender, keyRules({ latchable: [6] }));
    k.down(5);
    await until(() => k.state().down.has(5));
    k.down(6, { latch: true });
    expect(k.state().latched.has(6)).toBe(true);
    sent.length = 0;
    k.down(7); // queued behind the latch's down, which is out now
    k.forget();
    expect([k.state().down.size, k.state().latched.size]).toEqual([0, 0]);
    k.up(5);
    k.releaseAll();
    await sleep(80);
    expect(sent).toEqual(["20 06"]); // the latch's down, already out; 7's down, and every up, not sent
    k.dispose();
  });
  it("forget: a tap still queued sends nothing", async () => {
    const { port, sent } = answering(20);
    const s = new Session(port, PING, 200);
    const k = new Keys(s, sender, keyRules({ tap: { afterMs: 50, forMs: 5 } }));
    await s.run(ask(0x40));
    sent.length = 0;
    void s.run(ask(0x42)); // out now: the tap waits behind it
    k.press(5);
    k.forget();
    await sleep(80);
    expect(sent).toEqual(["42 00"]);
    k.dispose();
  });
  it("ups wait while busy holds polls in an ownOnly session, and go when it ends", async () => {
    const { port, sent } = answering();
    const s = new Session(port, PING, 100, undefined, { ownOnly: true });
    const k = new Keys(s, sender, keyRules());
    k.down(5);
    await until(() => k.state().down.has(5));
    const end = s.busy.begin("a job of the unit's", { controls: false, polls: true });
    sent.length = 0;
    k.up(5);
    await sleep(50);
    expect(sent).toEqual([]);
    end();
    await until(() => sent.length > 0);
    expect(sent).toEqual(["30 05"]);
    k.dispose();
  });
});

describe("Session: held, ownOnly, idle", () => {
  it("a held job waits while a reason holds polls, runs while one holds only controls, and goes before polling", async () => {
    const { port, sent } = answering();
    const s = new Session(port, PING, 100);
    await s.run(ask(0x40));
    sent.length = 0;
    const end = s.busy.begin("backing up", { controls: true, polls: true });
    const poll = s.run(ask(0x50), { low: true });
    const up = s.run(ask(0x30), { held: true });
    const plain = s.run(ask(0x42)); // without ownOnly: in its turn, as before
    await plain;
    await sleep(20);
    expect(sent).toEqual(["42 00"]);
    end();
    await poll;
    await up;
    expect(sent).toEqual(["42 00", "30 00", "50 00"]);
    const playing = s.busy.begin("the unit is playing", { controls: true, polls: false });
    expect(await s.run(ask(0x32), { held: true })).toBe(0x32);
    playing();
  });
  it("ownOnly: while a reason holds polls nothing but a long job's own runs; without it a plain run goes", async () => {
    for (const ownOnly of [true, false]) {
      const { port, sent } = answering();
      const s = new Session(port, PING, 100, undefined, { ownOnly });
      await s.run(ask(0x40));
      sent.length = 0;
      const end = s.busy.begin("held by another", { controls: true, polls: true });
      const plain = s.run(ask(0x42));
      await sleep(20);
      expect(sent).toEqual(ownOnly ? [] : ["42 00"]);
      end();
      await plain;
      const own = s.job("a load", ask(0x0c));
      const queued = s.run(ask(0x44));
      await own;
      await queued;
      expect(sent.slice(-2)).toEqual(["0c 00", "44 00"]);
    }
  });
  it("a job taken from the queue before the reason began waits again after its ping; idle waits for what runs", async () => {
    const { port, sent, o } = answering(20);
    const s = new Session(port, PING, 200, undefined, { ownOnly: true });
    const read = s.run(ask(0x07), { low: true }); // the poll: taken at once, pings first (the session is doubtful)
    const plain = s.run(ask(0x42)); // a reading queued meanwhile
    await sleep(5);
    let idle = false;
    void s.idle().then(() => (idle = true));
    const end = s.busy.begin("a job", { controls: true, polls: true });
    await sleep(10);
    expect(idle).toBe(false); // the ping is still out
    await sleep(100);
    expect(sent).toEqual(["10"]); // the ping only: the poll and the reading wait
    expect(idle).toBe(true);
    end();
    await read;
    await plain;
    expect(sent).toEqual(["10", "42 00", "07 00"]); // the poll at the front, low: after the reading
    o.answer = false;
  });
  it("without ownOnly, a poll taken before the reason began waits again after its ping too", async () => {
    const { port, sent } = answering(20);
    const s = new Session(port, PING, 200);
    const read = s.run(ask(0x07), { low: true });
    await sleep(5);
    const end = s.busy.begin("a job", { controls: true, polls: true });
    await sleep(60);
    expect(sent).toEqual(["10"]);
    end();
    await read;
    expect(sent).toEqual(["10", "07 00"]);
  });
  it("idle resolves at once when nothing runs", async () => {
    const s = new Session(answering().port, PING, 100);
    let idle = false;
    await s.idle().then(() => (idle = true));
    expect(idle).toBe(true);
  });
});

describe("PortPicker: locked", () => {
  type V = { type: unknown; props: Record<string, unknown> & { children?: unknown } };
  const all = (v: unknown, out: V[] = []): V[] => {
    if (Array.isArray(v)) v.forEach((c) => all(c, out));
    else if (v && typeof v === "object" && "props" in v) (out.push(v as V), all((v as V).props.children, out));
    return out;
  };
  const ports = { ports: () => [{ id: "a", name: "Port A" }], chosen: { input: null, output: null }, link: "none", problem: "", watch: () => () => undefined, watchList: () => () => undefined, waitingFor: () => null, choose: async () => undefined } as unknown as MidiPorts;
  it("shows the choice without offering it, and says why", () => {
    const v = all(PortPicker({ ports, locked: "a job is sending" }));
    const selects = v.filter((n) => n.type === "select");
    expect(selects.map((n) => [n.props.disabled, n.props.title])).toEqual([[true, "a job is sending"], [true, "a job is sending"]]);
    expect(v.find((n) => n.props.id === "ports-locked")?.props.children).toBe("a job is sending");
  });
  it("without it, offers the choice as before", () => {
    const v = all(PortPicker({ ports }));
    expect(v.filter((n) => n.type === "select").map((n) => [n.props.disabled, n.props.title])).toEqual([[false, undefined], [false, undefined]]);
    expect(v.some((n) => n.props.id === "ports-locked")).toBe(false);
  });
});
