import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { keepFile } from "../src/files/save.js";

const g = globalThis as unknown as Record<string, unknown>;
let did: string[] = [], file: unknown = null;
const error = (name: string) => Object.assign(new Error(name), { name });
const place = (at: "none" | "create" | "write" | "close", e = error("QuotaExceededError")) => async () => ({
  createWritable: async () => {
    if (at === "create") throw e;
    return { write: async (d: Blob) => { if (at === "write") throw e; file = await d.arrayBuffer(); }, close: async () => { if (at === "close") throw e; did.push("closed"); }, abort: async () => void did.push("aborted") };
  },
});
beforeEach(() => {
  did = [], file = null;
  g.window = {};
  g.document = { createElement: () => ({ click: () => void did.push("download") }) };
  URL.createObjectURL = () => "blob:x";
  URL.revokeObjectURL = () => undefined;
});
afterEach(() => void (delete g.window, delete g.document));

describe("saving a file that matters", () => {
  it("saved only when it is closed; what the owner's place refused is failed, whatever the error is called", async () => {
    g.window = { showSaveFilePicker: place("none") };
    expect([await keepFile("a", Uint8Array.of(1, 2)), did, new Uint8Array(file as ArrayBuffer)]).toEqual(["saved", ["closed"], Uint8Array.of(1, 2)]);
    for (const at of ["create", "write", "close"] as const) for (const name of ["QuotaExceededError", "AbortError"]) {
      did = [];
      g.window = { showSaveFilePicker: place(at, error(name)) };
      expect([await keepFile("a", Uint8Array.of(1)), did], `${at} ${name}`).toEqual(["failed", at === "create" ? [] : ["aborted"]]);
    }
  });
  it("no: only when the dialog was closed; a download where there is no dialog", async () => {
    g.window = { showSaveFilePicker: async () => { throw error("AbortError"); } };
    expect([await keepFile("a", Uint8Array.of(1)), did]).toEqual(["no", []]);
    g.window = { showSaveFilePicker: async () => { throw error("SecurityError"); } };
    expect([await keepFile("a", Uint8Array.of(1)), did]).toEqual(["given", ["download"]]);
    g.window = {};
    expect(await keepFile("a", Uint8Array.of(1))).toBe("given");
  });
  it("what is saved is what was there at the click", async () => {
    const mine = Uint8Array.of(1, 1);
    let go: () => void = () => undefined;
    g.window = { showSaveFilePicker: async () => (await new Promise<void>((r) => (go = r)), place("none")()) };
    const saving = keepFile("a", mine);
    mine.fill(9);
    go();
    await saving;
    expect(new Uint8Array(file as ArrayBuffer)).toEqual(Uint8Array.of(1, 1));
  });
});
