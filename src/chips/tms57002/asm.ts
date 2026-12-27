/** Assembler and disassembler for the TMS57002, a TI sound chip. One instruction word a line; `#` starts a comment:
 *
 *      mac d*+,c*+ ; add c(05),a     # an arithmetic half and a store / mode half, either may be absent
 *      bioz 1f                       # a branch: the instruction's number in hex
 *      end: idle                     # a label; `bioz @end` branches to it
 *      nop
 *      st0 diri plri diro plro sel m=2      # the two setup words that start a program
 *      st1 movm
 *
 *  A line may end with `{mem=0x123}` to force the 11-bit operand field. Upper case and free spacing are taken, and an error names the line and what is wrong.
 *
 *  A word is 24 bits: 23-18 the category-1 code, 17-11 the category-2 code, 10-0 the memory operand; or 0x3F in 23-18 for category 3, with the code in
 *  17-11 and an immediate in 7-0. The instructions' names and codes are MAME's (optable.ts, with its licence). */
import type { Finding } from "../../soundcode/program.js";
import { BY_TEXT, type Op, OPS, opByCode } from "./optable.js";

/** What a program can have: ST0, ST1 and 256 instructions. */
export const MAX_INSTRUCTIONS = 256, PROGRAM_WORDS = MAX_INSTRUCTIONS + 2;

type Field = readonly [name: string, low: number, bits: number];
const ST0: readonly Field[] = [["incs", 0, 1], ["diri", 1, 1], ["fi", 2, 1], ["sim", 3, 1], ["plri", 5, 1], ["pbci", 6, 1], ["diro", 7, 1], ["fo", 8, 1], ["som", 9, 2], ["plro", 11, 1],
  ["pbco", 12, 1], ["cns", 13, 1], ["word", 14, 1], ["sel", 15, 1], ["m", 16, 2], ["sram", 21, 1]];
const ST1: readonly Field[] = [["aov", 0, 1], ["sfai", 1, 1], ["sfao", 2, 1], ["aovm", 3, 1], ["movm", 5, 1], ["mov", 6, 1], ["sfma", 7, 2], ["sfmo", 11, 2], ["rnd", 15, 3], ["crm", 18, 2],
  ["dbp", 20, 1], ["cas", 21, 1]];
const SETUP = [ST0, ST1] as const;

/** Everything wrong with a source text: one of `problems` for each bad line, all of them in `message`. */
export class AsmError extends Error {
  constructor(readonly problems: readonly Omit<Finding, "code">[]) {
    super(problems.map((p) => (p.line ? `line ${p.line}: ` : "") + p.message).join("\n"));
    this.name = "AsmError";
  }
}
export const hex = (v: number, n = 2) => v.toString(16).padStart(n, "0");

/** d(xx) or c(xx): `direct`. d* or c*: neither. d*+ or c*+: `inc`. */
export interface Operand { direct?: number; inc?: boolean }
function operand(s: string): Operand {
  const m = /\(([0-9a-f]{2})\)/.exec(s);
  return m ? { direct: parseInt(m[1] as string, 16) } : { inc: s.endsWith("+") };
}
/** The 11-bit operand field. */
function memField(d: Operand | null, c: Operand | null): number {
  if (c?.direct !== undefined) {
    if (d?.direct !== undefined) throw new Error(`d(${hex(d.direct)}) and c(${hex(c.direct)}) in one instruction: only one operand can have an address, the other must be d* or c* (set by lirk / lcak)`);
    return 0x500 | c.direct | (d?.inc ? 0x200 : 0);
  }
  if (d?.direct !== undefined) return 0x100 | d.direct | (c?.inc ? 0x200 : 0);
  return (d?.inc ? 0x80 : 0) | (c?.inc ? 0x200 : 0);
}

/** the forms of each instruction, for the "is written" of a wrong one */
const FORMS = new Map<string, string[]>();
for (const o of OPS) {
  const n = o.text.split(" ")[0] as string;
  FORMS.set(n, [...(FORMS.get(n) ?? []), o.text.replace(/%d/g, "d(xx)").replace(/%c/g, "c(xx)").replace(/%i/g, "xx")]);
}
function unknown(text: string) {
  const name = text.split(/[ (]/)[0] as string, forms = FORMS.get(name);
  return new Error(forms ? `"${text}": ${name} is written ${forms.slice(0, 6).join(" | ")}${forms.length > 6 ? " ..." : ""} (xx = two hex digits)` : `unknown instruction "${text}"`);
}
type Label = (name: string) => number;
/** One half of an instruction. */
function parsePart(text: string, label: Label): { op: Op; mem: string[]; imm: number } {
  const mem: string[] = [];
  const t = text.replace(/\b([dc])(\([0-9a-f]{2}\)|\*\+?)/g, (all, kind: string) => (mem.push(all), `%${kind}`));
  const plain = BY_TEXT.get(t);
  if (plain) return { op: plain, mem, imm: 0 };
  const m = /^(.* )(?:(?:0x)?([0-9a-f]{1,2})|@(\w+))$/.exec(t), op = m ? BY_TEXT.get(`${m[1]}%i`) : undefined;
  if (!m || !op) throw unknown(text);
  return { op, mem, imm: m[3] === undefined ? parseInt(m[2] as string, 16) : label(m[3]) };
}

/** One instruction (no comment, no label) as a 24-bit word. `label`: the instruction number of an `@name`. */
export function encodeWord(source: string, label: Label = (n) => { throw new Error(`no label "${n}"`); }): number {
  let text = source.toLowerCase().trim(), forced: number | null = null;
  const m = /\{mem=(0x[0-9a-f]+|\d+)\}\s*$/.exec(text);
  if (m) {
    forced = Number(m[1]);
    if (forced > 0x7ff) throw new Error(`{mem=${m[1]}}: the operand field has 11 bits`);
    text = text.slice(0, m.index).trim();
  }
  text = text.replace(/\s+/g, " ").replace(/ ?([,()]) ?/g, "$1").replace(/([a-z])([dc]\*)/g, "$1 $2");
  if (text === "" || text === "nop") return forced ?? 0;
  const code: { 1?: number; 2?: number } = {}, seen: { d?: string; c?: string } = {}, halves = text.split(";").map((s) => s.trim());
  for (const half of halves) {
    if (half === "") throw new Error('nothing on one side of the ";"');
    const { op, mem, imm } = parsePart(half, label);
    if (op.cat === 3) {
      if (halves.length > 1) throw new Error(`"${half}" takes the whole word: nothing can share it`);
      const last = op.text.includes("%i") ? ((forced ?? 0) & 0x700) | imm : (forced ?? 0);
      return ((0x3f << 18) | (op.op << 11) | last) >>> 0;
    }
    if (code[op.cat] !== undefined) {
      throw new Error(op.cat === 1 ? "two arithmetic instructions in one word: a word has one, plus one store or mode change" : "two store / mode instructions in one word: a word has one, plus one arithmetic instruction");
    }
    code[op.cat] = op.op;
    for (const s of mem) {
      const kind = s[0] as "d" | "c", other = seen[kind];
      if (other && other !== s) throw new Error(`${other} and ${s} in one instruction: both halves share one ${kind} operand`);
      seen[kind] = s;
    }
  }
  const mem = forced ?? memField(seen.d ? operand(seen.d) : null, seen.c ? operand(seen.c) : null);
  return (((code[1] ?? 0) << 18) | ((code[2] ?? 0) << 11) | mem) >>> 0;
}
function setupWord(text: string, which: 0 | 1): number {
  const fields = SETUP[which];
  let v = 0;
  for (const tok of text.split(/\s+/).filter(Boolean)) {
    if (/^0x[0-9a-f]{1,6}$/.test(tok)) return parseInt(tok, 16);
    const [name, val] = tok.split("="), f = fields.find((x) => x[0] === name);
    if (!f) throw new Error(`st${which} has no field "${name}" (it has ${fields.map((x) => x[0]).join(" ")})`);
    const n = val === undefined ? 1 : Number(val);
    if (!Number.isInteger(n) || n < 0 || n >= 1 << f[2]) throw new Error(`${name}=${val}: 0 to ${(1 << f[2]) - 1}`);
    v |= n << f[1];
  }
  return v >>> 0;
}

export interface Assembled {
  /** 24-bit words, st0 and st1 included */
  words: number[];
  /** the source line of each word */
  lines: number[];
  /** name -> instruction number */
  labels: Map<string, number>;
  /** the text starts with st0 and st1, and has them nowhere else */
  setup: boolean;
}
/** Throws an `AsmError` with every bad line. */
export function assemble(source: string): Assembled {
  const items: { text: string; line: number }[] = [], problems: Omit<Finding, "code">[] = [], labels = new Map<string, number>();
  let instructions = 0, over = 0; // the line of the first instruction too many
  source.split(/\r\n|\r|\n/).forEach((raw, i) => {
    let text = (raw.split("#")[0] as string).trim();
    for (let m = /^([a-z_]\w*)\s*:\s*/i.exec(text); m; m = /^([a-z_]\w*)\s*:\s*/i.exec(text)) {
      const name = (m[1] as string).toLowerCase();
      if (labels.has(name)) problems.push({ line: i + 1, message: `label "${name}" is already used` });
      labels.set(name, instructions);
      text = text.slice(m[0].length);
    }
    if (!text) return;
    items.push({ text, line: i + 1 });
    if (!/^st[01]\b/i.test(text) && ++instructions === MAX_INSTRUCTIONS + 1) over = i + 1;
  });
  if (over) problems.push({ line: over, message: `the program has ${instructions} instructions: the chip runs at most ${MAX_INSTRUCTIONS} a sample` });
  const lookup = (name: string) => {
    const at = labels.get(name);
    if (at === undefined) throw new Error(`no label "${name}"`);
    return at & 0xff; // past 255 only in a program that is too long, which is an error of its own
  };
  const words = items.map(({ text, line }) => {
    try {
      const m = /^(st0|st1)\b\s*(?:=\s*)?(.*)$/.exec(text.toLowerCase());
      return m ? setupWord(m[2] as string, m[1] === "st0" ? 0 : 1) : encodeWord(text, lookup);
    } catch (e) {
      problems.push({ line, message: (e as Error).message });
      return 0;
    }
  });
  if (problems.length) throw new AsmError(problems.sort((a, b) => (a.line ?? 0) - (b.line ?? 0)));
  const setup = items.length >= 2 && items.every((x, i) => (i < 2 ? x.text.toLowerCase().startsWith(`st${i}`) : !/^st[01]\b/i.test(x.text)));
  return { words, lines: items.map((x) => x.line), labels, setup };
}

/** What a word consists of, or null: it is no instruction. */
export function decodeWord(w: number): { ops: Op[]; imm: number; d: Operand; c: Operand } | null {
  const mem = w & 0x7ff, second = (w >>> 11) & 0x7f;
  if (w >>> 18 === 0x3f) {
    const op = opByCode(3, second);
    return op ? { ops: [op], imm: w & 0xff, d: {}, c: {} } : null;
  }
  const ops: Op[] = [];
  for (const [cat, code] of [[1, w >>> 18], [2, second]] as const) {
    if (!code) continue;
    const op = opByCode(cat, code);
    if (!op) return null;
    ops.push(op);
  }
  const primary: Operand = mem & 0x100 ? { direct: mem & 0xff } : { inc: !!(mem & 0x80) }, other: Operand = { inc: !!(mem & 0x200) };
  return { ops, imm: 0, d: mem & 0x400 ? other : primary, c: mem & 0x400 ? primary : other };
}
const operandText = (kind: string, o: Operand) => (o.direct !== undefined ? `${kind}(${hex(o.direct)})` : `${kind}*${o.inc ? "+" : ""}`);
/** One instruction word as text that assembles to the same word again (`{mem=...}` is added where the spelling alone would not). */
export function disassembleWord(w: number): string {
  const x = decodeWord(w);
  if (!x) throw new Error(`${hex(w, 6)} is no TMS57002 instruction`);
  const text = x.ops.map((o) => o.text.replace(/%d/g, operandText("d", x.d)).replace(/%c/g, operandText("c", x.c)).replace("%i", hex(x.imm))).join(" ; ") || "nop";
  try {
    if (encodeWord(text) === w) return text;
  } catch {
    // it needs the forced field
  }
  return `${text} {mem=0x${hex(w & 0x7ff, 3)}}`;
}
/** A setup word as its line, `which` 0 or 1. Bits without a name are kept by writing the word in hex. */
export function setupLine(w: number, which: 0 | 1): string {
  const text = SETUP[which].flatMap(([name, low, bits]) => {
    const v = (w >>> low) & ((1 << bits) - 1);
    return v ? [bits === 1 ? name : `${name}=${v}`] : [];
  }).join(" ");
  return `st${which} ${setupWord(text, which) === w ? text : `= 0x${hex(w, 6)}`}`.trim();
}
/** A whole program (st0, st1, instructions) as source text. */
export const disassembleProgram = (words: ArrayLike<number>) => `${[setupLine(words[0] ?? 0, 0), setupLine(words[1] ?? 0, 1), ...Array.from(words).slice(2).map(disassembleWord)].join("\n")}\n`;

/** The bytes a chip is loaded with: 3 a word, high byte first, filled up with zero words to `total` words. */
export function toBytes(words: ArrayLike<number>, total = words.length): Uint8Array {
  const out = new Uint8Array(total * 3);
  for (let i = 0; i < words.length; i++) {
    const w = words[i] as number;
    out.set([(w >>> 16) & 0xff, (w >>> 8) & 0xff, w & 0xff], 3 * i);
  }
  return out;
}
export function fromBytes(bytes: ArrayLike<number>): number[] {
  const out: number[] = [];
  for (let i = 0; i + 2 < bytes.length; i += 3) out.push(((bytes[i] as number) << 16) | ((bytes[i + 1] as number) << 8) | (bytes[i + 2] as number));
  return out;
}
