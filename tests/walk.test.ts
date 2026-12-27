import { beforeEach, describe, expect, it } from "vitest";
import { keepWalk, readKept, type TabStore, Walk, type WalkStep, writeKept } from "../src/install/walk.js";

const STEPS: WalkStep[] = [
  { id: "for-me", ticks: [{ id: "right-unit", text: "It is the right unit" }] },
  { id: "card", ticks: [{ id: "small", text: "The card is small" }], oneOf: [{ id: "copied", text: "It is copied" }, { id: "empty", text: "Nothing on it" }] },
  { id: "file" },
  { id: "put", ticks: [{ id: "back-in", text: "The card is in the unit" }] },
  { id: "flash" },
  { id: "ask" },
];
let file = false, put = false, running = false;
beforeEach(() => void (file = put = running = false));
const make = (way = "install") => new Walk(way, STEPS, {
  lacks: (s, stands) => (s === "file" && !file ? ["Choose the file"] : s === "put" && !stands && !put ? ["Put it on the card"] : s === "flash" ? ["Say what it shows"] : []),
  onlyNow: ["back-in"], ofTheUnit: ["small", "copied", "empty", "back-in"], until: "flash", standsAfter: "put", running: () => running,
});
const toPut = (w: Walk) => {
  w.tick("right-unit", true), w.next(), w.tick("small", true), w.tick("copied", true), w.next();
  file = true;
  w.next();
};
const store = (): TabStore & { all: Map<string, string> } => {
  const all = new Map<string, string>();
  return { all, getItem: (k) => all.get(k) ?? null, setItem: (k, v) => void all.set(k, v), removeItem: (k) => void all.delete(k) };
};

describe("steps an owner does by hand", () => {
  it("a step opens only when everything before it is done, and says what is missing", () => {
    const w = make();
    expect([w.next(), w.go("file"), w.at, w.missing("for-me")]).toEqual([false, false, "for-me", ["It is the right unit"]]);
    w.tick("right-unit", true);
    expect([w.next(), w.missing("card")]).toEqual([true, ["The card is small", "It is copied, or: Nothing on it"]]);
    w.tick("small", true), w.tick("copied", true), w.tick("empty", true);
    expect([w.ticked("copied"), w.ticked("empty"), w.missing("card")]).toEqual([false, true, []]);
    w.tick("no-such-box", true);
    expect(() => w.missing("nowhere")).toThrow(RangeError);
  });
  it("while something runs nothing moves and nothing is ticked", () => {
    const w = make();
    w.tick("right-unit", true);
    running = true;
    w.tick("right-unit", false);
    expect([w.ticked("right-unit"), w.next(), w.at]).toEqual([true, false, "for-me"]);
  });
  it("another unit: what was said of the card is asked again, but not once the unit is being flashed", () => {
    const w = make();
    toPut(w);
    w.otherUnit();
    expect([w.at, w.ticked("right-unit"), w.ticked("small"), w.ticked("copied")]).toEqual(["card", true, false, false]);
    w.tick("small", true), w.tick("copied", true), w.next(), w.next();
    put = true;
    w.tick("back-in", true), w.next();
    w.otherUnit();
    expect([w.at, w.ticked("small")]).toEqual(["flash", true]);
    w.go("put"); // gone back from there: now it is asked
    expect([w.at, w.ticked("small")]).toEqual(["card", false]);
  });
  it("over a reload: the file is asked for again, then it goes on where it was if the owner says that all is as it was", () => {
    const w = make();
    toPut(w);
    put = true;
    w.tick("back-in", true), w.next();
    const k = w.kept!;
    expect(k).toEqual({ way: "install", step: "flash", ticks: ["right-unit", "small", "copied"] });
    file = put = false;
    const n = make();
    n.restore(k, true);
    expect([n.at, n.kept?.step]).toEqual(["file", "flash"]); // still kept as before, though the file is missing
    file = true;
    n.goOn();
    expect([n.at, n.stands]).toEqual(["flash", true]);
    file = false;
    const no = make();
    no.restore(k, false);
    file = true;
    no.goOn();
    expect(no.at).toBe("put"); // not said: the card is asked about
  });
  it("the owner's word counts only for what was brought about: kept before the card was written, it is written", () => {
    for (const step of ["file", "put"]) {
      const w = make(), k = { way: "install", step, ticks: ["right-unit", "small", "copied"] };
      expect(w.mayStand(k)).toBe(false);
      w.restore(k, true);
      file = true;
      w.goOn();
      expect([w.stands, w.go("flash"), w.at, w.missing("put").length], step).toEqual([false, false, step, 2]);
      file = false;
    }
  });
  it("another unit after a reload: all that was said of the one before is asked again", () => {
    const w = make();
    w.restore({ way: "install", step: "flash", ticks: ["right-unit", "small", "copied"] }, true);
    expect(w.at).toBe("file");
    w.otherUnit();
    expect([w.at, w.ticked("small"), w.ticked("copied"), w.stands, w.ticked("right-unit")]).toEqual(["card", false, false, false, true]);
  });
  it("another unit while the card is written: asked before the step is left", () => {
    const w = make();
    toPut(w);
    running = true;
    w.otherUnit();
    running = false;
    put = true;
    w.tick("back-in", true);
    expect([w.next(), w.at, w.ticked("small")]).toEqual([false, "card", false]);
  });
  it("on its own it goes on once, not again behind the owner's back, and not while something runs", () => {
    const w = make();
    w.restore({ way: "install", step: "flash", ticks: ["right-unit", "small", "copied"] }, false);
    file = true;
    running = true;
    w.goOn();
    expect(w.at).toBe("file");
    running = false;
    w.goOn();
    put = true;
    w.tick("back-in", true);
    w.goOn();
    expect(w.at).toBe("put");
  });
  it("a step that isn't there is a mistake of the page's", () => {
    expect(() => new Walk("x", STEPS, { lacks: () => [], until: "fly" })).toThrow(RangeError);
  });
  it("looking at another way doesn't lose the one that was kept; getting on with it does", () => {
    const s = store(), read = () => s.all.get("k");
    writeKept(s, "k", "M1", { way: "back", step: "put", ticks: [] });
    const before = read(), w = make(), off = keepWalk(w, s, "k", "M1");
    w.tick("right-unit", true);
    expect(read()).toBe(before);
    w.next();
    expect(read()).toContain('"way":"install"');
    off();
    w.back();
    expect(read()).toContain('"step":"card"');
  });
  it("nothing is kept at the first step and at the last", () => {
    const w = make();
    expect(w.kept).toBeNull();
    const end = new Walk("x", STEPS.slice(0, 2), { lacks: () => [], until: "card" });
    end.tick("right-unit", true), end.next();
    expect([end.last, end.kept]).toEqual([true, null]);
  });
  it("what is kept is read back only if it fits this page", () => {
    const s = store(), k = { way: "install", step: "put", ticks: ["right-unit"] }, ways = (w: string) => (w === "install" ? STEPS : null), read = (fits = "M1") => readKept(s, "k", fits, ways);
    writeKept(s, "k", "M1", k);
    expect([read(), read("M2")]).toEqual([k, null]);
    for (const odd of ["{", "null", "[]", '{"for":"M1"}', '{"for":"M1","way":"other","step":"put","ticks":[]}', '{"for":"M1","way":"install","step":"for-me","ticks":[]}', '{"for":"M1","way":"install","step":"put","ticks":"x"}']) {
      s.all.set("k", odd);
      expect(read(), odd).toBeNull();
    }
    writeKept(s, "k", "M1", null);
    expect([s.all.size, readKept(null, "k", "M1", ways)]).toEqual([0, null]);
  });
});
