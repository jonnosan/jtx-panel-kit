/** The TMS57002 for `soundcode/program`: its assembler, its checks, its kinds of value and its coefficient slots, built into a certain device.
 *
 *      const CHIP = tms57002({ rate: 46875, hostSlot: 0xff, host: "the 8051", setup: [0x0288a2, 0x000020], delaySlots: 14 });
 *      const c = compile(parseFile(text), { chip: CHIP, device: "example" }); */
import type { Chip, Finding, Places } from "../../soundcode/program.js";
import { AsmError, assemble, disassembleProgram, hex, PROGRAM_WORDS, setupLine } from "./asm.js";
import { type Board, checkProgram, type TmsCheck } from "./check.js";
import { kindsAt } from "./coef.js";

/** A coefficient slot: 20 (a decimal number), "0x14" or "c(14)". The last one, c(ff), can't be stored to. */
export const SLOTS: Places = {
  read(s) {
    const m = typeof s === "string" ? /^(?:0x([0-9a-f]{1,2})|c\(([0-9a-f]{2})\))$/i.exec(s.trim()) : null, n = m ? parseInt((m[1] ?? m[2]) as string, 16) : s;
    if (typeof n !== "number" || !Number.isInteger(n) || n < 0 || n > 0xfe) throw new Error(`${JSON.stringify(s)} is no slot: write "0x14" or "c(14)", from 0x00 to 0xfe`);
    return n;
  },
  say: (n) => `c(${hex(n)})`,
};
export function tms57002(board: Board): Chip<TmsCheck> {
  const setup: Finding = { code: "setup", message: `a program starts with the two setup lines "${setupLine(board.setup[0], 0)}" and "${setupLine(board.setup[1], 1)}", and has no others` };
  return {
    id: "tms57002", digits: 6, most: PROGRAM_WORDS, kinds: kindsAt(board.rate), plain: "linear", place: SLOTS,
    assemble(source) {
      try {
        const a = assemble(source);
        return { words: a.words, lines: a.lines, findings: a.setup ? [] : [setup] };
      } catch (e) {
        if (!(e instanceof AsmError)) throw e;
        return { words: [], lines: [], findings: e.problems.map((p) => ({ code: "syntax", ...p })) };
      }
    },
    disassemble: disassembleProgram,
    check: (words, lines) => checkProgram(words, board, lines),
  };
}
