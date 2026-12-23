import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { Monitor, from7, v7 } from "../src/core/monitor.js";
import { NoAnswer, Session } from "../src/core/session.js";
import { Log } from "../src/core/log.js";
import type { Port } from "../src/core/port.js";

const mon = new Monitor([0xf0, 0x7d, 0x41, 0x56], 256, [{ from: 0, to: 0x1000, proof: "a test" }]);
class Script implements Port {
  name = "script";
  sent: number[][] = [];
  ears = new Set<(m: Uint8Array) => void>();
  constructor(private reply: (m: Uint8Array, n: number) => { after: number; m: Uint8Array } | null) {}
  send(m: Uint8Array) {
    const r = this.reply(m, this.sent.push(Array.from(m)));
    if (r) setTimeout(() => this.ears.forEach((e) => e(r.m)), r.after);
  }
  listen(f: (m: Uint8Array) => void) {
    this.ears.add(f);
    return () => void this.ears.delete(f);
  }
  close() {}
}
const ping = { message: mon.encode({ op: "ping" }), match: (m: Uint8Array) => (mon.decodeReply(m)?.op === "ping" ? true : undefined) };
const call = (a: number) => mon.encode({ op: "call", address: a, args: [] });
const result = (m: Uint8Array) => {
  const r = mon.decodeReply(m);
  return r?.op === "call" ? r.result : undefined;
};
const honest = (m: Uint8Array) => {
  const r = mon.decodeRequest(m);
  return r?.op === "ping" ? mon.encodeReply({ op: "ping", info: [1] }) : r?.op === "call" ? mon.encodeReply({ op: "call", result: r.address }) : null;
};

describe("the monitor's messages", () => {
  it("numbers of 32 bits go both ways", () => {
    for (const n of [0, 1, 127, 128, 0x20013f48, 0x80000001, 0xffffffff]) expect(from7(v7(n, 5), 0, 5)).toBe(n);
  });
  it("matches the bytes of the firmware's own tests", () => {
    expect(Array.from(mon.encode({ op: "ping" }))).toEqual([0xf0, 0x7d, 0x41, 0x56, 0, 0xf7]);
    expect(Array.from(mon.encode({ op: "peek", address: 0x20013f48, length: 84 }))).toEqual([0xf0, 0x7d, 0x41, 0x56, 1, 0x48, 0x7e, 4, 0, 2, 84, 0, 0xf7]);
  });
  it("requests and replies survive the round trip; broken ones are null", () => {
    const data = Uint8Array.from({ length: 256 }, (_, i) => i);
    expect(mon.decodeRequest(mon.encode({ op: "poke", address: 5, data }))).toEqual({ op: "poke", address: 5, data });
    expect(mon.decodeReply(mon.encodeReply({ op: "peek", address: 9, data }))).toEqual({ op: "peek", address: 9, data });
    const short = mon.encodeReply({ op: "peek", address: 9, data }).slice(0, -3);
    expect(mon.decodeReply(short)).toBeNull();
    expect(mon.decodeRequest(Uint8Array.of(0xf0, 0x7e, 0x7f, 6, 1, 0xf7))).toBeNull();
    expect(() => mon.encode({ op: "peek", address: 0, length: 257 })).toThrow(RangeError);
  });
});

describe("the session", () => {
  it("sends nothing but a ping first, and one request at a time", async () => {
    let open = 0, most = 0;
    const p = new Script((m) => {
      most = Math.max(most, ++open);
      setTimeout(() => open--, 4);
      return { after: 5, m: honest(m) as Uint8Array };
    });
    const s = new Session(p, ping);
    await Promise.all([1, 2, 3].map((a) => s.run((x) => x(call(a), result))));
    expect(p.sent[0]).toEqual(Array.from(ping.message));
    expect(p.sent.length).toBe(4);
    expect(most).toBe(1);
  });
  it("keeps only the newest waiting value of a knob, and polls last", async () => {
    const p = new Script((m) => ({ after: 2, m: honest(m) as Uint8Array }));
    const s = new Session(p, ping);
    const first = s.run((x) => x(call(1), result));
    const poll = s.run((x) => x(call(99), result), { low: true });
    const knob = [10, 11, 12].map((a) => s.run((x) => x(call(a), result), { key: "tune" }));
    expect(await Promise.all(knob)).toEqual([undefined, undefined, 12]);
    await Promise.all([first, poll]);
    expect(p.sent.map((m) => from7(m, 5, 5)).slice(1)).toEqual([1, 12, 99]);
  });
  it("after a missed answer pings first, and never takes the late one for the next", async () => {
    const p = new Script((m, n) => ({ after: n === 2 ? 60 : 1, m: honest(m) as Uint8Array })); // the first call answers late
    const s = new Session(p, ping, 40);
    await expect(s.run((x) => x(call(1), result))).rejects.toThrow(NoAnswer);
    expect(s.status.phase).toBe("silent");
    await new Promise((r) => setTimeout(r, 30));
    expect(await s.run((x) => x(call(2), result))).toBe(2);
    expect(p.sent.map((m) => m[4])).toEqual([0, 3, 0, 3]); // ping, call, ping, call: the first call is not repeated
    expect(s.status.phase).toBe("ready");
  });
});

it("the kit names no device", () => {
  for (const dir of ["src/core", "src/view"]) for (const f of readdirSync(dir)) expect(readFileSync(`${dir}/${f}`, "utf8"), f).not.toMatch(/apps\/|ave-?100|0x2001|audota|sr-?18|alesis|0x42e|0x1fd/i);
});

it("the log keeps no polling unless asked, cuts long messages and stays inside its size", () => {
  const log = new Log((_d, m) => ({ text: m[0] === 1 ? "poll" : "", poll: m[0] === 1 }), 1000);
  log.add("out", Uint8Array.of(1));
  expect([log.entries.length, log.pollCount]).toEqual([0, 1]);
  log.all = true;
  log.add("out", Uint8Array.of(1));
  log.add("in", new Uint8Array(700));
  expect([log.entries.length, log.entries[1]?.bytes.length, log.entries[1]?.size, log.entries[1]?.text]).toEqual([2, 80, 700, "unknown"]);
  for (let i = 0; i < 100; i++) log.add("in", new Uint8Array(200));
  expect(log.entries.length).toBe(12);
});
