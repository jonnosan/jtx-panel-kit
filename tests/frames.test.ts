/** SysEx with commands of its own, between a session and a pretend unit; and the README's table of claims. */
import { describe, expect, it } from "vitest";
import { claimRows, claimRowsIn } from "../src/core/claims.js";
import { Frames } from "../src/core/frames.js";
import { Session } from "../src/core/session.js";
import { Simulator } from "../src/core/simulator.js";

const wire = new Frames([0xf0, 0x7d, 0x12, 0x34]);
class Unit extends Simulator {
  readonly name = "unit";
  protected loop() {}
  protected short() {}
  protected answer(m: Uint8Array) {
    const r = wire.parse(m);
    return r?.cmd === 1 ? wire.reply(1, 7) : r?.cmd === 3 ? wire.reply(3, ...r.data, 5) : r && wire.refuse(r.cmd);
  }
}
describe("frames", () => {
  it("a session asks and is answered", async () => {
    const u = new Unit(2, { queue: 2 }), heard: unknown[] = [];
    u.start();
    const s = new Session(u, { message: wire.message(1), match: (m) => wire.answer(1, m, 1)?.[0] }, 200, undefined, { heard: (b) => heard.push(b) });
    expect([...(await s.run((x) => x(wire.message(3, 9), (m) => wire.answer(3, m, 2))))!]).toEqual([9, 5]);
    expect(heard).toContain(7);
    expect(await s.run((x) => x(wire.message(4), (m) => wire.refusal(m) ?? undefined))).toBe(4);
    u.close();
  });
  it("another header, a cut message, another length or command are not the answer", () => {
    const a = wire.reply(3, 1, 2);
    expect([...a]).toEqual([0xf0, 0x7d, 0x12, 0x34, 0x43, 1, 2, 0xf7]);
    expect([wire.answer(3, a, 3), wire.answer(2, a), wire.parse(a.slice(0, -1)), wire.parse(Uint8Array.of(0xf0, 0x7d, 0x12, 0x35, 0x43, 0xf7)), wire.parse(Uint8Array.of(0xf0, 0x7d, 0x12, 0x34, 0xf7)), wire.refusal(a)]).toEqual([undefined, undefined, null, null, null, null]);
    expect([...wire.answer(3, a)!]).toEqual([1, 2]);
  });
  it("nothing over 7F goes into a message", () => {
    for (const b of [128, 255, -1, 1.5, NaN]) expect(() => wire.message(1, b)).toThrow("0 to 127");
    expect(() => wire.reply(0x50)).toThrow("0 to 127");
    expect(() => new Frames([0x7d])).toThrow("F0");
  });
});
it("the README's table of claims is read whole, and no other table with it", () => {
  const rows = claimRows({ a: { part: "A", unit: false, how: "Not tried" }, b: { part: "B", unit: true, how: "On our unit" } });
  const head = "| Part | On a real unit | How |\n|---|---|---|\n", other = "| CC | What |\n|---|---|\n| 1 | X |\n\n";
  expect(claimRowsIn(`${other}${head}${rows.join("\n")}\n\n${other}`)).toEqual(rows);
  expect(claimRowsIn(`${head}${rows.join("\n")}\n| Safari | yes | On our unit |`)).not.toEqual(rows);
  expect(() => claimRowsIn(other)).toThrow("must be one");
  expect(() => claimRowsIn(head + "\n" + head)).toThrow("must be one");
});
