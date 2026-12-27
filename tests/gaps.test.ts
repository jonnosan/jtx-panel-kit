/** What the first pages on the kit missed (27 Dec 2026). */
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { tabOf } from "../src/app/Shell.js";
import { unzip, Zip } from "../src/files/zip.js";
import type { Keys } from "../src/core/keys.js";
import { mayStand } from "../src/install/walk.js";
import { actOn, heldBy } from "../src/view/act.js";
import type { Encoder, Key, PanelData } from "../src/view/types.js";

describe("an address", () => {
  const tabs = [{ id: "help", name: "Help" }, { id: "help-more", name: "More" }, { id: "log", name: "Log" }];
  it("names a tab, or a part of one", () => {
    expect(["#help", "#Help-nothing", "#help-more", "#help-more-x", "#helpless", "#", ""].map((h) => tabOf(tabs, h))).toEqual(["help", "help", "help-more", "help", null, null, null]);
  });
});
describe("a zip of our own", () => {
  it("is read back the same, by us and by another program", async () => {
    const z = new Zip(new Date(2026, 11, 27, 15, 4, 6)), a = Uint8Array.from({ length: 5000 }, (_, i) => i * 7);
    z.add("a/b.bin", a), z.add("\u00e9.txt", new TextEncoder().encode("hello")), z.add("empty", new Uint8Array());
    expect(() => z.add("empty", a)).toThrow("twice");
    for (const bad of ["../x", "/x", "a//b", "x/", ""]) expect(() => z.add(bad, a)).toThrow("not a name");
    const bytes = z.bytes(), back = await unzip(bytes);
    expect([...back.keys()]).toEqual(["a/b.bin", "\u00e9.txt", "empty"]);
    expect(back.get("a/b.bin")).toEqual(a);
    expect(() => z.add("late", a)).toThrow("finished");
    const file = join(mkdtempSync(join(tmpdir(), "kit-")), "x.zip");
    writeFileSync(file, bytes);
    const said = execFileSync("python3", ["-c", "import sys,zipfile; z=zipfile.ZipFile(sys.argv[1]); print(z.testzip(), [(i.filename, i.file_size, i.date_time) for i in z.infolist()][0], z.read('\u00e9.txt').decode())", file], { encoding: "utf8" });
    expect(said.trim()).toBe("None ('a/b.bin', 5000, (2026, 12, 27, 15, 4, 6)) hello");
  });
});
describe("hands on the panel", () => {
  const panel = { controls: [{ kind: "key", id: "k", code: 5 }] } as unknown as PanelData;
  it("Shift can be told not to hold a key down", () => {
    const got: unknown[] = [], keys = { down: (c: number, o: unknown) => got.push([c, o]) } as unknown as Keys;
    actOn(panel, () => keys)("k", { do: "down", latch: true });
    actOn(panel, () => keys, undefined, { latch: false })("k", { do: "down", latch: true });
    expect(got).toEqual([[5, { latch: true }], [5, { latch: false }]]);
  });
  it("a key that waits to know whether it is a tap is drawn down", () => {
    const st = { latched: new Set([1]), down: new Set([1, 2]), waiting: new Set([3]) }, h = heldBy({ state: () => st } as unknown as Keys);
    expect([1, 2, 3, 4].map((code) => h.held({ code } as Key))).toEqual(["latched", "down", "down", null]);
    expect(h.pressed({ click: 3 } as Encoder)).toBe("down");
  });
});
it("whether a kept way may stand is known without making it", () => {
  const steps = [{ id: "a" }, { id: "card" }, { id: "in" }, { id: "end" }], k = (step: string) => ({ way: "w", step, ticks: [] });
  expect([mayStand(steps, "card", k("card")), mayStand(steps, "card", k("in")), mayStand(steps, undefined, k("end")), mayStand(steps, "card", k("gone"))]).toEqual([false, true, false, false]);
});
