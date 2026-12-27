/** A memory card as a folder, for tests and demo units: names as FAT has them, and a fault at the n-th touch (`fail`), as when it is pulled out. */
import type { FolderLike } from "../install/cardfolder.js";

export class Err extends Error {
  constructor(name: string, m = name) {
    super(m);
    this.name = name;
  }
}
/** As FAT does it: names without regard to big and small letters. A file is swapped in when it is closed. */
export class FakeFolder implements FolderLike {
  on = new Map<string, Uint8Array>();
  order: string[] = [];
  touches = 0;
  fail = -1;
  why = "NotFoundError";
  spoil = "";
  constructor(readonly name = "PYRAMID", at: Record<string, Uint8Array> = {}) {
    for (const [k, v] of Object.entries(at)) this.on.set(k, v);
  }
  private touch() {
    if (this.touches++ === this.fail) throw new Err(this.why === "NotFoundError" ? "InvalidStateError" : this.why, "pulled out");
  }
  private real(n: string) {
    return [...this.on.keys()].find((k) => k.toLowerCase() === n.toLowerCase());
  }
  get(n: string) {
    const k = this.real(n);
    return k === undefined ? undefined : this.on.get(k);
  }
  async *keys() {
    this.touch();
    yield* [...this.on.keys()];
  }
  async getFileHandle(n: string, o?: { create?: boolean }) {
    this.touch();
    if (!this.real(n)) {
      if (!o?.create) throw new Err("NotFoundError");
      this.on.set(n, new Uint8Array(0));
    }
    return {
      getFile: async () => (this.touch(), { size: this.get(n)!.length, arrayBuffer: async () => (this.touch(), new Uint8Array(this.get(n)!).buffer) }),
      createWritable: async () => {
        this.touch();
        let d = new Uint8Array(0);
        return { write: async (x: Uint8Array<ArrayBuffer>) => (this.touch(), void (d = x)), close: async () => (this.touch(), this.order.push(n), void this.on.set(this.real(n)!, n === this.spoil ? d.slice(1) : d)), abort: async () => undefined };
      },
    };
  }
}
