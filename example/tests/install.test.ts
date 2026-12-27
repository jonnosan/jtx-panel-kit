/** Putting the firmware on, on the pretend unit in update mode: what goes out, and every way it can go wrong. When this file is changed for a real device,
 *  keep a fault at every transfer. */
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { sha256 } from "jtx-panel-kit/files/bytes";
import { Installer, type Way } from "jtx-panel-kit/install/installer";
import type { Wire } from "jtx-panel-kit/install/wire";
import { DemoUpdate, pretendMaker } from "../src/demo.js";
import { BLOCK } from "../src/device.js";
import { RECIPE, route } from "../src/install.js";

/** An installer whose pretend unit fails as told. */
function made(faults: ConstructorParameters<typeof DemoUpdate>[0] = {}) {
  const units: DemoUpdate[] = [], out: Uint8Array[] = [];
  const r = route((dir, m) => void (dir === "out" && out.push(m)), 0);
  const f = new Installer<Wire>({ ...r, pretend: () => { const u = new DemoUpdate(units.length ? {} : faults, 0), w: Wire = { send: async (m) => (out.push(m), u.send(m)), receive: () => u.receive(), close: () => u.close() }; units.push(u); return w; } });
  f.begin("on", true);
  return { f, units, out };
}
async function to(f: Installer<Wire>, step: "find" | "send") {
  f.next(), f.walk.tick("risk", true), f.next(), f.walk.tick("own", true), f.next();
  await f.choose(null);
  f.next();
  expect(f.walk.at).toBe("find");
  if (step === "find") return;
  await f.find();
  f.next();
}

describe("the recipe", () => {
  it("is what firmware/build.mjs makes, and holds the sums of both", async () => {
    const dir = mkdtempSync(join(tmpdir(), "panel-")), at = (f: string) => join(dir, f);
    writeFileSync(at("maker.bin"), pretendMaker());
    execFileSync(process.execPath, [fileURLToPath(new URL("../firmware/build.mjs", import.meta.url)), at("maker.bin"), at("ours.bin"), at("recipe.json")]);
    expect(JSON.parse(readFileSync(at("recipe.json"), "utf8"))).toEqual(RECIPE);
    expect(await sha256(new Uint8Array(readFileSync(at("ours.bin"))))).toBe(RECIPE.result);
  });
  it("takes the maker's file and no other", async () => {
    const r = route(() => undefined), maker = pretendMaker(), { on, off } = await r.images(maker);
    expect([await sha256(on.bytes), await sha256(off.bytes)]).toEqual([RECIPE.result, RECIPE.stock]);
    expect(on.bytes.subarray(0, 1024)).toEqual(maker.subarray(0, 1024)); // the update mode stays the maker's
    maker[9]! ^= 1;
    await expect(r.images(maker)).rejects.toThrow("Nothing was done with it");
  });
});

describe("an install on the pretend unit", () => {
  it.each(["on", "off"] as Way[])("%s: every block once and in order, and what is in the unit is the image", async (way) => {
    const { f, units, out } = made();
    f.begin(way, true);
    await to(f, "send");
    await f.send();
    expect(f.job.state.is).toBe("done");
    expect(await sha256(Uint8Array.from(units[0]!.flash))).toBe(way === "on" ? RECIPE.result : RECIPE.stock);
    expect(units[0]!.finished).toBe(true);
    expect(out.map((m) => m[0])).toEqual([1, 1, 2, ...Array.from({ length: units[0]!.flash.length / BLOCK }, () => 3), 4]);
  });
  it.each([
    ["pulled at the first block", { goneAt: 0 }, 0], ["pulled half-way", { goneAt: 30 }, 30], ["pulled at the last block", { goneAt: 67 }, 67],
    ["a block without an answer", { silentAt: 12 }, 12], ["a block refused", { noAt: 12 }, 12],
  ] as const)("%s: it stops there, says that the unit was changed, and is done again from the start", async (_, faults, confirmed) => {
    const { f, units, out } = made(faults);
    await to(f, "send");
    await f.send();
    expect(f.job.state).toMatchObject({ is: "failed", confirmed, written: true });
    expect(out.filter((m) => m[0] === 3).length).toBe(confirmed + 1); // nothing after the fault, and nothing twice
    expect([units[0]!.finished, f.found]).toEqual([false, false]);
    f.again();
    expect(f.walk.at).toBe("find");
    await f.find(), f.next(), await f.send();
    expect([f.job.state.is, f.job.hurt, units[1]!.finished]).toEqual(["done", false, true]);
  });
  it("another device in update mode: nothing is sent to it but the question", async () => {
    const { f, out } = made({ other: true });
    await to(f, "find");
    await f.find();
    expect([f.found, f.said?.text]).toEqual([false, expect.stringContaining("not an Example Box")]);
    await f.send();
    expect(out.map((m) => m[0])).toEqual([1]);
  });
});
