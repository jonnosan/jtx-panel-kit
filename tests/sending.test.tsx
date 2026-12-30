import { describe, expect, it } from "vitest";
import { Sending } from "../src/app/Sending.js";
import type { SendJob, SendState } from "../src/install/job.js";

const words = (v: unknown): string => (Array.isArray(v) ? v.map(words).join("") : v && typeof v === "object" && "props" in v ? words((v as { props: { children?: unknown } }).props.children) : typeof v === "string" || typeof v === "number" ? String(v) : "");
const show = (state: SendState, more: Partial<SendJob> = {}) =>
  words(Sending({ job: { state, stopping: false, held: false, elsewhere: false, ...more } as SendJob, of: 10, ready: true, label: "Send", send: () => undefined, stopMeans: () => "", none: "n", running: () => "r", done: "d", failed: () => "pull the adapter" }));
const failed: SendState = { is: "failed", confirmed: 4, written: true, stopped: false, why: "it broke" };

describe("the sending step", () => {
  it("while another tab sends, no outcome of this one is shown, whatever it was", () => {
    for (const s of [failed, { ...failed, ended: true }, { ...failed, refused: "tab" as const }, { is: "done" as const }, { is: "none" as const }]) {
      const t = show(s, { elsewhere: true });
      expect(t).toContain("Leave the unit's power on");
      expect(t).not.toContain("pull the adapter");
    }
    expect(show(failed)).toContain("pull the adapter");
  });
  it("while the browser can't tell whether another tab sends, the same", () => {
    const view = (v: unknown): unknown => (v && typeof v === "object" && typeof (v as { type?: unknown }).type === "function" ? view((v as { type: (p: unknown) => unknown }).type((v as unknown as { props: unknown }).props)) : v);
    for (const s of [failed, { ...failed, refused: "browser" as const }, { is: "done" as const }, { is: "none" as const }]) {
      const t = words(view(Sending({ job: { state: s, stopping: false, held: false, elsewhere: false, unsure: true } as unknown as SendJob, of: 10, ready: true, label: "", send: () => undefined, none: "n", running: () => "r", done: "d", failed: () => "pull the adapter" })));
      expect(t).toContain("Leave the unit's power on");
      expect(t).not.toContain("pull the adapter");
    }
  });
  it("everything went in and the check at the end failed: the bar is full, whatever a sender of the page's own calls confirmed", () => {
    const bar = (v: unknown): number | null => (Array.isArray(v) ? v.map(bar).find((x) => x !== null) ?? null : v && typeof v === "object" && "props" in v ? ((v as { type?: unknown }).type === "progress" ? (v as { props: { value: number } }).props.value : bar((v as { props: { children?: unknown } }).props.children)) : null);
    const at = (s: SendState) => bar(Sending({ job: { state: s, stopping: false, held: false, elsewhere: false } as unknown as SendJob, of: 10, ready: true, label: "", send: () => undefined, none: "", running: () => "", done: "", failed: () => "" }));
    expect([at(failed), at({ ...failed, unsound: true })]).toEqual([4, 10]);
  });
  it("power that must stay on is said also without words of the device's own", () => {
    expect(show({ ...failed, keepOn: true }, { held: true })).toMatch(/Leave the unit's power on.*It finished/);
  });
});
