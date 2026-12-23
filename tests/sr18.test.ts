import { describe, expect, it } from "vitest";
import { Keys } from "../src/core/keys.js";
import { Log } from "../src/core/log.js";
import { NotFree } from "../src/core/memory.js";
import { tap } from "../src/core/port.js";
import { Session } from "../src/core/session.js";
import { AT, FREE, RULES, TIMEOUT_MS, WRITER, Writer, checkKey, keyName, keys, monitor, panel, ping, readRunning, readScreen, u32s } from "../apps/sr18/src/device.js";
import { GROUPS, describer } from "../apps/sr18/src/meaning.js";
import { DemoUnit } from "../apps/sr18/src/unit.js";

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

function rig() {
  const unit = new DemoUnit();
  unit.start();
  const sent: Uint8Array[] = [];
  const log = new Log(describer(), 2048);
  const s = new Session(tap(unit, (d, m) => (d === "out" && sent.push(m), log.add(d, m))), ping, TIMEOUT_MS, undefined, { refused: RULES.refused });
  const w = new Writer();
  const k = new Keys(s, { down: (x, c) => w.key(x, c, true), up: (x, c) => w.key(x, c, false), upAtOnce: (c) => w.upAtOnce(s.port, c), name: keyName }, RULES);
  const settle = async (ms = 30) => {
    await wait(ms);
    await s.run(async () => 0);
  };
  const screen = async () => (await s.run(readScreen)) as string;
  const running = async () => (await s.run(readRunning)) as boolean;
  return { unit, s, k, w, log, sent, settle, screen, running, end: () => (s.close(), unit.close()) };
}

describe("the SR-18 panel file", () => {
  it("has all 48 keys once, with their printed labels", () => {
    expect(keys.map((k) => k.code).sort((a, b) => a - b)).toEqual(Array.from({ length: 48 }, (_, i) => i + 1));
    const label = (code: number) => keys.find((k) => k.code === code)?.label;
    expect([label(20), label(19), label(48), label(9), label(2), label(26), label(34)]).toEqual(["PLAY", "STOP", "MUTE", "RECORD\nSETUP", "PATTERN/\nSONG", "PAGE", "PAGE"]);
  });
  it("puts pads 7-12 over 1-6, with their names", () => {
    const pad = (n: number) => keys.find((k) => k.id === `pad${n}`);
    for (let n = 1; n <= 6; n++) expect((pad(n + 6)?.y ?? 0) < (pad(n)?.y ?? 0) && pad(n + 6)?.x === pad(n)?.x, `pad ${n}`).toBe(true);
    expect([pad(1)?.name, pad(10)?.name, pad(4)?.name]).toEqual(["Pad 1 Kick", "Pad 10 Crash", "Pad 4 HiHat (closed)"]);
  });
  it("has the screen and the dial, the dial as INC 16 and DEC 8", () => {
    expect(panel.controls.filter((c) => c.kind === "screen" || c.kind === "wheel").map((c) => c.id)).toEqual(["screen", "dial"]);
    expect(RULES.wheel).toEqual({ inc: 16, dec: 8, most: 12 });
  });
  it("refuses RECORD SETUP with why, holds only MUTE, stops on STOP", () => {
    expect([...RULES.refused]).toEqual([[9, "it froze the unit twice"]]);
    expect([...RULES.latchable]).toEqual([48]);
    expect(RULES.stop).toBe(19);
  });
  it("lies inside the drawing", () => {
    const [x, y, w, h] = panel.view;
    for (const c of panel.controls) expect(c.x > x && c.y > y && c.x < x + w && c.y < y + h, c.id).toBe(true);
  });
  it("lists only the SDRAM gap as free, and the writer and its parameters lie in it", () => {
    expect(FREE.map((a) => [a.from, a.to])).toEqual([[0x1f35b8, 0x200000]]);
    expect(AT.writer >= 0x1f35b8 && AT.writer + WRITER.length <= AT.params && AT.params + 16 <= 0x200000).toBe(true);
    expect(WRITER.length).toBe(656);
  });
});

describe("the SR-18's messages", () => {
  it("match the monitor's frames", () => {
    expect(Array.from(ping.message)).toEqual([0xf0, 0, 0, 0x0e, 0x2d, 0x08, 0, 0xf7]);
    expect(Array.from(monitor.encode({ op: "peek", address: AT.running, length: 1 }))).toEqual([0xf0, 0, 0, 0x0e, 0x2d, 0x08, 1, 0x54, 0x5c, 0x0b, 0x02, 0, 1, 0, 0xf7]);
    expect(Array.from(u32s(8, AT.broadcast, AT.keyDown, 48))).toEqual([8, 0, 0, 0, 0x8c, 0x9a, 0xa0, 0xff, 0, 0, 0x20, 0, 48, 0, 0, 0]);
  });
  it("never poke outside the gap, nor send a key that isn't one or is refused", () => {
    expect(() => monitor.encode({ op: "poke", address: 0x425d00, data: Uint8Array.of(1) })).toThrow(NotFree);
    expect(() => monitor.encode({ op: "poke", address: 0x1fffff, data: Uint8Array.of(1, 2) })).toThrow(NotFree);
    expect(() => checkKey(9)).toThrow(/froze/);
    expect(() => checkKey(49)).toThrow(/not one of/);
    expect(() => checkKey(48)).not.toThrow();
  });
});

describe("page to demo unit", () => {
  it("loads the writer with the first key, then a key is its parameters and a call", async () => {
    const b = rig();
    b.k.press(21);
    await b.settle();
    const ops = b.sent.map((m) => monitor.decodeRequest(m));
    const pokes = ops.filter((r) => r?.op === "poke" && r.address >= AT.writer && r.address < AT.writer + WRITER.length);
    expect(ops[0]?.op).toBe("ping");
    expect(pokes.length).toBe(14);
    expect(b.unit.heardText()).toEqual(["A up", "A down"]);
    expect(b.unit.crashed).toBe(false);
    b.end();
  });
  it("PLAY and STOP move the run flag and the screen; the dial steps the pattern", async () => {
    const b = rig();
    expect([await b.running(), await b.screen()]).toEqual([false, "PATTERN 00      DEMO    "]);
    b.k.turn(3);
    await b.settle(150);
    expect((await b.screen()).startsWith("PATTERN 03")).toBe(true);
    b.k.turn(-1);
    await b.settle(80);
    expect((await b.screen()).startsWith("PATTERN 02")).toBe(true);
    b.k.press(20);
    await b.settle();
    expect([await b.running(), (await b.screen()).startsWith("PLAYING")]).toEqual([true, true]);
    b.k.press(19);
    await b.settle();
    expect(await b.running()).toBe(false);
    b.end();
  });
  it("MUTE held: down only, until pressed again; RECORD SETUP never reaches it", async () => {
    const b = rig();
    b.k.down(48, { latch: true });
    b.k.up(48);
    await b.settle();
    expect(b.unit.heardText()).toEqual(["MUTE down"]);
    b.k.press(9);
    b.k.down(9, { latch: true });
    await b.settle();
    expect(b.k.state().note?.text).toMatch(/froze the unit twice/);
    b.k.press(48);
    await b.settle();
    expect(b.unit.heardText()).toEqual(["MUTE up", "MUTE down"]);
    const codes = b.sent.map((m) => monitor.decodeRequest(m)).flatMap((r) => (r?.op === "poke" && r.address === AT.params ? [r.data[12]] : []));
    expect(codes.includes(9)).toBe(false);
    b.end();
  });
  it("after the unit was off, the writer is read back and loaded again before a key; a writer not there crashes it", async () => {
    const b = rig();
    b.k.press(21);
    await b.settle();
    b.unit.switchOff();
    await b.s.run(readRunning).catch(() => undefined);
    expect(b.s.status.phase).toBe("silent");
    b.w.loaded = null; // as the model does on silence
    b.unit.switchOn();
    b.k.press(22);
    await b.settle(60);
    expect(b.unit.crashed).toBe(false);
    expect(b.unit.heardText().slice(0, 2)).toEqual(["B up", "B down"]);
    const crash = rig();
    crash.w.loaded = true; // the page wrongly believes it is there
    crash.k.press(21);
    await wait(50);
    expect(crash.unit.crashed).toBe(true);
    crash.end();
    b.end();
  });
  it("the tab closing: a held key's up goes at once", async () => {
    const b = rig();
    b.k.down(48, { latch: true });
    await b.settle();
    expect(b.k.releaseAtOnce()).toBe(true);
    await wait(40);
    expect(b.unit.heardText()[0]).toBe("MUTE up");
    b.end();
  });
});

describe("the SR-18's MIDI log", () => {
  it("says keys in words, folds polling and the writer's load, and stays inside 2 KB", async () => {
    const b = rig();
    b.k.press(48);
    await b.settle();
    await b.s.run(readScreen);
    const texts = b.log.entries.map((e) => e.text);
    expect(texts).toContain("poke the writer's parameters: key-down MUTE (48)");
    expect(texts).toContain("call the writer: key-up MUTE (48)");
    expect(texts.some((t) => t.startsWith(`${GROUPS.writer}: 28 messages`))).toBe(true);
    expect(texts.some((t) => /screen reads/.test(t))).toBe(false);
    expect(b.log.pollCount).toBeGreaterThan(0);
    expect(texts.some((t) => !t || /unknown/.test(t))).toBe(false);
    for (let i = 0; i < 30; i++) b.k.press(21);
    await b.settle(300);
    expect(b.log.size).toBeLessThanOrEqual(2048);
    expect(b.log.entries.length).toBeGreaterThan(20);
    b.end();
  }, 20000);
  it("names boot-loader blocks by address, hides their contents, and says unknown for what it doesn't know", () => {
    const d = describer();
    // a packed block: 7 bits a wire byte, MSB first; raw = 4 image bytes, then the trailer (address LE, 5 zeros, 0x05, XOR)
    const raw = [1, 2, 3, 4, 0x00, 0x00, 0x02, 0x00, 0, 0, 0, 0, 0, 5, 0];
    const bits = raw.flatMap((x) => Array.from({ length: 8 }, (_, i) => (x >> (7 - i)) & 1));
    while (bits.length % 7) bits.push(0);
    const packed = Array.from({ length: bits.length / 7 }, (_, i) => bits.slice(7 * i, 7 * i + 7).reduce((a, x) => (a << 1) | x, 0));
    const block = Uint8Array.from([0xf0, 0, 0, 0x0e, 0x2d, 0x03, ...packed, 0xf7]);
    const m = d("out", block);
    expect(m.text).toBe(`boot-loader block, ${block.length} bytes, loads at 0x00020000`);
    expect([m.group, m.hidden]).toEqual([GROUPS.loader, 6]);
    expect(d("in", Uint8Array.of(0xf0, 0x41, 0x10, 0xf7)).text).toMatch(/unknown/);
    expect(d("in", Uint8Array.of(0xf8)).group).toBe(GROUPS.clock);
  });
});
