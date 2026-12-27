/** SysEx of a firmware that has commands of its own, in the plainest form: a header from F0 on, a command, its data, F7. The answer has the same
 *  header, the command plus `answer`, and data. For a firmware that peeks, pokes and calls there is core/monitor. No I/O here, and no device:
 *
 *      const wire = new Frames([0xf0, 0x7d, 0x12, 0x34]);
 *      const ping = { message: wire.message(1), match: (m) => wire.answer(1, m, 1)?.[0] };         // for Session: the build number
 *      const face = await x(wire.message(3), (m) => wire.answer(3, m, 38));                        // inside a job: 38 bytes, or another message
 *      protected answer(m) { const r = wire.parse(m); return r?.cmd === 1 ? wire.reply(1, 7) : r && wire.refuse(r.cmd); }    // the demo unit */
export class Frames {
  /** @param header from F0 on; @param plus what an answer's command has added; @param refused the command of "no", with the refused one as its data */
  constructor(readonly header: readonly number[], private readonly plus = 0x40, private readonly refused = 0x7f) {
    if (header[0] !== 0xf0) throw new RangeError("a SysEx header begins with F0");
    seven(header.slice(1));
  }
  /** A command to the unit. */
  message(cmd: number, ...data: number[]): Uint8Array {
    seven([cmd, ...data]);
    return Uint8Array.of(...this.header, cmd, ...data, 0xf7);
  }
  /** The unit's answer to `cmd`: for the demo unit. */
  reply(cmd: number, ...data: number[]) {
    return this.message(cmd + this.plus, ...data);
  }
  refuse(cmd: number) {
    return this.message(this.refused, cmd);
  }
  /** The command and its data, or null: not a message of this kind. */
  parse(m: Uint8Array): { cmd: number; data: Uint8Array } | null {
    const at = this.header.length;
    if (m.length < at + 2 || m[m.length - 1] !== 0xf7 || !this.header.every((b, i) => m[i] === b)) return null;
    return { cmd: m[at] ?? 0, data: m.slice(at + 1, -1) };
  }
  /** The data of the answer to `cmd`, or undefined: another message, or one of another length. What a request takes as its `match`. Where answers can
   *  be mistaken for one another (a key's down and its up), have the unit send back what it was asked, and compare that too. */
  answer(cmd: number, m: Uint8Array, length?: number): Uint8Array | undefined {
    const r = this.parse(m);
    return r?.cmd === cmd + this.plus && (length === undefined || r.data.length === length) ? r.data : undefined;
  }
  /** The command that this message refuses, or null. */
  refusal(m: Uint8Array): number | null {
    const r = this.parse(m);
    return r?.cmd === this.refused && r.data.length === 1 ? (r.data[0] ?? null) : null;
  }
}
/** A byte over 7F would end the message, or begin another one. */
function seven(b: readonly number[]) {
  const wrong = b.find((x) => !Number.isInteger(x) || x < 0 || x > 127);
  if (wrong !== undefined) throw new RangeError(`${wrong} can't go into a SysEx message: 0 to 127 only`);
}
