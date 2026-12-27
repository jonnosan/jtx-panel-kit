/** The device files held to each other, and the page's model on the pretend unit. What a visitor does with the built page is walked by `npm run walk`. */
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { claimRows } from "jtx-panel-kit/core/claims";
import type { Action, Key } from "jtx-panel-kit/view/types";
import { CLAIMS } from "../src/claims.js";
import { DemoUnit } from "../src/demo.js";
import { AT, describe as inWords, featuresOf, keyName, monitor, NEWEST, panel, valueWords } from "../src/device.js";
import { Model } from "../src/model.js";

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (ok: () => unknown, ms = 3000) => { for (const end = Date.now() + ms; !ok(); await wait(5)) if (Date.now() > end) throw new Error(`waited for: ${ok}`); };
const file = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const open: Model[] = [];
afterEach(() => { for (const m of open.splice(0)) m.stop(); });
async function linked() {
  const m = new Model();
  open.push(m);
  m.demo();
  await until(() => m.live);
  return m;
}
const hold = (m: Model, id: string, ...a: Action[]) => a.forEach((x) => m.act(id, x));

describe("the device files", () => {
  it("the panel lies inside its drawing, and every id and code is there once", () => {
    const [x, y, w, h] = panel.view;
    for (const c of panel.controls) expect(c.x >= x && c.y >= y && c.x <= x + w && c.y <= y + h, c.id).toBe(true);
    const codes = panel.controls.filter((c): c is Key => c.kind === "key").map((c) => c.code);
    expect([new Set(panel.controls.map((c) => c.id)).size, new Set(codes).size]).toEqual([panel.controls.length, codes.length]);
  });
  it("the page knows the build that it installs, and the pretend unit answers as that build", async () => {
    expect(NEWEST).toBe((JSON.parse(file("firmware/patch.json")) as { build: number }).build);
    expect((await linked()).build).toBe(NEWEST);
  });
  it("the README says what was tried as the page does", () => {
    const readme = file("README.md");
    for (const row of claimRows(CLAIMS)) expect(readme).toContain(row);
  });
  it("values are in a player's units", () => {
    expect([valueWords("tone", 0), valueWords("echo", 0), valueWords("level", 127)]).toEqual(["80 Hz", "off", "100 %"]);
  });
});

describe("the page's model on the pretend unit", () => {
  it("a knob from the page, and one turned on the unit", async () => {
    const m = await linked(), tone = panel.controls.find((c) => c.id === "tone")!;
    m.act("tone", { do: "set", value: 100.4 });
    expect(m.value(tone)).toBe(100); // the hand's, before the unit says so
    await until(() => m.face?.knobs[0] === 100);
    m.unit!.turn(0, 7);
    await until(() => m.value(tone) === 7);
  });
  it("a key goes down and up; one held by its latch stays, until everything is let go of", async () => {
    const m = await linked();
    hold(m, "plus", { do: "down" }, { do: "up" });
    await until(() => m.face?.program === 1);
    hold(m, "shift", { do: "down", latch: true }, { do: "up" });
    await until(() => m.lamp("shift"));
    m.letGo();
    await until(() => !m.unit!.down.size);
  });
  it("what the panel refuses never goes out", async () => {
    const m = await linked();
    hold(m, "erase", { do: "down" }, { do: "up" });
    await wait(60);
    expect(m.keys!.state().note).toMatchObject({ bad: true });
    expect(m.log.entries.some((e) => e.text.includes(keyName(6)))).toBe(false);
  });
  it("notes and keys are let go of on Disconnect, and at once when the page goes", async () => {
    for (const end of [(m: Model) => m.disconnect(), (m: Model) => m.stop()]) {
      const m = await linked(), u = m.unit!, got: number[][] = [];
      const send = u.send.bind(u);
      u.send = (x) => (got.push([...x]), send(x));
      m.notes.down(60);
      hold(m, "shift", { do: "down", latch: true });
      await until(() => u.down.has(2) && u.sounding.has(60));
      got.length = 0;
      await end(m);
      expect(got).toContainEqual([0x80, 60, 0]);
      expect(got).toContainEqual([...monitor.encode({ op: "call", address: AT.up, args: [2] })]);
    }
  });
  it("a unit with its original firmware gets nothing but the question", async () => {
    const m = new Model();
    open.push(m);
    m.log.all = true;
    m.demo(true);
    await until(() => m.link.silent);
    m.act("tone", { do: "set", value: 1 });
    await wait(1200);
    expect(new Set(m.log.entries.map((e) => e.text))).toEqual(new Set(["is our firmware there?"]));
    expect(m.firmware).toBeNull();
  });
  it("a build that it doesn't know is said, and nothing is read", async () => {
    const m = await linked();
    m.build = 99;
    expect([featuresOf(99), m.strange, m.linked, m.live]).toEqual([null, true, false, false]);
  });
  it("every message has words", () => {
    const u = new DemoUnit(), answers: Uint8Array[] = [];
    u.listen((x) => answers.push(x));
    for (const x of [monitor.encode({ op: "ping" }), monitor.encode({ op: "peek", address: AT.face, length: AT.faceLength }), monitor.encode({ op: "call", address: AT.down, args: [3] }), monitor.encode({ op: "peek", address: 5, length: 1 })]) u.send(x), u.step();
    expect(answers.map((x) => inWords("in", x).text)).toEqual(["yes: build 2", "the display, the lamps and the knobs", "done", "refused"]);
    expect(inWords("out", Uint8Array.of(0xf0, 1, 0xf7)).text).toBe("unknown");
  });
});
