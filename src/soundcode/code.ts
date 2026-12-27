/** What a page's "Sound code" tab knows (app/SoundCode draws it): the programs there are, a file of the owner's own with what the checks found in it, what
 *  runs, and where its controls stand. One for the page, kept outside the view, so that a change of tab loses nothing. The device gives its programs and the
 *  steps that send them (soundcode/loader); its own extras (waves, speech, an editor) go into the tab beside it. */
import type { Loader, Outcome, Runs, Step } from "./loader.js";
import type { Control, Finding, Kinds } from "./program.js";

/** A program that can be loaded. A device adds to it what it needs to send it. */
export interface Entry {
  id: string;
  name: string;
  /** what it is, in a sentence or two */
  about?: string;
  controls?: readonly Control[];
}
/** What became of a file: without a `program` it can't be used, and `errors` says why. */
export interface Read<P extends Entry> {
  /** its `id` is given by the page: `load` must use the one it gets */
  program: P | null;
  errors: readonly Finding[];
  warnings: readonly Finding[];
}
export type Values = ReadonlyMap<string, number>;
export interface CodeDevice<P extends Entry, X = unknown> {
  programs: readonly P[];
  /** the connection's, or null: no unit */
  loader(): Loader<X> | null;
  /** Why this can't be done just now, for the owner ("This needs firmware 1.4."), or "". Another job under way needs no mention: the loader refuses then */
  cannot(what: "load" | "back" | "store"): string;
  /** The last step that changes what runs must leave { is: "ours", id: p.id, name: p.name }. `values`: where its controls are to stand, by their id */
  load(p: P, values: Values): readonly Step<X>[];
  back(): readonly Step<X>[];
  /** "the stock sound", "the 303": what runs without a program of ours */
  stock: string;
  /** what is lost and when: "Nothing is changed in the unit's memory: all of it is gone when the unit is switched off." */
  lost: string;
  /** Before something that the owner should agree to (a new program can be loud); core/asking. False: not now */
  ask?(what: "load" | "store", p: P): Promise<boolean>;
  /** what to say after a load, behind "NAME runs." */
  after?(p: P): string;
  /** the chip's kinds of value: what the controls' numbers mean */
  kinds?: Kinds;
  /** A control of the running program was moved. It is called for every step of a hand: send only the newest value (`Session.run` with a `key`, or a `Pacer`) */
  set?(p: P, c: Control, value: number): unknown;
  /** the controls stand where they were left when the program is loaded again. Without it they begin at their starting values */
  keepValues?: boolean;
  /** the owner's own files */
  files?: { accept: string; most: number; read(name: string, bytes: Uint8Array): Read<P> | Promise<Read<P>> };
  /** a program as a file, or null: this one can't be given */
  save?(p: P): { name: string; bytes: Uint8Array | string } | null;
  /** keeping one in the unit through power-off, where a unit can. Its steps should first read what is there, keep it (`c.undo`), write the part that makes it
   *  count last, and read all of it back */
  store?: { label: string; about: string; done: string; steps(p: P, values: Values): readonly Step<X>[] };
}
export interface Said {
  text: string;
  bad: boolean;
}
/** What runs, for the owner. */
export function runsWords(r: Runs, stock: string): string {
  if (r.is === "unknown") return `not known: the page can't tell after a connection, a break or a fault. “Back to ${stock}” is safe in any case`;
  if (r.is === "nothing") return `nothing: the sound chip does not answer. “Back to ${stock}”, or switching the unit off and on, brings it back`;
  return r.is === "stock" ? stock : `${r.name}${r.partly ? `, but ${r.partly}` : ""}`;
}
/** What became of a job, for the owner, with everything that couldn't be put right. */
export const outcomeWords = (o: Outcome) => [o.is === "refused" ? `Not now: ${o.words.replace(/[.]$/, "")}.` : o.words, ...o.left.map((l) => `${l.words} failed: ${(l.error instanceof Error ? l.error.message : String(l.error)).replace(/[.]$/, "")}.`)].filter(Boolean).join(" ");

export class SoundCode<P extends Entry = Entry, X = unknown> {
  /** the owner's own file */
  file: (Read<P> & { name: string }) | null = null;
  private last: P | null = null;
  private word: (Said & { of: Loader<X> | null; runs: Runs | null }) | null = null;
  private files = 0;
  private asking = false;
  private readonly values = new Map<string, Map<string, number>>();
  constructor(readonly device: CodeDevice<P, X>, private readonly tell: () => void) {}

  /** What became of the last job, or null. It goes with the unit it was about, and good news goes when nobody can tell any more whether it still holds. */
  get said(): Said | null {
    const w = this.word, l = this.device.loader();
    return !w || (l && w.of && l !== w.of) || (!w.bad && l && l.runs !== w.runs && l.runs.is === "unknown") ? null : w;
  }
  get runs(): Runs | null { return this.device.loader()?.runs ?? null; }
  get now() { return this.device.loader()?.now ?? null; }
  /** The program that runs, if this page knows it: then it has controls. */
  get running(): P | null {
    const r = this.runs;
    if (r?.is !== "ours") return null;
    return this.last?.id === r.id ? this.last : (this.device.programs.find((p) => p.id === r.id) ?? null);
  }
  /** Why this can't be done now, or "". */
  why(what: "load" | "back" | "store"): string {
    const l = this.device.loader();
    return !l ? "Connect a unit, or the demo unit, first." : this.device.cannot(what) || (l.now ? `Wait: ${l.now.why}.` : "");
  }
  value(p: P, c: Control): number { return this.values.get(p.id)?.get(c.id) ?? c.default; }
  valuesOf(p: P): Values { return new Map((p.controls ?? []).map((c) => [c.id, this.value(p, c)])); }

  private say(text: string, bad = false) {
    this.word = text ? { text, bad, of: this.device.loader(), runs: this.runs } : null;
    this.tell();
  }
  private async go(what: "load" | "back" | "store", why: string, p: P | null, steps: () => readonly Step<X>[], done: string): Promise<Outcome | null> {
    const no = this.why(what), l = this.device.loader();
    if (no || !l) return this.say(no, true), null;
    if (this.asking) return null;
    if (p && what !== "back" && this.device.ask) {
      this.asking = true;
      const yes = await this.device.ask(what, p).finally(() => (this.asking = false));
      // time has passed: is it still the same unit, and still free?
      if (!yes || this.device.loader() !== l) return null;
      const now = this.why(what);
      if (now) return this.say(now, true), null;
    }
    this.say("");
    const job = l.do(why, steps());
    this.tell();
    const out = await job;
    const r = l.runs;
    if (what === "load" && p && r.is === "ours" && r.id === p.id) this.last = p;
    // the unit it was sent to is gone, and another one is there: nothing of this is about that one
    if (this.device.loader() && this.device.loader() !== l) return out;
    this.say(out.is === "done" ? done : outcomeWords(out), out.is !== "done");
    return out;
  }
  load(p: P) {
    return this.go("load", `loading ${p.name}`, p, () => {
      if (!this.device.keepValues) this.values.delete(p.id);
      return this.device.load(p, this.valuesOf(p));
    }, `${p.name} runs.${this.device.after ? ` ${this.device.after(p)}` : ""}`);
  }
  back() { return this.go("back", `going back to ${this.device.stock}`, null, () => this.device.back(), `Back to ${this.device.stock}.`); }
  /** In the unit, with the controls where they stand now if it runs. */
  store(p: P) {
    const s = this.device.store;
    return s ? this.go("store", `storing ${p.name} in the unit`, p, () => s.steps(p, this.valuesOf(p)), s.done) : Promise.resolve(null);
  }
  stop() { return this.device.loader()?.stop() ?? false; }

  set(p: P, c: Control, value: number) {
    const all = this.values.get(p.id) ?? new Map<string, number>(), v = Math.min(c.max, Math.max(c.min, value));
    this.values.set(p.id, all.set(c.id, v));
    this.tell();
    if (this.running !== p || this.now) return;
    void (async () => this.device.set?.(p, c, v))().catch((e: unknown) => this.say(`${c.label} was not set: ${e instanceof Error ? e.message : String(e)}`, true));
  }
  /** Every control back to where it starts. */
  reset(p: P) { for (const c of p.controls ?? []) if (this.value(p, c) !== c.default) this.set(p, c, c.default); }

  /** The owner chose a file. It is only read and checked: nothing is sent. */
  async open(f: Pick<File, "name" | "size" | "arrayBuffer">) {
    const { files } = this.device;
    if (!files) return;
    const id = `file-${++this.files}`, bad = (message: string): Read<P> => ({ program: null, errors: [{ code: "file", message }], warnings: [] });
    let r: Read<P>;
    try {
      r = f.size > files.most ? bad(`it is too big: at most ${files.most.toLocaleString("en")} bytes`) : await files.read(f.name, new Uint8Array(await f.arrayBuffer()));
    } catch (e) {
      r = bad(e instanceof Error ? e.message : String(e));
    }
    if (id !== `file-${this.files}`) return; // another one was chosen meanwhile
    this.file = { ...r, program: r.program && !r.errors.length ? { ...r.program, id } : null, name: f.name };
    this.tell();
  }
}
