/** The parts two pages with a pixel screen and endless knobs need: N1 pixels, N2 knobs, N3 brightness, N4 taps, and the soft miss. */
import { describe, expect, it } from "vitest";
import { Keys, keyRules, type KeySender, type RawKeyRules } from "../src/core/keys.js";
import { Pixels, pathOf } from "../src/core/pixels.js";
import type { Port } from "../src/core/port.js";
import { NoAnswer, Session, type Exchange } from "../src/core/session.js";
import { lightOf } from "../src/view/Panel.js";

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const PING = 0;
/** Answers [n] with [n]; `lose` drops that many of the next requests' answers. */
class Unit implements Port {
  name = "test unit";
  sent: number[] = [];
  lose = 0;
  after = 1;
  private ears = new Set<(m: Uint8Array) => void>();
  send(m: Uint8Array) {
    this.sent.push(m[0] ?? -1);
    if (this.lose > 0) return void this.lose--;
    setTimeout(() => this.ears.forEach((e) => e(m)), this.after);
  }
  listen(f: (m: Uint8Array) => void) {
    this.ears.add(f);
    return () => void this.ears.delete(f);
  }
  close() {}
  acts() {
    return this.sent.filter((n) => n !== PING);
  }
}
const ask = (x: Exchange, n: number, ms?: number, soft?: boolean) => x(Uint8Array.of(n), (m) => (m[0] === n ? n : undefined), ms, soft);
const DOWN = 100, UP = 150, STEP = 200, POLL = 9;
const sender: KeySender = { down: (x, c) => ask(x, DOWN + c), up: (x, c) => ask(x, UP + c), step: (x, c) => ask(x, STEP + c), name: (c) => `key ${c}` };
const TAP: RawKeyRules = { latchable: [1], tap: { afterMs: 60, forMs: 8 }, wheels: { left: { inc: 11, dec: 12, most: 5 }, right: { inc: 13, dec: 14, most: 5 } } };
function rig(raw = TAP) {
  const u = new Unit();
  const s = new Session(u, { message: Uint8Array.of(PING), match: (m) => (m[0] === PING ? true : undefined) }, 40);
  return { u, s, k: new Keys(s, sender, keyRules(raw)) };
}

describe("after a soft miss", () => {
  it("the unit is still there, but the next job pings, and `heard` is told of the same unit again, also after a ping of the job's own", async () => {
    for (const own of [false, true]) {
      const u = new Unit(), heard: unknown[] = [], phases: string[] = [];
      const s = new Session(u, { message: Uint8Array.of(PING), match: (m) => (m[0] === PING ? "unit 1" : undefined) }, 40, undefined, { heard: (a) => heard.push(a) });
      await s.run((x) => ask(x, 1));
      s.subscribe(({ phase }) => phases.push(phase));
      u.sent = [];
      await s.run(async (x) => { u.lose = 1; await ask(x, 2, 10, true).catch(() => undefined); if (own) await ask(x, PING); });
      expect([heard, phases, s.answer]).toEqual([["unit 1"], [], "unit 1"]);
      await s.run((x) => ask(x, 3)), await s.run((x) => ask(x, 4));
      expect([heard, phases, u.sent]).toEqual([["unit 1", "unit 1"], ["ready"], [2, ...(own ? [PING] : []), PING, 3, 4]]);
    }
  });
});

describe("N1 a pixel screen", () => {
  it("takes areas, and says what really changed", () => {
    const p = new Pixels(320, 240);
    const heard: unknown[] = [];
    p.subscribe((a) => heard.push(a));
    expect(p.put({ x: 10, y: 20, w: 3, h: 2 }, [0, 5, 0, 0, 0, 15])).toEqual({ x: 11, y: 20, w: 2, h: 2 });
    expect(p.put({ x: 10, y: 20, w: 3, h: 2 }, [0, 5, 0, 0, 0, 15])).toBeNull();
    expect(heard).toEqual([{ x: 11, y: 20, w: 2, h: 2 }]);
    expect([p.data[20 * 320 + 11], p.data[21 * 320 + 12]]).toEqual([5, 15]);
  });
  it("only the touched bands of rows are drawn again", () => {
    const p = new Pixels(128, 64);
    p.put({ x: 0, y: 7, w: 1, h: 2 }, [1, 1]);
    expect(Array.from({ length: p.bands }, (_, b) => p.stamp(b))).toEqual([1, 1, 0, 0, 0, 0, 0, 0]);
    expect(new Pixels(10, 20).bands).toBe(3);
  });
  it("runs hold every pixel but the background's, by shade", () => {
    const p = new Pixels(40, 17);
    p.putAll(Array.from({ length: 40 * 17 }, (_, i) => (i * 7 + (i >> 4)) % 5));
    const back = new Uint8Array(40 * 17);
    for (let b = 0; b < p.bands; b++) for (const [v, runs] of p.runs(b)) for (const r of runs) back.fill(v, r.y * 40 + r.x, r.y * 40 + r.x + r.n);
    expect(back).toEqual(p.data);
    expect(pathOf([{ x: 3, y: 2, n: 4 }])).toBe("M3 2h4v1h-4z");
  });
  it("refuses an area outside it, or with the wrong number of pixels", () => {
    const p = new Pixels(16, 16);
    expect(() => p.put({ x: 10, y: 0, w: 7, h: 1 }, new Uint8Array(7))).toThrow(RangeError);
    expect(() => p.put({ x: -1, y: 0, w: 1, h: 1 }, [1])).toThrow(RangeError);
    expect(() => p.putAll([1])).toThrow(RangeError);
    expect(p.data.some((v) => v)).toBe(false);
  });
});

describe("N2 endless knobs", () => {
  it("each knob counts for itself; a step is one message where the unit wants one", async () => {
    const { u, k } = rig();
    k.turn(2, "left");
    k.turn(-1, "right");
    expect([...k.state().turning]).toEqual([["left", 2], ["right", -1]]);
    k.turn(9, "right");
    expect(k.state().turning.get("right")).toBe(5);
    k.turn(-6, "right");
    await wait(60);
    expect([...u.acts()].sort()).toEqual([STEP + 11, STEP + 11, STEP + 14]);
    k.turn(1, "none such");
    k.turn(1);
    await wait(20);
    expect(u.acts().length).toBe(3);
  });
  it("the steps that wait go before a click, and before the up of a key held under them", async () => {
    const { u, k } = rig();
    k.turn(3, "left");
    k.press(3);
    k.turn(-2, "right"); // after the press: stays after it
    await wait(80);
    const L = STEP + 11, R = STEP + 14;
    expect(u.acts()).toEqual([L, L, L, DOWN + 3, UP + 3, R, R]);
    k.down(1, { latch: true });
    k.up(1);
    k.turn(3, "left");
    k.releaseAll(); // drops what waits
    await wait(40);
    expect(u.acts().slice(7).filter((n) => n === L).length).toBeLessThanOrEqual(1);
    k.down(4);
    k.turn(3, "left");
    k.up(4);
    await wait(60);
    expect(u.acts().slice(-5)).toEqual([DOWN + 4, L, L, L, UP + 4]);
  });
  it("a key pressed just before a turn is held under it", async () => {
    const { u, k } = rig();
    k.down(3);
    k.turn(1, "left");
    await wait(30);
    k.up(3);
    await wait(30);
    expect(u.acts()).toEqual([DOWN + 3, STEP + 11, UP + 3]);
  });
});

describe("N3 brightness", () => {
  const lights = Uint8Array.of(0, 0, 255);
  const at = (b: number) => lightOf({ lamp: "a", lampColor: "red" }, { lights, lamps: () => b });
  it("0 is off, dim is still seen, 1 is full", () => {
    expect(at(0)).toBeNull();
    expect(at(-1)).toBeNull();
    expect(at(0.06)?.level).toBeGreaterThan(0.3);
    expect(at(0.06)?.level).toBeLessThan(at(0.25)?.level ?? 0);
    expect(at(1)).toEqual({ color: "red", level: 1 });
    expect(at(7)).toEqual({ color: "red", level: 1 });
  });
  it("the light list's colours stay as they were", () => {
    expect(lightOf({ lights: [0] }, { lights })).toEqual({ color: "rgb(41,41,255)", level: 1 });
    expect(lightOf({}, { lights })).toBeNull();
  });
});

describe("N4 a tap", () => {
  it("is one job: nothing gets between down and up, however busy the polling", async () => {
    const { u, s, k } = rig();
    let on = true;
    const polls = (async () => {
      while (on) await s.run((x) => ask(x, POLL), { low: true });
    })();
    await wait(15);
    for (let i = 0; i < 5; i++) {
      k.down(3);
      k.up(3);
      void s.run((x) => ask(x, 7));
      await wait(25);
    }
    on = false;
    await polls;
    const a = u.acts();
    const downs = a.flatMap((n, i) => (n === DOWN + 3 ? [i] : []));
    expect(downs.length).toBe(5);
    for (const i of downs) expect(a[i + 1]).toBe(UP + 3);
    expect(a.filter((n) => n === POLL).length).toBeGreaterThan(5);
    expect(k.state().down.size).toBe(0);
  });
  it("shows as waiting at once; held on, it goes down by itself and up when let go", async () => {
    const { u, k } = rig();
    k.down(3);
    expect([...k.state().waiting]).toEqual([3]);
    await wait(20);
    expect(u.acts()).toEqual([]);
    await wait(60);
    expect([u.acts(), [...k.state().down], k.state().waiting.size]).toEqual([[DOWN + 3], [3], 0]);
    k.up(3);
    await wait(20);
    expect(u.acts()).toEqual([DOWN + 3, UP + 3]);
  });
  it("another key pressed meanwhile: the first is held under it", async () => {
    const { u, k } = rig();
    k.down(2);
    k.down(3);
    k.up(3);
    await wait(30);
    k.up(2);
    await wait(30);
    expect(u.acts()).toEqual([DOWN + 2, DOWN + 3, UP + 3, UP + 2]);
  });
  it("a latch still holds, and lets go on the next press", async () => {
    const { u, k } = rig();
    k.down(1, { latch: true });
    k.up(1);
    k.press(3);
    await wait(50);
    expect(u.acts()).toEqual([DOWN + 1, DOWN + 3, UP + 3]);
    k.press(1);
    await wait(80);
    expect(u.acts().slice(3)).toEqual([UP + 1]);
  });
  it("busy and release all drop what has not been sent, and its up", async () => {
    const { u, s, k } = rig();
    k.down(3);
    k.releaseAll();
    k.up(3);
    k.down(4);
    s.busy.begin("backing up");
    k.up(4);
    await wait(90);
    expect(u.acts()).toEqual([]);
    k.press(5);
    await wait(20);
    expect(k.state().note?.text).toMatch(/backing up/);
    expect(u.acts()).toEqual([]);
  });
  it("the down's answer missed: never sent again, and the up goes once the unit answers", async () => {
    const { u, s, k } = rig();
    await s.run(async () => 0);
    u.lose = 1;
    k.press(3);
    await wait(60);
    expect([s.status.phase, u.acts()]).toEqual(["silent", [DOWN + 3]]);
    await s.run((x) => ask(x, 7)); // the next poll pings first
    await wait(20);
    expect(u.acts()).toEqual([DOWN + 3, 7, UP + 3]);
  });
  it("a down the device's own code refuses leaves nothing held", async () => {
    const { s } = rig();
    const k = new Keys(s, { ...sender, down: () => Promise.reject(new RangeError("not a key")) }, keyRules(TAP));
    k.press(3);
    await wait(30);
    expect([k.state().down.size, k.state().note?.text]).toEqual([0, "key 3: not a key"]);
  });
});

describe("a soft miss", () => {
  it("doesn't go silent if the caller's own ping is answered, and the next job still pings first", async () => {
    const { u, s } = rig();
    await s.run(async () => 0);
    const phases = new Set<string>();
    s.subscribe((n) => phases.add(n.phase));
    u.lose = 1;
    const got = await s.run(async (x) => {
      await expect(ask(x, 5, 20, true)).rejects.toThrow(NoAnswer);
      await ask(x, PING);
      return ask(x, 5);
    });
    expect(got).toBe(5);
    expect([...phases]).not.toContain("silent");
    await s.run((x) => ask(x, 6));
    expect(u.sent).toEqual([PING, 5, PING, 5, PING, 6]);
  });
  it("a caller that gives up after it: the next request is a ping, and silence is said if that misses too", async () => {
    const { u, s } = rig();
    await s.run(async () => 0);
    u.lose = 2;
    await expect(s.run((x) => ask(x, 5, 20, true))).rejects.toThrow(NoAnswer);
    expect(s.status.phase).toBe("ready");
    await expect(s.run((x) => ask(x, 6))).rejects.toThrow(NoAnswer);
    expect([s.status.phase, u.sent]).toEqual(["silent", [PING, 5, PING]]);
  });
});

describe("the page ends while a key is on its way down", () => {
  it("a down that went out and isn't answered yet is let go at once, with taps and without, also after releaseAll; one still queued isn't sent", async () => {
    for (const raw of [{ latchable: [1] }, TAP] as RawKeyRules[]) for (const all of [false, true]) {
      const u = new Unit(), out: number[] = [];
      const s = new Session(u, { message: Uint8Array.of(PING), match: (m) => (m[0] === PING ? true : undefined) }, 200);
      const k = new Keys(s, { ...sender, upAtOnce: (c) => (out.push(c), true) }, keyRules(raw));
      await s.run(async () => 0);
      u.after = 40;
      k.down(1, { latch: true });
      while (!u.sent.includes(DOWN + 1)) await wait(1);
      k.down(2);
      if (all) k.releaseAll();
      expect([k.releaseAtOnce(), out], `${!!raw.tap} ${all}`).toEqual([true, [1]]);
      s.close();
      k.dispose();
      await wait(60);
      expect(u.sent.includes(DOWN + 2)).toBe(false);
    }
  });
});
