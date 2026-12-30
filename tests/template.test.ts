/** What the template brought into the kit, and its tools. The page itself is the example's: example/tests, and `npm run walk`. */
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { allowedIn, makeRecipe, makersShare, shareWords } from "../src/build/recipe.mjs";
import { Hands } from "../src/core/hands.js";
import { HeldNotes } from "../src/core/notes.js";
import { sha256 } from "../src/files/bytes.js";
import { Installer, type Images, type Route } from "../src/install/installer.js";
import { build } from "../src/install/recipe.js";
import type { Outcome, Watch } from "../src/install/send.js";

describe("what a hand has set", () => {
  it("stays until a reading that began after it went out", () => {
    const h = new Hands<string>(), before = h.reading();
    h.set("a", 5);
    h.read(before);
    expect(h.get("a")).toBe(5);
    const during = h.reading();
    h.sent("a", 5);
    h.read(during);
    expect(h.get("a")).toBe(5);
    expect(h.read(h.reading())).toBe(true);
    expect(h.get("a")).toBeUndefined();
  });
  it("a newer value isn't let go of by the older one's", () => {
    const h = new Hands<string>();
    h.set("a", 5), h.set("a", 6), h.sent("a", 5);
    h.read(h.reading());
    expect(h.get("a")).toBe(6);
  });
});
it("a held note ends once, on the channel it began on", () => {
  const out: number[][] = [];
  let ch = 3;
  const n = new HeldNotes((m) => out.push([...m]), () => ch);
  n.down(60), n.down(60);
  ch = 5;
  n.down(62), n.up(61), n.letGo(), n.letGo();
  expect(out).toEqual([[0x92, 60, 100], [0x94, 62, 100], [0x82, 60, 0], [0x84, 62, 0]]);
});

describe("a recipe from two files", () => {
  const maker = Uint8Array.from({ length: 4000 }, (_, i) => (i * i * 31 + (i >> 3)) & 255);
  it("makes ours from the maker's, with only our bytes in it", async () => {
    const ours = new Uint8Array(4100).fill(0x42);
    ours.set(maker), ours.set([1, 2, 3, 4], 100), ours.set([9], 3999);
    const r = makeRecipe(maker, ours, "1.0");
    expect(await build(maker, r, { length: 4000, keep: [[200, 300]] })).toEqual(ours);
    expect(JSON.stringify(r).length).toBeLessThan(1500);
  });
  it("stops at the maker's own code in another place", () => {
    const ours = new Uint8Array(4100);
    ours.set(maker), ours.set(maker.subarray(500, 600), 4000);
    expect(() => makeRecipe(maker, ours, "1.0")).toThrow("the maker's own");
  });
  const noise = (length: number, seed: number) => { let s = seed; return Uint8Array.from({ length }, () => (s = (Math.imul(s, 1103515245) + 12345) >>> 0) >>> 24); };
  const big = noise(65536, 7), added = (more: Uint8Array) => { const all = new Uint8Array(big.length + more.length); all.set(big), all.set(more, big.length); return all; };
  it("stops at the maker's code that was moved and patched all over, and says how much there is", () => {
    for (const every of [20, 12, 9]) expect(() => makeRecipe(big, added(big.slice(100, 32868).map((b, i) => (i % every === every - 1 ? b ^ 0x55 : b))), "1"), String(every)).toThrow(/of the 32768 bytes in this recipe \(\d\d\.\d%\).*maker's code, moved.*Nothing was written/);
    const few = noise(4000, 99); // our own, with a tenth of it the maker's
    few.set(big.subarray(500, 520), 100), few.set(big.subarray(900, 910), 300);
    expect(makersShare(big, makeRecipe(big, added(few), "1"))).toMatchObject({ bytes: 30, of: 4000 }); // an accident of so little is let through
    for (let i = 0; i < 20; i++) few.set(big.subarray(1000 + i * 40, 1020 + i * 40), 1000 + i * 50);
    expect(() => makeRecipe(big, added(few), "1")).toThrow("430 of the 4000 bytes");
    // in place too, over other code of the maker's
    const moved = big.slice();
    moved.set(big.subarray(100, 1100).map((b, i) => (i % 16 ? b : b ^ 1)), 30000);
    expect(() => makeRecipe(big, moved, "1")).toThrow("maker's code, moved");
  });
  it("lets more through only where it is told to, in words that say what it means, and never a long run", () => {
    const some = noise(1000, 5);
    for (let i = 0; i < 5; i++) some.set(big.subarray(i * 100, i * 100 + 20), i * 100);
    const ours = added(some), allowed = allowedIn(["--makers-bytes", "12%"]);
    expect(allowed).toEqual({ makersBytes: 0.12 });
    expect(() => makeRecipe(big, ours, "1", { makersBytes: 0.08 })).toThrow("100 of the 1000 bytes");
    const r = makeRecipe(big, ours, "1", allowed);
    expect(shareWords(big, r, allowed)).toBe("100 of its 1000 bytes (10.0%) stand in the maker's file too, most of them in the piece at 65536.\nYou allowed up to 12.0%: whatever of that is the maker's own code goes public with this recipe.");
    some.set(big.subarray(0, 24), 0);
    expect(() => makeRecipe(big, added(some), "1", { makersBytes: 0.9 })).toThrow("24 bytes in a row");
    for (const bad of [["--makers-bytes"], ["--makers-bytes", "8"], ["--makers-bytes", "x%"]]) expect(() => allowedIn(bad)).toThrow("like 8%");
    expect(() => makeRecipe(big, ours, "1", { makersBytes: 8 })).toThrow("a share between");
    // filling is nobody's, and what is copied from the owner's file isn't in the recipe
    expect(makersShare(new Uint8Array(100), { version: "1", stock: "", result: "", edits: [{ at: 0, now: "00".repeat(50) }], append: { padTo: 100, pieces: [{ from: 0, length: 40, was: { at: 0, length: 40, sha256: "" } }] } })).toMatchObject({ bytes: 0, of: 50 });
  });
});

describe("the maker's code in a big recipe of ours", () => {
  const noise = (length: number, seed: number) => { let s = seed; return Uint8Array.from({ length }, () => (s = (Math.imul(s, 1103515245) + 12345) >>> 0) >>> 24); };
  const big = noise(65536, 7), join = (...x: Uint8Array[]) => Uint8Array.from(x.flatMap((b) => [...b]));
  const patched = (n: number, every: number) => big.slice(1000, 1000 + n).map((b, i) => (i % every === 0 ? b ^ 0x55 : b));
  it("is refused where it stands, however small a share it is, also when a share is allowed", () => {
    for (const [n, more] of [[8192, 200_000], [600, 60_000]] as const)
      for (const allowed of [{}, { makersBytes: 0.08 }]) expect(() => makeRecipe(big, join(big, noise(more / 2, 3), patched(n, 20), noise(more / 2, 4)), "1", allowed), String(n)).toThrow(/^\d+ of the 512 bytes of ours from \d+ on stand in the maker's file too/);
  });
  it("is named by its place in our file", () => {
    const r = { version: "1", stock: "", result: "", edits: [{ at: 40, was: { at: 40, length: 4, sha256: "" }, now: "01020304" }], append: { padTo: big.length, pieces: [Buffer.from(join(noise(5000, 3), patched(512, 20), noise(5000, 4))).toString("hex")] } };
    const { worst } = makersShare(big, r);
    expect(Math.abs(worst.at - (big.length + 5000))).toBeLessThan(30);
    expect(worst.bytes).toBeGreaterThan(450);
  });
  it("is refused by its plain number too, where it is spread thin, until somebody has looked", () => {
    const ours = noise(200_000, 3);
    for (let i = 0; i < 150; i++) ours.set(big.subarray(i * 100, i * 100 + 20), i * 1300);
    expect(makersShare(big, makeRecipe(big, join(big, ours), "1", { makersBytes: 0.02 })).bytes).toBe(3002);
    expect(() => makeRecipe(big, join(big, ours), "1")).toThrow("3002 bytes in this recipe stand in the maker's file too: only 1.5% of it");
  });
});

describe("the installer's order", () => {
  const image = async (b: number) => { const bytes = new Uint8Array(4).fill(b); return { bytes, sum: await sha256(bytes) }; };
  const images = async (): Promise<Images> => ({ on: await image(1), off: await image(2) });
  type Made = Partial<Route<string>> & { end?: (w: Watch) => Promise<Outcome> };
  function make({ end = async () => ({ is: "done" }) as const, ...more }: Made = {}) {
    const sent: string[] = [];
    let gone: () => void = () => undefined;
    const f = new Installer<string>({
      name: `t${Math.random()}`, blocks: () => 4, firstWritten: 0, mostBytes: 10, images, pretendImages: images, cant: () => null,
      open: async () => "real", pretend: () => "pretend", greet: async () => null, close: () => undefined, again: "Again.", whenGone: (told) => (gone = told),
      send: async (u, i, w) => (sent.push(`${u} ${i.bytes[0]}`), end(w)), ...more,
    });
    return { f, sent, gone: () => gone() };
  }
  const file = new Blob([new Uint8Array(4)]);
  const to = async (f: Installer<string>, x: Blob | null) => { f.next(), f.walk.tick("risk", true), f.next(), f.walk.tick("own", true), f.next(); await f.choose(x); f.next(); await f.find(); f.next(); };
  const broken = async ({ progress }: Watch): Promise<Outcome> => (progress?.(1, 4), { is: "failed", confirmed: 1, written: true, stopped: false, why: "gone" });

  it("every step after the first is shut until what it asks for is done", async () => {
    const { f } = make(), open: string[] = [], step = () => (f.walk.missing(f.walk.at).length ? undefined : open.push(f.walk.at)), stay = () => { const at = f.walk.at; f.next(); expect(f.walk.at).toBe(at); };
    await f.job.ready;
    f.next(), step(), stay(), f.walk.tick("risk", true);
    f.next(), step(), stay(), f.walk.tick("own", true);
    f.next(), step(), stay(), await f.choose(file);
    f.next(), step(), stay(), await f.find();
    f.next(), step(), stay(), await f.send();
    f.next();
    expect([open, f.walk.at]).toEqual([[], "check"]);
  });
  it("the pretend files never meet a real unit, nor a real file the pretend one", async () => {
    const { f, sent } = make();
    await f.job.ready;
    await to(f, null); // on a real unit, without a file
    expect([f.images, f.walk.at]).toEqual([null, "file"]);
    await f.send();
    f.begin("on", true);
    await to(f, null);
    expect(f.found).toBe(true);
    f.begin("on", false); // and what was made for it is gone with it
    expect([f.images, f.found]).toEqual([null, false]);
    expect(sent).toEqual([]);
  });
  it("after an install that broke off a real unit is spoken to only when it has been seen to go", async () => {
    let asked = 0;
    const { f, gone } = make({ end: broken, goneIsOff: true, greet: async () => (asked++, null) });
    await f.job.ready;
    await to(f, file);
    expect(f.walk.at).toBe("send");
    await f.send();
    expect([f.job.state.is, f.mustGo, f.job.hurt]).toEqual(["failed", true, true]);
    f.again();
    await f.find();
    expect([asked, f.said?.bad]).toEqual([1, true]);
    gone();
    await f.find();
    expect([asked, f.found]).toEqual([2, true]);
  });
  it("only one job, and only the way that was chosen", async () => {
    const { f, sent } = make();
    await f.job.ready;
    f.begin("off");
    await to(f, file);
    await Promise.all([f.send(), f.send()]);
    await f.send();
    expect(sent).toEqual(["real 2"]);
  });
  it("a unit that says it is another one is let go of", async () => {
    const closed: string[] = [], { f, sent } = make({ greet: async () => "Another device.", close: (u) => closed.push(u) });
    await f.job.ready;
    await to(f, file);
    await f.send();
    await f.find();
    closed.pop();
    expect([closed, sent, f.found, f.said?.text]).toEqual([["real"], [], false, "Another device. Nothing was changed. Again."]);
  });
  it("a file that is far too big isn't read", async () => {
    const { f } = make();
    await f.job.ready;
    f.next(), f.walk.tick("risk", true), f.next(), f.walk.tick("own", true), f.next();
    await f.choose(new Blob([new Uint8Array(11)]));
    expect([f.images, f.said?.bad]).toEqual([null, true]);
  });
  it("a step of the device's own waits for what it says", async () => {
    let saved = false;
    const { f } = make({ more: [{ before: "file", step: { id: "backup" }, lacks: () => (saved ? [] : ["save your sounds"]) }] });
    await f.job.ready;
    f.next(), f.walk.tick("risk", true), f.next(), f.walk.tick("own", true), f.next();
    expect([f.walk.at, f.walk.missing("backup")]).toEqual(["backup", ["save your sounds"]]);
    f.next();
    expect(f.walk.at).toBe("backup");
    saved = true;
    f.next();
    expect(f.walk.at).toBe("file");
  });
});

describe("a new panel", () => {
  const tool = (...a: string[]) => spawnSync(process.execPath, ["tools/new-panel.mjs", ...a], { encoding: "utf8" });
  const files = (d: string): string[] => readdirSync(d).flatMap((f) => (f === ".git" ? [] : statSync(join(d, f)).isDirectory() ? files(join(d, f)) : [join(d, f)]));
  it("has its own names everywhere, and the kit pinned over https at one commit", () => {
    const dir = join(mkdtempSync(join(tmpdir(), "new-")), "abc1"), r = tool("abc1", "Zed 9+", "--dir", dir, "--accent", "#FFCC00", "--maker", "Zed Co.", "--wiki", "zed-9");
    expect(r.stderr).toBe("");
    const commit = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(), read = (f: string) => readFileSync(join(dir, f), "utf8");
    const all = files(dir).map((f) => readFileSync(f, "utf8")).join("\n");
    expect(all).not.toMatch(/Example Box|Example Instruments|example-panel|KIT_COMMIT|git\+ssh|\/Users\/|#8ab4ff/i);
    expect(read("src/main.tsx")).toContain('wiki: "zed-9"');
    expect(read("public/CNAME")).toBe("abc1.jamtronix.com\n");
    const pack = JSON.parse(read("package.json")), lock = JSON.parse(read("package-lock.json"));
    expect(pack.dependencies["jtx-panel-kit"]).toBe(`git+https://github.com/jonnosan/jtx-panel-kit.git#${commit}`);
    expect(lock.packages["node_modules/jtx-panel-kit"].resolved).toBe(pack.dependencies["jtx-panel-kit"]);
    expect(read(".github/workflows/pages.yml")).toContain(`panel.yml@${commit}`);
    expect(read("src/style.css")).toContain("--accent: #ffcc00; --onaccent: #0b0f16");
    expect(["LICENSE", "README.md", "INSTALL.md", "THIRD-PARTY.md", ".gitignore", "firmware/README.md", "checklist.json", ".git"].filter((f) => !existsSync(join(dir, f)))).toEqual([]);
    // the pin is raised in all three
    const other = execFileSync("git", ["rev-parse", "HEAD~1"], { encoding: "utf8" }).trim();
    execFileSync(process.execPath, ["tools/fleet.mjs", "--pin", other, dir]);
    for (const f of ["package.json", "package-lock.json", ".github/workflows/pages.yml"]) expect(read(f).includes(other) && !read(f).includes(commit), f).toBe(true);
  });
  it("doesn't excuse itself for what the example may be, and never calls its device an invention", () => {
    const dir = join(mkdtempSync(join(tmpdir(), "new-")), "abc2");
    expect(tool("abc2", "Zed 9", "--dir", dir).status).toBe(0);
    expect(JSON.parse(readFileSync("example/checklist.json", "utf8")).excused).toHaveProperty("C25");
    expect(JSON.parse(readFileSync(join(dir, "checklist.json"), "utf8")).excused).toEqual({});
    for (const f of files(dir)) expect(readFileSync(f, "utf8"), f).not.toMatch(/invent|doesn't exist/i);
  });
  it("git keeps the maker's files out, in small and in big letters, also where git tells them apart", () => {
    const dir = join(mkdtempSync(join(tmpdir(), "new-")), "abc3");
    tool("abc3", "Zed 9", "--dir", dir);
    const names = ["OURS.BIN", "a.bin", "firmware/A.Rom", "x.HEX", "Update.ZIP", "makers/update.syx", "u.DFU"], ask = (...f: string[]) => spawnSync("git", ["-C", dir, "-c", "core.ignorecase=false", "check-ignore", ...f], { encoding: "utf8" }).stdout.split("\n").filter(Boolean);
    expect(ask(...names)).toEqual(names);
    expect(ask("dsp/ours.syx", "src/recipe.json", "firmware/patch.json")).toEqual([]);
  });
  it("firmware that is changed in place needs no more than its patch and its recipe", { timeout: 60_000 }, () => {
    const dir = join(mkdtempSync(join(tmpdir(), "new-")), "abc4"), run = (cmd: string, ...a: string[]) => spawnSync(cmd, a, { cwd: dir, encoding: "utf8" });
    tool("abc4", "Zed 9", "--dir", dir);
    mkdirSync(join(dir, "node_modules"));
    for (const m of [...readdirSync("node_modules").filter((f) => f !== ".bin" && f !== ".vite"), ".bin"]) symlinkSync(resolve("node_modules", m), join(dir, "node_modules", m));
    symlinkSync(resolve("."), join(dir, "node_modules/jtx-panel-kit"));
    const patch = join(dir, "firmware/patch.json"), size = join(dir, "src/pretend.ts"), recipe = () => JSON.parse(readFileSync(join(dir, "src/recipe.json"), "utf8"));
    writeFileSync(patch, readFileSync(patch, "utf8").replace('"added": 1024', '"added": 0'));
    writeFileSync(size, readFileSync(size, "utf8").replace("64 * 256", "256 * 256"));
    const was = recipe();
    expect(was.length).toBe(17408);
    expect(run("npm", "run", "recipe").stderr).toBe("");
    expect([recipe().length, recipe().append, recipe().stock === was.stock]).toEqual([undefined, undefined, false]);
    const typed = run("npx", "tsc", "--noEmit", "-p", "."), tested = run("npx", "vitest", "run");
    expect([typed.stdout, typed.status, tested.status], tested.stdout + tested.stderr).toEqual(["", 0, 0]);
  });
  it("refuses a folder that is there, and names that would break the files", () => {
    const dir = mkdtempSync(join(tmpdir(), "new-"));
    mkdirSync(join(dir, "x1"));
    for (const [a, why] of [[["x1", "X", "--dir", join(dir, "x1")], "is there already"], [["X y", "X"], "can't be a name"], [["x2", 'X"y', "--dir", join(dir, "x2")], "would break"], [["x2", "X", "--accent", "red", "--dir", join(dir, "x2")], "six hex digits"], [["x2"], "usage"]] as const) {
      const r = tool(...a);
      expect([r.status, r.stderr], a.join(" ")).toEqual([2, expect.stringContaining(why)]);
    }
    expect(readdirSync(dir)).toEqual(["x1"]);
    expect(readdirSync(join(dir, "x1"))).toEqual([]);
  });
});
