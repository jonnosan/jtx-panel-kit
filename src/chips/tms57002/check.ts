/** Looks through a TMS57002 program before it goes to a unit. The first aim is that the unit goes on answering: where the unit's processor reads coefficients
 *  through the last five instructions of the running program, those must be there and must be reached. It can't prove that a program sounds right. */
import type { Check, Finding } from "../../soundcode/program.js";
import { decodeWord, disassembleWord, encodeWord, hex, MAX_INSTRUCTIONS, setupLine } from "./asm.js";

/** How the chip is built into a device. */
export interface Board {
  /** samples a second */
  rate: number;
  /** the slot through which the device's processor reads any other: the program's ending serves it */
  hostSlot: number;
  /** what that processor is, for the owner: "the 8051" */
  host: string;
  /** the two setup words that go with the wiring */
  setup: readonly [number, number];
  /** instructions that one access of the delay memory takes */
  delaySlots: number;
}
export interface TmsCheck extends Check {
  /** up to and including `idle` */
  instructions: number;
  /** without the host's own slot: only these can be set */
  reads: number[];
  states: number[];
  dummies: number[];
  /** those of `reads` that a unit finds which only looks along the program (`surelyRead`) */
  sure: number[];
}
export const BRANCHES: ReadonlySet<string> = new Set(["b %i", "bgz %i", "blz %i", "bnz %i", "bv %i", "lbrk %i", "bioz %i"]);
/** Names that MAME gives no meaning, but which were seen to work on the chip. */
const PROVEN = new Set(["bioz %i", "zmac"]);
const stores = (n: string) => n === "sacc %c" || n === "smhc %c";
const sorted = (s: Iterable<number>) => [...s].sort((a, b) => a - b);

/** The slots that are read for certain, in every sample: c(xx), and c* after an lcak, up to the first branch. Firmware that looks through a program by itself, to
 *  leave out writes that would never land, can count on no more. @param prog instructions, without the setup words */
export function surelyRead(prog: readonly number[], hostSlot = 0xff): Set<number> {
  const out = new Set<number>();
  let ca: number | null = null;
  for (const w of prog) {
    const x = decodeWord(w), names = x?.ops.map((o) => o.text) ?? [];
    if (!x || names.some((n) => n === "idle" || n === "lcac %i" || (BRANCHES.has(n) && n !== "lbrk %i"))) break;
    if (names[0] === "lcak %i") ca = x.imm || null;
    else if (names[0] === "rptk %i") ca = null; // what it repeats may move the pointer many times
    else {
      const read = names.some((n) => n.includes("%c") && !stores(n)), slot = x.c.direct ?? ca;
      if (read && slot !== null && slot !== hostSlot) out.add(slot);
      if (x.c.inc) ca = read && ca !== null ? (ca + 1) & 0xff || null : null;
      if (names.includes("lcaa")) ca = null;
    }
  }
  return out;
}

/** @param words st0, st1, instructions @param lines the source line of each word */
export function checkProgram(words: ArrayLike<number>, board: Board, lines: readonly number[] = []): TmsCheck {
  const errors: Finding[] = [], warnings: Finding[] = [], { hostSlot, delaySlots } = board, [st0, st1] = board.setup;
  const END = [encodeWord(`lacc c(${hex(hostSlot)})`), encodeWord("lcaa"), encodeWord("lpc c*"), encodeWord("idle")] as const, BIOZ = encodeWord("bioz 00");
  const prog = Array.from(words).slice(2);
  while (prog.length && prog[prog.length - 1] === 0) prog.pop();
  const word = (i: number) => prog[i] ?? 0, text = (i: number) => { try { return disassembleWord(word(i)); } catch { return hex(word(i), 6); } };
  const say = (list: Finding[], code: string, message: string, index?: number) => {
    const line = index === undefined ? undefined : lines[index + 2];
    list.push({ code, message: index === undefined ? message : `instruction ${hex(index)} (${text(index)}): ${message}`, ...(index === undefined ? {} : { index }), ...(line ? { line } : {}) });
  };

  if (words.length < 3) say(errors, "empty", "there is no program");
  if (words[0] !== st0) say(warnings, "st0", `the first line should be "${setupLine(st0, 0)}", which matches how the chip is wired; it is 0x${hex(words[0] ?? 0, 6)}`);
  if (words[1] !== st1) say(warnings, "st1", `the second line is usually "${setupLine(st1, 1)}"; other settings are untested on this unit (it is 0x${hex(words[1] ?? 0, 6)})`);
  if (prog.length > MAX_INSTRUCTIONS) say(errors, "too-long", `${prog.length} instructions: the chip runs at most ${MAX_INSTRUCTIONS} a sample`);

  // the ending
  const idle = prog.length - 1, bioz = idle - 4;
  const ending = bioz >= 0 && END.every((w, i) => word(bioz + 1 + i) === w) && (word(bioz) & 0xffff00) === (BIOZ & 0xffff00);
  if (!ending) {
    say(errors, "ending", `A program must end with these five instructions, or the unit cannot read coefficients any more:\n    bioz @end\n    lacc c(${hex(hostSlot)})\n    lcaa\n    lpc c*\n    end: idle`, idle >= 0 ? idle : undefined);
  } else if ((word(bioz) & 0xff) !== idle) {
    say(errors, "bioz", `it must branch to the program's idle, ${hex(idle)}: with another target the chip never waits for the next sample`, bioz);
  }
  const body = Math.max(0, ending ? bioz : idle - 4); // with a bad ending its last lines say nothing more
  const last = ending && body ? decodeWord(word(body - 1)) : null;
  if (last?.ops[0]?.text === "rptk %i" && last.imm) say(errors, "repeat", "it repeats the instruction after it, which is the first one of the ending: put another instruction between them", body - 1);

  // instruction by instruction, in program order (a branch doesn't change what is found)
  const reads = new Set<number>(), stored = new Set<number>(), used = new Set<number>(), delay: { at: number; name: string }[] = [];
  let ca: number | null = 0, extra = 0; // the c* pointer, 0 at the start of every sample; cycles added by rptk
  /** a plain `lacc c(xx)` with another value going into A right after it, or the ending */
  const isDummy = (i: number) => decodeWord(word(i))?.ops.map((o) => o.text).join() === "lacc %c" && (i + 1 === body || /^lac[cd] /.test(decodeWord(word(i + 1))?.ops[0]?.text ?? ""));
  prog.forEach((w, i) => {
    const x = decodeWord(w);
    if (!x) return say(errors, "illegal", "this is no TMS57002 instruction", i);
    if (i >= body) return; // the ending
    const names = x.ops.map((o) => o.text);
    for (const o of x.ops) if (!o.known && !PROVEN.has(o.text)) say(warnings, "unknown", `what ${o.text.split(" ")[0]} does is not documented`, i);
    if (names.includes("idle") && i !== idle) say(errors, "idle", "there can be only one idle, at the end", i);
    if (names.some((n) => n.startsWith("lpc") || n.startsWith("lpd"))) say(errors, "host", `only the ending may send data to ${board.host}`, i);
    for (const n of names) {
      if (!BRANCHES.has(n) || n === "lbrk %i") continue;
      if (n === "bioz %i") say(errors, "bioz", "only the ending may use bioz", i);
      else if (x.imm > body) say(errors, "branch", `it goes past the host read at ${hex(body)}: branch to ${hex(body)} at most`, i);
      else if (x.imm <= i) say(errors, "loop", "it goes backwards: a loop can keep the program from ending in time, and the unit from answering", i);
    }
    if (names[0] === "rptk %i") extra += x.imm;
    if (names.some((n) => n.includes("%c"))) {
      const slot: number | null = x.c.direct ?? ca, read = names.some((n) => n.includes("%c") && !stores(n));
      if (slot === null) say(warnings, "pointer", "the address in c* is computed while it runs: the slots it uses are not checked", i);
      else {
        if (slot === hostSlot) say(errors, "host-slot", `c(${hex(hostSlot)}) belongs to the host read`, i);
        else {
          if (read) reads.add(slot);
          if (read && !isDummy(i)) used.add(slot);
          if (names.some(stores)) stored.add(slot);
        }
        if (x.c.inc) ca = (slot + 1) & 0xff;
      }
    }
    if (names.includes("lcak %i")) ca = x.imm;
    if (names.includes("lcaa") || names.includes("lcac %i")) ca = null;
    for (const n of names) if (/^(wre|rde|srbd)/.test(n)) delay.push({ at: i + extra, name: n.split(" ")[0] as string });
    // a product is ready two instructions later
    if (names.some((n) => /^(mpyu?|mac[su]?|ampy|amac) /.test(n)) && i + 1 < body && decodeWord(word(i + 1))?.ops.some((o) => /,m$|^dom|^smhc|^smhd|^slm|^smld/.test(o.text))) {
      say(warnings, "early", "it reads the product of the multiply before last: the one just above is ready only one instruction later", i + 1);
    }
  });
  if (prog.length + extra > MAX_INSTRUCTIONS && prog.length <= MAX_INSTRUCTIONS) {
    say(errors, "too-long", `${prog.length} instructions and ${extra} repeats: the chip has time for ${MAX_INSTRUCTIONS} a sample`);
  }

  // delay memory: an access needs its time before the next one, and before its answer is picked up (also across samples)
  const total = prog.length + extra;
  delay.forEach((a, k) => {
    if (a.name === "srbd") return;
    const b = delay[(k + 1) % delay.length] ?? a, gap = k + 1 < delay.length ? b.at - a.at : b.at + total - a.at;
    if (gap < delaySlots) say(warnings, "delay", `${a.name} is followed by ${b.name} after ${gap} instructions: the delay memory needs about ${delaySlots}`);
  });
  if (!errors.length && !reads.size) say(warnings, "no-slots", "the program reads no coefficient: nothing can control it");
  return {
    errors, warnings, instructions: prog.length, reads: sorted(reads), sure: sorted(surelyRead(prog, hostSlot)), states: sorted([...reads].filter((k) => stored.has(k))),
    dummies: sorted([...reads].filter((k) => !used.has(k) && !stored.has(k))),
  };
}
