/** Our firmware on, and the maker's back: the steps of the Firmware tab, for a unit that this page can write to. On a real unit, or on a pretend one to
 *  practise with. `app/Firmware` draws it; what is sent, and what an answer means, is the device's (`Route`).
 *
 *  The way it goes: is this for me, the risks, the owner's own data, the maker's file (from which ours is made and checked), finding the unit in its
 *  update mode, sending, looking whether it took. A unit that goes another way (a chip changed by hand, a job of many parts) has a view of its
 *  own over `walk`, `job` and `app/Steps`.
 *
 *  What every route keeps to: images are sent only if their SHA-256 is right; the pretend files can't reach a real unit; nothing is sent twice or gone
 *  on with after a fault; after an install that broke off a real unit is only spoken to again when it has been seen to go (`whenGone`). */
import { keep, kept } from "../core/store.js";
import { BUSY_TAB, SendJob, type SendState } from "./job.js";
import type { Outcome, Watch } from "./send.js";
import { Walk, type WalkStep } from "./walk.js";

export type Way = "on" | "off";
/** a file and the sum it must have when it is sent */
export interface Image { bytes: Uint8Array; sum: string }
/** on: ours; off: the maker's */
export type Images = Readonly<Record<Way, Image>>;

/** How firmware gets into this unit. `U`: the way to it once it is found (a Wire, a stream of MIDI, a folder on its card). */
export interface Route<U> {
  /** the page's short name: for what is remembered of an install that broke off */
  name: string;
  /** messages or blocks in a whole job */
  blocks(way: Way): number;
  /** the first block after which the unit has changed; 0 if the start itself erases (install/job) */
  firstWritten: number;
  /** from this block on the unit's power must stay on whatever happens (it rewrites its update mode) */
  keepOnFrom?: number;
  /** the unit says nothing while it is written to: "done" means only that everything was sent */
  silent?: boolean;
  /** a unit that answers this page after it was started is whole: what broke off before has been put right. Only if that is so */
  answersWhenWhole?: boolean;
  /** both images from the owner's file, checked; rejects with why not, in words for its owner */
  images(file: Uint8Array): Promise<Images>;
  /** the same for the pretend unit, of our own bytes */
  pretendImages(): Promise<Images>;
  /** no file bigger than this is read */
  mostBytes: number;
  /** why this browser can't reach the unit's update mode, or null */
  cant(): string | null;
  /** Straight from a click: the browser asks its owner which unit. null: none was chosen. `gone`: call it when the unit goes */
  open(gone: () => void): Promise<U | null>;
  /** `pull`: its cable is pulled half-way */
  pretend(way: Way, pull: boolean): U;
  /** who is there: null if it is the right unit in its update mode, or why not. Must change nothing */
  greet(unit: U): Promise<string | null>;
  send(unit: U, image: Image, watch: Watch, way: Way): Promise<Outcome>;
  close(unit: U): unknown;
  /** Tells whenever this kind of unit is unplugged or switched off. Where the browser can't know (MIDI), leave it out */
  whenGone?(told: () => void): void;
  /** how to get back into update mode, as a sentence */
  again: string;
  /** steps of the device's own, each before one of the usual ones */
  more?: readonly { before: StepId; step: WalkStep; lacks?(): readonly string[] }[];
}
export type StepId = "choose" | "risk" | "own" | "file" | "find" | "send" | "check";
const STEPS: readonly (WalkStep & { id: StepId })[] = [
  { id: "choose" }, { id: "risk", ticks: [{ id: "risk", text: "read what can go wrong" }] }, { id: "own", ticks: [{ id: "own", text: "look after what is stored in your unit" }] },
  { id: "file" }, { id: "find" }, { id: "send" }, { id: "check" },
];
const why = (e: unknown) => (e instanceof Error ? e.message : String(e));

export class Installer<U = unknown> {
  way: Way = "on";
  /** on a pretend unit */
  practice: boolean;
  images: Images | null = null;
  /** a unit in update mode is there and has said who it is */
  found = false;
  said: { text: string; bad: boolean } | null = null;
  /** pull the pretend cable half-way */
  pull = false;
  walk: Walk;
  readonly job: SendJob;
  /** An install broke off and the unit hasn't been seen to go since: its update mode may hold half a message. */
  mustGo = false;
  /** something is being read or looked for */
  private waiting = false;
  private went = false;
  private unit: U | null = null;
  /** every search for a unit has its number: one that was given up says nothing any more */
  private turn = 0;
  private readonly ears = new Set<() => void>();

  constructor(readonly route: Route<U>) {
    const self = this;
    this.practice = !!route.cant();
    this.job = new SendJob({ name: route.name, get blocks() { return route.blocks(self.way); }, firstWritten: route.firstWritten, silent: !!route.silent, tell: () => this.tell() });
    if (this.practice) this.job.use(false);
    this.walk = this.steps();
    route.whenGone?.(() => {
      this.went = true;
      if (!this.mustGo) return;
      this.mustGo = false;
      this.said = null;
      this.tell();
    });
  }
  on(fn: () => void) {
    this.ears.add(fn);
    return () => void this.ears.delete(fn);
  }
  tell() {
    for (const e of [...this.ears]) e();
  }
  get blocks() {
    return this.route.blocks(this.way);
  }
  get busy() {
    return this.job.running || this.job.held || this.waiting || (!this.practice && this.job.elsewhere);
  }
  private steps() {
    const all: WalkStep[] = [...STEPS], more = this.route.more ?? [];
    for (const m of more) all.splice(all.findIndex((s) => s.id === m.before), 0, m.step);
    const w = new Walk(this.route.name, all, {
      until: "send",
      lacks: (s) => {
        const own = more.find((m) => m.step.id === s);
        if (own) return own.lacks?.() ?? [];
        if (s === "file" && !this.images) return [this.practice ? "make the pretend file" : "choose the maker's file"];
        if (this.job.state.is === "done") return []; // the unit was let go of after it
        return s === "find" && !this.found ? ["find the unit"] : s === "send" ? [this.job.state.is === "failed" ? "do it again" : "send it"] : [];
      },
      running: () => this.busy,
    });
    w.subscribe(() => this.tell());
    return w;
  }
  private forget() {
    const u = this.unit;
    this.turn++;
    this.unit = null;
    this.found = false;
    if (u) void Promise.resolve(this.route.close(u)).catch(() => undefined);
  }
  private get wayKey() {
    return `${this.route.name}:way`;
  }

  /** From the first step. */
  begin(way: Way = this.way, practice = this.practice) {
    if (this.busy || (!practice && this.route.cant())) return;
    this.forget();
    if (practice !== this.practice) this.images = null;
    this.job.use(!practice);
    this.job.reset();
    this.practice = practice;
    this.way = way;
    this.said = null;
    this.pull = false;
    this.walk = this.steps();
    this.tell();
  }
  /** An install that broke off, here or before a reload: from the first step, the way it was going. */
  finish() {
    this.begin(kept(this.wayKey) === "off" ? "off" : "on", false);
  }
  go(id: string) {
    if (this.busy) return;
    const at = (x: string) => this.walk.steps.findIndex((s) => s.id === x);
    this.said = null;
    if (at(id) < at("send") && this.job.state.is !== "none") this.job.reset(), this.forget();
    this.walk.go(id);
    this.tell();
  }
  next() {
    this.said = null;
    this.walk.next();
    this.tell();
  }
  /** Back to finding the unit, after an install that broke off: what was read and ticked stays. */
  again() {
    if (this.busy) return;
    this.forget();
    this.job.reset();
    this.said = null;
    this.walk.go("find");
  }

  /** The maker's file; null: the pretend unit's. */
  async choose(file: Blob | null) {
    if (this.busy) return;
    this.waiting = true;
    this.forget();
    this.job.reset();
    this.images = null;
    this.said = null;
    this.tell();
    try {
      if (!file !== this.practice) throw new Error("This file isn't for the unit you chose above."); // the pretend files never meet a real unit
      if (file && file.size > this.route.mostBytes) throw new Error("This file is far too big to be the right one. Nothing was done with it.");
      this.images = file ? await this.route.images(new Uint8Array(await file.arrayBuffer())) : await this.route.pretendImages();
      this.said = { text: file ? "That is the right file. Our version was made from it and checked, on this computer." : "The pretend files are made.", bad: false };
    } catch (e) {
      this.said = { text: why(e), bad: true };
    }
    this.waiting = false;
    this.tell();
  }
  /** Asks who is there, and changes nothing. */
  async find() {
    if (this.busy || !this.images) return;
    if (!this.practice && this.mustGo) {
      this.said = { text: "Switch the unit off first: after an install that broke off, the page waits until it has seen it go. If it is off already, load this page again.", bad: true };
      return this.tell();
    }
    this.forget();
    this.job.reset();
    this.said = null;
    this.waiting = true;
    this.tell();
    const { route } = this, turn = this.turn;
    try {
      const unit = this.practice ? route.pretend(this.way, this.pull) : await route.open(() => turn === this.turn && this.lost());
      if (!unit) this.said = { text: "No unit was chosen. If the list was empty, the unit isn't in its update mode yet.", bad: true };
      else {
        this.unit = unit;
        // in another tab an install may have begun while the browser's list was open: then not a word goes out from here
        const asked = await this.job.alone(() => route.greet(unit));
        if (!asked || asked.said) this.forget();
        else this.found = true;
        if (!asked) this.said = { text: BUSY_TAB, bad: true };
        else if (asked.said) this.said = { text: `${asked.said} Nothing was changed. ${route.again}`, bad: true };
      }
    } catch (e) {
      this.forget();
      this.said = { text: `${why(e)} Nothing was changed.`, bad: true };
    }
    this.waiting = false;
    this.tell();
  }
  /** The unit that was found has gone. While it is written to, the sender notices by itself. */
  private lost() {
    this.found = false;
    if (!this.job.running && this.job.state.is === "none") {
      this.said = { text: `The unit was unplugged or switched off. ${this.route.again}`, bad: true };
      if (this.walk.at === "send") this.walk.go("find");
    }
    this.tell();
  }

  async send() {
    const { images, unit, way, practice, route } = this;
    if (this.busy || !images || !unit || !this.found || this.job.state.is !== "none") return;
    this.said = null;
    this.went = false;
    await this.job.run((watch) => {
      if (!practice) keep(this.wayKey, way); // here it is this tab's: a job that was refused must not change it
      return route.send(unit, images[way], watch, way);
    }, route.keepOnFrom);
    const end = this.job.state as SendState;
    if (!practice) {
      if (end.is === "failed" && end.written) this.mustGo = !!route.whenGone && !this.went;
      else if (end.is === "done") keep(this.wayKey, null);
    }
    this.forget(); // also after a failure: the unit needs its power taken away, and is found again
    this.pull = false;
    this.tell();
  }
}
