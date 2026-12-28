/** The TMS57002's assembler, checks and coefficients, held to what virtualizer-303's Python assembler and firmware maths give (tests/data). Its live page has the same tests. */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { type AsmError, assemble, disassembleProgram, disassembleWord, encodeWord, fromBytes, toBytes } from "../src/chips/tms57002/asm.js";
import { type Board, checkProgram, surelyRead } from "../src/chips/tms57002/check.js";
import { tms57002 } from "../src/chips/tms57002/chip.js";
import { bytesWord, FULL, fraction, wordBytes } from "../src/chips/tms57002/coef.js";
import { OPS } from "../src/chips/tms57002/optable.js";
import { compile, controlPosition, controlValue, controlWord, fileText, FORMAT, type Format, newFile, parseFile, sayValue, toWord } from "../src/soundcode/program.js";

interface Golden { programs: { name: string; words: string[]; text: string[]; reads: number[] }[]; random: [string, string][]; values: [string, number, number, number][] }
const golden = JSON.parse(readFileSync(new URL("./data/tms57002.json", import.meta.url), "utf8")) as Golden;
const BOARD: Board = { rate: 46875, hostSlot: 0xff, host: "the 8051", setup: [0x0288a2, 0x000020], delaySlots: 14 }, CHIP = tms57002(BOARD), KINDS = CHIP.kinds;
const codes = (l: readonly { code: string }[]) => [...new Set(l.map((x) => x.code))], num = (w: string) => parseInt(w, 16);
const SETUP = "st0 diri plri diro plro sel m=2\nst1 movm\n", prog = (body: string) => `${SETUP}${body}\nbioz @end\nlacc c(ff)\nlcaa\nlpc c*\nend: idle\n`;
const check = (src: string) => { const a = assemble(src); return checkProgram(a.words, BOARD, a.lines); };
const thrown = (fn: () => unknown): Error => { try { fn(); } catch (e) { return e as Error; } throw new Error("nothing was thrown"); };

describe("the assembler", () => {
  it("makes every program the same as the Python one, there and back", () => {
    expect(golden.programs.length).toBeGreaterThanOrEqual(7);
    for (const p of golden.programs) {
      const words = p.words.map(num);
      expect(disassembleProgram(words).trimEnd().split("\n").map((x) => x.trimEnd()), p.name).toEqual(p.text);
      expect(assemble(p.text.join("\n")).words, p.name).toEqual(words);
    }
  });
  it("and thousands of random words", () => {
    for (const [w, text] of golden.random) expect([disassembleWord(num(w)), encodeWord(text)]).toEqual([text, num(w)]);
  });
  it("knows every instruction of the table", () => {
    expect(OPS.length).toBe(130);
    for (const o of OPS) {
      const text = o.text.replace(/%d/g, "d(12)").replace(/%c/g, o.text.includes("%d") ? "c*+" : "c(34)").replace("%i", "5a");
      expect(disassembleWord(encodeWord(text))).toBe(text);
    }
  });
  it("takes labels, any case, any spacing, and comments", () => {
    expect(assemble("top: lacc c(10)\n b @end # x\n# only a comment\nend:\nidle").words).toEqual(assemble("lacc c(10)\nb 02\nidle").words);
    expect(encodeWord("MAC  D( 0C ) , C*+ ;SFMO 4")).toBe(encodeWord("mac d(0c),c*+ ; sfmo 4"));
  });
  it("names every bad line and what is wrong with it", () => {
    const e = thrown(() => assemble("nop\nfrobnicate c(10)\nlacc c(1)\nb @x\nlacc c(10) ; add c(11),a\nadd d(01),c(02)\nst0 foo")) as AsmError;
    expect(e.problems.map((p) => p.line)).toEqual([2, 3, 4, 5, 6, 7]);
    for (const t of [/line 2: unknown instruction/, /lacc is written lacc c\(xx\)/, /no label "x"/, /two arithmetic/, /only one operand can have an address/]) expect(e.message).toMatch(t);
    expect(thrown(() => assemble("lacc c(10) ; sacc c(11)")).message).toMatch(/share one c operand/);
    expect(thrown(() => assemble("a: nop\na: nop")).message).toMatch(/line 2: label "a" is already used/);
  });
  it("bytes", () => {
    expect([...toBytes([0x0288a2, 0x20], 3)]).toEqual([2, 0x88, 0xa2, 0, 0, 0x20, 0, 0, 0]);
    expect(fromBytes([2, 0x88, 0xa2, 0, 0, 0x20])).toEqual([0x0288a2, 0x20]);
    expect(bytesWord(wordBytes(0x89abcdef))).toBe(0x89abcdef);
  });
});

describe("the checks", () => {
  it("find nothing in the firmware's own programs, and the slots that its build finds", () => {
    for (const p of golden.programs) {
      const r = checkProgram(p.words.map(num), BOARD);
      expect([r.errors, r.warnings, r.reads], p.name).toEqual([[], [], p.reads]);
    }
  });
  it("find what stops a unit from answering", () => {
    const errors = (src: string) => codes(check(src).errors);
    expect(errors(prog("lacc c(10)"))).toEqual([]);
    expect(errors(`${SETUP}lacc c(10)\nidle`)).toEqual(["ending"]);
    expect(errors(prog("lacc c(10)").replace("@end", "03"))).toEqual(["bioz"]);
    expect(errors(prog("lacc c(10)").replace("lcaa\n", ""))).toEqual(["ending"]);
    expect(errors(prog("x: lacc c(10)\nb @x"))).toEqual(["loop"]);
    expect(errors(prog("b @end"))).toEqual(["branch"]);
    expect(errors(prog("b 01\nlacc c(10)"))).toEqual([]);
    expect(errors(prog("lacc c(ff)"))).toEqual(["host-slot"]);
    expect(errors(prog("lcak ff\nmac d(00),c*"))).toEqual(["host-slot"]);
    expect(errors(prog("lpc c(10)"))).toEqual(["host"]);
    expect(errors(prog("nop\n".repeat(251)))).toEqual([]);
    expect(errors(prog("rptk ff\nnop"))).toEqual(["too-long"]);
    // what an rptk repeats must not be the ending; "rptk 00" repeats nothing
    expect(errors(prog("lacc c(10)\nrptk 05"))).toEqual(["repeat"]);
    expect(check(prog("lacc c(10)\nrptk 05")).errors[0]).toMatchObject({ index: 1, line: 4 });
    expect([errors(prog("lacc c(10)\nrptk 05\nnop")), errors(prog("lacc c(10)\nrptk 00"))]).toEqual([[], []]);
    expect(thrown(() => check(prog("nop\n".repeat(252)))).message).toMatch(/^line 260: the program has 257 instructions/);
    expect(check(prog("lacc c(10)\nidle")).errors[0]).toMatchObject({ code: "idle", index: 1, line: 4 });
  });
  it("know what is read for certain", () => {
    const sure = (src: string) => [...surelyRead(assemble(`${SETUP}${src}\nidle`).words.slice(2))];
    expect(sure("lacc c(10)\nsacc c(11)\nmpy c(12),a\nlcak 20\nmac d*+,c*+\nmac d*+,c*")).toEqual([0x10, 0x12, 0x20, 0x21]);
    expect(sure("lacc c(10)\nbnz 03\nlacc c(11)")).toEqual([0x10]);
    expect(sure("lcak 20\nrptk 03\nmac d*+,c*+\nlacc c*\nlacc c(11)\nlcak 13\nlacc c*")).toEqual([0x11, 0x13]);
    expect(sure("lcak 20\nlacc c(10)\nlcaa\nlacc c*\nlcak 22\nlacc c*")).toEqual([0x10, 0x22]);
  });
  it("warn about timing and pointers", () => {
    const warnings = (src: string) => codes(check(prog(src)).warnings);
    expect(warnings("lacc c(10)\nmpy c(11),a\nadd c(16),m")).toEqual(["early"]);
    expect(warnings("lacc c(10)\nrde c(20)\nsrbd d(00)")).toEqual(["delay"]);
    expect(warnings("lacc c(10)\nwre d(00),c*\nrptk 0d\nnop\nrde c(20)\nrptk 0d\nnop\nsrbd d(00)")).toEqual([]);
    expect(warnings("lacc c(10)\nlcaa\nmac d(00),c*")).toEqual(["pointer"]);
    expect(check(prog("lacc c(10)\nsacc c(10)\nsacc c(50)")).states).toEqual([0x10]);
    expect(codes(check(prog("lacc c(10)").replace("m=2", "m=1")).warnings)).toEqual(["st0"]);
  });
});

describe("coefficients", () => {
  it("match the firmware's maths", () => {
    for (const [kind, value, scale, word] of golden.values) expect(toWord(KINDS, kind, value, scale), `${kind} ${value}`).toBe(word);
    expect([toWord(KINDS, "linear", 1), toWord(KINDS, "linear", -1), fraction(0xc0000000)]).toEqual([FULL, 0x80000000, -0.5]);
    for (const [k, v, why] of [["linear", -1.1, /below -1/], ["constructor", 1, /unknown kind/], ["hz", 0, /above 0/]] as const) expect(thrown(() => toWord(KINDS, k, v)).message).toMatch(why);
    expect([["hz", 1500], ["decayMs", 30], ["decayMs", 2000], ["note", 60], ["semitones", -12]].map(([k, v]) => sayValue(KINDS, k as string, v as number))).toEqual(["1.50 kHz", "30.0 ms", "2.00 s", "C4", "-12.0 semitones"]);
  });
});

describe("a program file", () => {
  const F: Format<ReturnType<typeof CHIP.check>> = { chip: CHIP, device: "example" };
  const base = () => ({
    ...newFile(F, "Test", prog("lacc c(10)\nadd c(20),a\nadd c(21),a\nsacc c(30)\nlacc c(30)")), coefs: { "0x10": 0.5, "c(20)": { hz: 800 } },
    controls: [{ id: "x", slot: "0x21", curve: "riseMs", min: 0, max: 1000, default: 0 }],
  });
  it("is compiled, and comes back the same from its text", () => {
    const c = compile(base(), F);
    expect([c.errors, c.warnings, [...c.start], c.check.states]).toEqual([[], [], [[0x10, 0x40000000], [0x20, toWord(KINDS, "hz", 800)], [0x21, FULL], [0x30, 0]], [0x30]]);
    const text = fileText(base());
    expect(JSON.parse(text)).toMatchObject({ format: FORMAT, version: 1, device: "example", chip: "tms57002" });
    expect(JSON.parse(text).source[0]).toBe("st0 diri plri diro plro sel m=2");
    expect(compile(parseFile(text), F)).toEqual({ ...c, file: JSON.parse(text), source: c.source.trimEnd() });
    const words = c.words.map((w) => w.toString(16).padStart(6, "0"));
    expect(compile({ ...base(), source: undefined, words }, F).words).toEqual(c.words);
  });
  it("mistakes are explained and never thrown", () => {
    const bad = (more: object) => codes(compile({ ...base(), ...more }, F).errors);
    expect(codes(compile(null, F).errors)).toEqual(["format", "name", "source"]);
    for (const x of [[], 5, "x", { format: 1 }]) expect(compile(x, F).errors.length).toBeGreaterThan(0);
    expect(bad({ version: 2 })).toEqual(["version"]);
    expect(bad({ device: "other" })).toEqual(["device"]);
    expect(bad({ chip: "adsp2181" })).toEqual(["chip"]);
    expect(bad({ name: "" })).toEqual(["name"]);
    expect(bad({ source: "nop" })).toEqual(["setup", "empty", "ending"]);
    expect(bad({ source: prog("foo") })).toEqual(["syntax"]);
    expect(bad({ words: ["0288a2", "000020", "fc4000"] })).toEqual(["mismatch"]);
    expect(bad({ words: ["zz"] })).toEqual(["words"]);
    expect(bad({ coefs: { 14: 1 } })).toEqual(["coefs"]);
    expect(bad({ coefs: { "0x10": { hz: 5, ms: 3 } } })).toEqual(["coefs"]);
    expect(bad({ coefs: { "0x10": 1, "c(10)": 0 } })).toEqual(["coefs"]);
    for (const c of [{ curve: "hz", min: 0, max: 5 }, { curve: "nope" }, { min: 2, max: 1 }, { default: 3 }, { id: "" }]) expect(bad({ controls: [{ id: "a", slot: "0x20", ...c }] })).toEqual(["controls"]);
    expect(bad({ controls: [{ id: "a", slot: "0x20" }, { id: "b", slot: "0x20" }] })).toEqual(["controls"]);
    expect(codes(compile({ ...base(), coefs: { "0x77": 1 }, extra: 1, data: {} }, F).warnings)).toEqual(["field", "unread"]);
    expect(thrown(() => parseFile("{")).message).toMatch(/this file is no JSON/);
  });
  it("a format from before the kit stays as it was", () => {
    const own: typeof F = { chip: CHIP, device: "vp303", own: { format: "virtualizer-303/dsp-program", version: 1 }, more: ["midi"] };
    const old = { ...base(), format: "virtualizer-303/dsp-program", device: undefined, chip: undefined, midi: { pitch: "0x10" } }, c = compile(JSON.parse(JSON.stringify(old)), own);
    expect([c.errors, c.warnings, c.file.midi]).toEqual([[], [], { pitch: "0x10" }]);
    expect(Object.keys(newFile(own, "a", ""))).toEqual(["format", "version", "name", "author", "notes", "source", "coefs", "controls"]);
    expect(codes(compile(base(), own).errors)).toEqual(["format"]);
  });
  it("for a chip with neither an assembler nor a check of what is read, with tables beside the program", () => {
    const plain: Format = {
      device: "other", chip: {
        id: "plain", digits: 4, most: 8, plain: "cc", kinds: { cc: { unit: "", travel: "linear", help: "a controller", whole: true, word: (v) => Math.round(v), say: (v) => String(Math.round(v)) } },
        place: { read: (s) => Number(s), say: (n) => `controller ${n}` },
        data: { read: (s) => Number(s), say: String, digits: 4, most: 4, check: (at, w) => (at + w.length > 0x20 ? "it goes past the end" : null) }, check: (w) => ({ errors: w.length ? [] : [{ code: "empty", message: "there is no program" }], warnings: [] }),
      },
    };
    const file = { ...newFile(plain, "Talk", ""), words: ["0001", "ffff"], data: { "0x10": ["1234"] }, coefs: { 7: 100 }, controls: [{ id: "pitch", slot: 14, min: 0, max: 96, default: 32 }] }, c = compile(file, plain);
    expect([c.errors, c.warnings, c.words, c.data, [...c.start]]).toEqual([[], [], [1, 0xffff], [{ at: 0x10, words: [0x1234] }], [[7, 100], [14, 32]]]);
    const bad = compile({ ...file, words: undefined, source: "nop", data: { "0x1f": ["1", "2"], "0x1e": ["0001", "0002", "0003"] } }, plain).errors.map((e) => `${e.code}: ${e.message}`);
    expect(bad).toEqual([expect.stringContaining("this page can't make them from a source text"), expect.stringContaining("word 0 is not like"), "data: data 0x1e: it goes past the end"]);
  });
  it("controls travel over their range and back", () => {
    const c = compile({ ...newFile(F, "T", prog("lacc c(20)\nadd c(21),a\nadd c(22),a\nadd c(23),a")), controls: [
      { id: "hz", slot: "0x20", curve: "hz", min: 100, max: 10000, default: 1000 }, { id: "lin", slot: "0x21", min: -1, max: 1, default: 0 },
      { id: "sw", slot: "0x22", curve: "switch", off: { hz: 100 }, on: 0.5, default: true }, { id: "rise", slot: "0x23", curve: "riseMs", min: 0, max: 1000 }] }, F);
    expect(c.errors).toEqual([]);
    const [hz, lin, sw, rise] = c.controls as [never, never, never, never];
    expect([controlPosition(KINDS, hz, 1000), Math.round(controlValue(KINDS, hz, 0.5))]).toEqual([0.5, 1000]);
    expect([controlValue(KINDS, lin, 0), controlValue(KINDS, lin, 0.75), controlPosition(KINDS, lin, 0)]).toEqual([-1, 0.5, 0.5]);
    expect([controlWord(KINDS, sw, 0), controlWord(KINDS, sw, 1), c.start.get(0x22)]).toEqual([toWord(KINDS, "hz", 100), 0x40000000, 0x40000000]);
    expect([controlValue(KINDS, rise, 0), controlValue(KINDS, rise, 1), controlWord(KINDS, rise, 0)]).toEqual([0, 1000, FULL]);
    for (const k of c.controls) if (!k.ends) for (const p of [0, 0.3, 0.6, 1]) expect(controlPosition(KINDS, k, controlValue(KINDS, k, p))).toBeCloseTo(p, 9);
  });
});
