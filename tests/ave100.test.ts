import { describe, expect, it } from "vitest";
import { tap } from "../src/core/port.js";
import { Session } from "../src/core/session.js";
import { AT, act, control, describer, monitor, note, panel, ping, read, readLights, readState, switchEvents } from "../apps/ave100/src/device.js";
import { DemoUnit } from "../apps/ave100/src/unit.js";
import { Log } from "../src/core/log.js";
import type { Action } from "../src/view/types.js";

function box() {
  const unit = new DemoUnit();
  unit.start();
  const log = new Log(describer());
  const s = new Session(tap(unit, (d, m) => log.add(d, m)), ping);
  let state: Uint8Array = new Uint8Array(180);
  const see = async () => {
    unit.step(3);
    state = (await s.run(readState)) as Uint8Array;
    return read(state);
  };
  const go = async (id: string, a: Action) => {
    await act(s, id, a, state);
    return see();
  };
  const light = async (id: string) => {
    const l = (await s.run(readLights)) as Uint8Array;
    const c = control(id) as { lights: number[] };
    return Array.from(l.subarray(3 * (c.lights[0] ?? 0), 3 * (c.lights[0] ?? 0) + 3));
  };
  return { unit, s, log, see, go, light, end: () => s.close() };
}

describe("the panel file", () => {
  it("names each light once and all 28", () => {
    const l = panel.controls.flatMap((c) => ("lights" in c ? (c.lights ?? []) : []));
    expect(l.sort((a, b) => a - b)).toEqual(Array.from({ length: 28 }, (_, i) => i));
  });
  it("has a way between any two positions of every switch", () => {
    for (const c of panel.controls)
      if (c.kind === "switch") for (const a of c.positions) for (const b of c.positions) if (a !== b) expect(switchEvents(c, a.value, b.value).length).toBe(1);
  });
  it("lies inside the drawing", () => {
    const [x, y, w, h] = panel.view;
    for (const c of panel.controls) expect(c.x > x && c.y > y && c.x < x + w && c.y < y + h, c.id).toBe(true);
  });
});

describe("page to demo unit, over the messages", () => {
  it("knobs, keys, switches and lights", async () => {
    const b = box();
    expect((await b.go("tune", { do: "set", value: 4095 })).tune).toBe(4095);
    expect(await b.light("tune")).toEqual([255, 242, 0]);
    expect((await b.go("echo", { do: "set", value: 2000 })).echo).toBe(2000);
    expect((await b.go("harmony", { do: "set", value: 3000 })).harmony).toBe(3000);
    expect((await b.go("keyA", { do: "press" })).root).toBe(9);
    expect(await b.light("keyA")).toEqual([255, 48, 0]);
    expect((await b.go("mode", { do: "set", value: 2 })).minor).toBe(true);
    expect(await b.light("keyA")).toEqual([0, 0, 255]);
    expect((await b.go("accidental", { do: "set", value: 0 })).root).toBe(10);
    expect((await b.go("accidental", { do: "set", value: 2 })).root).toBe(8);
    expect((await b.go("accidental", { do: "set", value: 1 })).root).toBe(9);
    for (const v of [2, 1, 0, 1]) expect((await b.go("doubling", { do: "set", value: v })).doubling).toBe(v);
    b.end();
  });
  it("pads toggle once per press", async () => {
    const b = box();
    expect((await b.see()).pitch).toBe(true);
    await b.go("pitch", { do: "down" });
    expect((await b.go("pitch", { do: "up" })).pitch).toBe(false);
    expect(await b.light("tune")).toEqual([0, 0, 0]);
    await b.go("pitch", { do: "down" });
    expect((await b.go("pitch", { do: "up" })).pitch).toBe(true);
    b.end();
  });
  it("Anti-Feedback goes round four levels; the recorder's three presses", async () => {
    const b = box();
    const seen = [];
    for (let i = 0; i < 4; i++) seen.push((await b.go("feedback", { do: "press" })).feedback);
    expect(seen).toEqual([1, 2, 3, 0]);
    const r = [];
    for (const a of ["press", "press", "press", "press", "double", "long"] as const) r.push((await b.go("recorder", { do: a })).recorder);
    expect(r).toEqual([1, 2, 3, 2, 4, 0]);
    b.end();
  });
  it("KeyLearn ends with a key", async () => {
    const b = box();
    expect((await b.go("mode", { do: "set", value: 1 })).learn).toBe(0);
    await b.go("keyC", { do: "press" });
    b.unit.step(520);
    const s = await b.see();
    expect([s.learn, s.root, s.minor]).toEqual([10, 9, true]);
    b.end();
  });
  it("the guide: the newest held note, 2 s after its end, then none", async () => {
    const b = box();
    await b.go("mode", { do: "set", value: 1 });
    await b.go("scale", { do: "set", value: 1 });
    b.s.port.send(note(53, true));
    b.s.port.send(note(57, true));
    expect(b.unit.target).toBe(57);
    b.s.port.send(note(57, false));
    expect(b.unit.target).toBe(53);
    b.unit.step(3);
    expect(await b.light("keyF")).toEqual([255, 48, 0]);
    b.s.port.send(note(53, false));
    b.unit.step(150);
    expect(b.unit.target).toBe(53);
    b.unit.step(80);
    expect(b.unit.target).toBe(-1);
    b.end();
  });
  it("a hand on the box shows on the page", async () => {
    const b = box();
    b.unit.byHand({ knob: 3, value: 4000 });
    expect((await b.see()).reverb).toBe(4000);
    b.end();
  });
  it("refuses what isn't a named control, and sends nothing", async () => {
    const b = box();
    const sent = b.log.entries.length;
    await expect(act(b.s, "mic", { do: "set", value: 1 }, new Uint8Array(180))).rejects.toThrow();
    await expect(act(b.s, "tune", { do: "press" }, new Uint8Array(180))).rejects.toThrow();
    expect(b.log.entries.length).toBe(sent);
    b.end();
  });
  it("drops a second command, as the unit does, and says every message in words", async () => {
    const b = box();
    const m = monitor.encode({ op: "peek", address: AT.lights, length: 84 });
    b.unit.send(m);
    b.unit.send(m);
    expect(b.unit.faults.dropped).toBe(1);
    b.unit.step(1);
    for (const c of panel.controls) {
      if (c.kind === "button") for (const d of ["press", ...(c.double ? ["double", "long"] : [])] as ("press" | "double" | "long")[]) await b.go(c.id, { do: d });
      if (c.kind === "switch") for (const p of c.positions) await b.go(c.id, { do: "set", value: p.value });
      if (c.kind === "knob") await b.go(c.id, { do: "set", value: 77 });
    }
    expect(b.log.entries.filter((e) => /unknown|\?$/.test(e.text) && !/firmware/.test(e.text)).map((e) => e.text)).toEqual([]);
    expect(b.log.pollCount).toBeGreaterThan(20);
    b.end();
  });
});

describe("firmware on the demo unit", () => {
  const go = { progress: () => {}, cancelled: () => false, ms: 1 };
  it("from stock and back", async () => {
    const u = new DemoUnit("original");
    expect(u.power).toBe("sound card");
    await expect(u.install("ours", go)).rejects.toThrow();
    u.switchOn("Anti-Feedback + Recorder");
    await u.install("ours", go);
    u.switchOn();
    expect(u.power).toBe("sound card");
    u.switchOn("D + A");
    expect(u.power).toBe("midi");
    u.switchOn();
    expect(u.power).toBe("midi");
    u.switchOn("D + A");
    expect(u.power).toBe("sound card");
    u.switchOn("Anti-Feedback + Recorder");
    await u.install("original", go);
    u.switchOn("D + A");
    expect(u.power).toBe("sound card");
  });
  it("stopped half-way: dark, and update mode still brings it back", async () => {
    const u = new DemoUnit("original");
    u.switchOn("Anti-Feedback + Recorder");
    let n = 0;
    await expect(u.install("ours", { ...go, cancelled: () => ++n > 5 })).rejects.toThrow("Stopped");
    u.switchOn();
    expect(u.power).toBe("dark");
    u.switchOn("Anti-Feedback + Recorder");
    await u.install("ours", go);
    u.switchOn("D + A");
    expect(u.power).toBe("midi");
  });
});

import { harmonyOf, targetOf } from "../apps/ave100/src/sound.js";
describe("the demo's correction", () => {
  const s = { ...read(new Uint8Array(180)), root: 0, minor: false, chromatic: false, guide: false, doubling: 0 };
  it("goes to the key, any semitone, or the guide in the nearest octave", () => {
    expect(targetOf(60.4, s, -1)).toBe(60);
    expect(targetOf(60.9, s, -1)).toBe(60);
    expect(targetOf(61.2, s, -1)).toBe(62);
    expect(targetOf(61.2, { ...s, chromatic: true }, -1)).toBe(61);
    expect(targetOf(50, { ...s, guide: true }, 77)).toBe(53);
    expect(targetOf(50, { ...s, guide: true }, -1)).toBeNull();
    expect(harmonyOf(60, s)).toBe(64);
    expect(harmonyOf(60, { ...s, doubling: 2 })).toBe(57);
  });
});
