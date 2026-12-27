/** The device files held to each other, and the page's model on the pretend unit. What a visitor does with the built page is walked by `npm run walk`.
 *
 *  Ids and codes come from panel.json, and the messages from device.ts, so most of this holds for any device. What is only this one's own is in
 *  `THIS`, at the top: change it there. */
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { claimRows, claimRowsIn } from "jtx-panel-kit/core/claims";
import type { Action, Key, Knob } from "jtx-panel-kit/view/types";
import { CLAIMS } from "../src/claims.js";
import { DemoUnit } from "../src/demo.js";
import { describe as inWords, featuresOf, keyMessage, keyName, NEWEST, panel, ping, readMessage, valueWords } from "../src/device.js";
import { Model } from "../src/model.js";

const knobs = panel.controls.filter((c): c is Knob => c.kind === "knob"), keys = panel.controls.filter((c): c is Key => c.kind === "key");
const refusedKey = keys.find((k) => panel.rules?.refused?.[k.code]), heldKey = keys.find((k) => panel.rules?.latchable?.includes(k.code));
const plainKey = keys.find((k) => k !== refusedKey && k !== heldKey)!, knob = knobs[0];

/** The device's own: values in a player's units, and what the unit answers, in the log's words. */
const THIS = {
  values: [["tone", 0, "80 Hz"], ["echo", 0, "off"], ["level", 127, "100 %"]] as [string, number, string][],
  answers: [[ping.message, `yes: build ${NEWEST}`], [readMessage, "the display, the lamps and the knobs"], [keyMessage(plainKey.code, true), "done"]] as [Uint8Array, string][],
};

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (ok: () => unknown, ms = 3000) => { for (const end = Date.now() + ms; !ok(); await wait(5)) if (Date.now() > end) throw new Error(`waited for: ${ok}`); };
const file = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const open: Model[] = [];
afterEach(() => { for (const m of open.splice(0)) m.stop(); });
/** A model whose pretend unit answers, and what goes out to it from then on. */
async function linked() {
  const m = new Model(), got: number[][] = [];
  open.push(m);
  m.demo();
  await until(() => m.live);
  const u = m.unit!, send = u.send.bind(u);
  u.send = (x) => (got.push([...x]), send(x));
  return { m, u, got };
}
const hold = (m: Model, id: string, ...a: Action[]) => a.forEach((x) => m.act(id, x));
const up = (k: Key) => [...keyMessage(k.code, false)], down = (k: Key) => [...keyMessage(k.code, true)];

describe("the device files", () => {
  it("the panel lies inside its drawing, and every id and code is there once", () => {
    const [x, y, w, h] = panel.view;
    for (const c of panel.controls) expect(c.x >= x && c.y >= y && c.x <= x + w && c.y <= y + h, c.id).toBe(true);
    expect([new Set(panel.controls.map((c) => c.id)).size, new Set(keys.map((k) => k.code)).size]).toEqual([panel.controls.length, keys.length]);
  });
  it("the page knows the build that it installs, and the pretend unit answers as that build", async () => {
    expect(NEWEST).toBe((JSON.parse(file("firmware/patch.json")) as { build: number }).build);
    expect((await linked()).m.build).toBe(NEWEST);
  });
  it("the README says what was tried as the page does: the same rows, and no other", () => {
    expect(claimRowsIn(file("README.md"))).toEqual(claimRows(CLAIMS));
  });
  it("values are in a player's units", () => {
    for (const [id, v, words] of THIS.values) expect([id, valueWords(id, v)]).toEqual([id, words]);
  });
});

describe("the page's model on the pretend unit", () => {
  it.skipIf(!knob)("a knob from the page, and one turned on the unit", async () => {
    const { m, u } = await linked(), k = knob!;
    m.act(k.id, { do: "set", value: 100.4 });
    expect(m.value(k)).toBe(100); // the hand's, before the unit says so
    await until(() => m.face?.knobs[0] === 100);
    u.turn(0, 7);
    await until(() => m.value(k) === 7);
  });
  it("a key goes down and up", async () => {
    const { m, u, got } = await linked();
    hold(m, plainKey.id, { do: "down" }, { do: "up" });
    await until(() => got.some((x) => `${x}` === `${up(plainKey)}`));
    expect(got).toContainEqual(down(plainKey));
    await until(() => !u.down.size);
  });
  it.skipIf(!heldKey)("a key held by its latch stays, until everything is let go of", async () => {
    const { m, u } = await linked(), k = heldKey!;
    hold(m, k.id, { do: "down", latch: true }, { do: "up" });
    await until(() => u.down.has(k.code));
    await wait(60);
    expect(u.down.has(k.code)).toBe(true);
    m.letGo();
    await until(() => !u.down.size);
  });
  it.skipIf(!refusedKey)("what the panel refuses never goes out", async () => {
    const { m, got } = await linked(), k = refusedKey!;
    hold(m, k.id, { do: "down" }, { do: "up" });
    await wait(60);
    expect(m.keys!.state().note).toMatchObject({ bad: true });
    expect(got).not.toContainEqual(down(k));
    expect(m.log.entries.some((e) => e.text.includes(keyName(k.code)))).toBe(false);
  });
  it("notes and keys are let go of on Disconnect, and at once when the page goes", async () => {
    for (const end of [(m: Model) => m.disconnect(), (m: Model) => m.stop()]) {
      const { m, u, got } = await linked(), k = heldKey ?? plainKey;
      m.notes.down(60);
      hold(m, k.id, { do: "down", latch: true });
      await until(() => u.down.has(k.code) && u.sounding.has(60));
      got.length = 0;
      await end(m);
      expect(got).toContainEqual([0x80, 60, 0]);
      expect(got).toContainEqual(up(k));
    }
  });
  it("a unit with its original firmware gets nothing but the question", async () => {
    const m = new Model();
    open.push(m);
    m.log.all = true;
    m.demo(true);
    await until(() => m.link.silent);
    for (const c of panel.controls) m.act(c.id, c.kind === "knob" ? { do: "set", value: 1 } : { do: "down" });
    await wait(1200);
    expect(new Set(m.log.entries.map((e) => e.text))).toEqual(new Set([inWords("out", ping.message).text]));
    expect(m.firmware).toBeNull();
  });
  it("a build that it doesn't know is said, and nothing is read", async () => {
    const { m } = await linked();
    m.build = 99;
    expect([featuresOf(99), m.strange, m.linked, m.live]).toEqual([null, true, false, false]);
  });
  it("every message has words", () => {
    const u = new DemoUnit(), answers: string[] = [];
    u.listen((x) => answers.push(inWords("in", x).text));
    for (const [message] of THIS.answers) {
      expect(inWords("out", message).text).not.toBe("unknown");
      u.send(message), u.step();
    }
    expect(answers).toEqual(THIS.answers.map(([, words]) => words));
    expect([inWords("out", Uint8Array.of(0xf0, 1, 0xf7)).text, inWords("in", Uint8Array.of(0xf0, 1, 0xf7)).text]).toEqual(["unknown", "unknown"]);
  });
});
