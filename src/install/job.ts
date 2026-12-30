/** One firmware on its way, as a page needs it: how far it is, stopping (asked twice), what it left behind, and the browser kept from
 *  spoiling it (screen awake, a question before the tab closes, one tab at a time).
 *
 *  What an attempt left is remembered in the browser, also over a reload (the mark), and always written before the block that makes
 *  it true goes out:
 *    "written"  the unit may have begun to erase or write, and no firmware has gone in whole since;
 *    "last"     it may be rewriting its own update mode: its power must stay on, also after a reload (`held`);
 *    "sent"     everything went to a unit that answers nothing, and it hasn't been asked since.
 *  Apart from it, where a page asks for it (`parts`): something went out and it did not end (`begun`), whether or not anything was written. The unit's update
 *  mode still holds half a file then, and must hear nothing until it was off. It says nothing of the firmware, which may be as it was.
 *  Other tabs share the mark. While one of them sends (`elsewhere`), a mark is no broken attempt but one under way: nothing here may
 *  clear it, or lead to the unit's power being cut. A demo unit's troubles are never mixed with a real unit's (`use`). */
import { KeepAwake, warnOnLeave } from "../core/guards.js";
import { keep, kept } from "../core/store.js";
import { later } from "../core/timer.js";
import type { Outcome, Watch } from "./send.js";

type Failed = Extract<Outcome, { is: "failed" }>;
export type SendState =
  | { is: "none" }
  | { is: "running"; confirmed: number; of: number }
  | Extract<Outcome, { is: "done" }>
  | (Failed & { /** its owner has said that this did not end well */ ended?: boolean; /** nothing was sent: another tab is sending, or the browser can't say */ refused?: "tab" | "browser"; /** from a page that is gone: closed or loaded again in the last part */ cutOff?: boolean });
export type Mark = "written" | "last" | "sent";

interface LocksLike {
  request(name: string, opts: { ifAvailable?: boolean }, fn: (lock: unknown) => Promise<unknown>): Promise<unknown>;
  query?(): Promise<{ held?: { name?: string; mode?: string }[] }>;
}
export interface JobOptions {
  /** the name of this unit in this browser: for the mark and the lock */
  name: string;
  blocks: number;
  /** the first block (from 0) that may make the unit erase or write; Infinity: only once it has the last one */
  firstWritten: number;
  /** the unit answers nothing while it is sent to: "done" isn't known to have worked until it is asked (`runs`) */
  silent?: boolean;
  /** also remember that a part of a file went out, for a unit that must be switched off before it is sent to again: `begun`, until `wasOff` */
  parts?: boolean;
  tell(): void;
  /** the page was loaded with a unit whose power must stay on: show the step that says so */
  restored?(): void;
  awake?: Pick<KeepAwake, "start" | "stop">;
  locks?: LocksLike | null;
}
export const BUSY_TAB = "Another tab of this page is sending a firmware. Nothing was sent from here.";
export const UNSURE_TAB = "The browser couldn't tell whether another tab is sending. Nothing was sent.";
const LOOK_MS = 1000, STILL_MS = 120_000;
const CUT_OFF = "The page was closed or loaded again while the last part was on its way.";

export class SendJob {
  state: SendState = { is: "none" };
  /** the owner has asked to stop, and must say it again */
  stopping = false;
  /** nothing has moved for two minutes: the unit or the browser may have stopped answering without a word */
  stalled = false;
  private still: (() => void) | null = null;
  /** another tab of this page is sending to a real unit just now */
  elsewhere = false;
  /** The browser couldn't say, when it was last asked, whether another tab is sending: the power must stay on until the owner says that none is
   *  (`sure`), a later question of this tab's gets its answer, or one is seen sending (then `elsewhere` says so, and sees the end of it). It is about the real unit: neither `reset` nor `use` ends it */
  unsure = false;
  private real = true;
  /** whether other tabs have been looked for since the page was loaded */
  private looked = false;
  private looks = 0;
  private again: (() => void) | null = null;
  /** the real unit's mark, for a browser that keeps nothing */
  private memory: Mark | null = null;
  private stored = true;
  private demo: Mark | null = null;
  private partMemory = false;
  private partStored = true;
  /** the last attempt, on a real unit or the demo, sent something and didn't end well: the unit holds a part of the file */
  sentPart = false;
  private stopper: AbortController | null = null;
  private unwarn: (() => void) | null = null;
  private letGo: (() => void) | null = null;
  private readonly awake: Pick<KeepAwake, "start" | "stop">;
  private readonly key: string;
  private readonly partKey: string;
  private readonly lock: string;
  /** changes whenever a tab begins or ends, so that the others look: a mark that is there already tells them nothing */
  private readonly news: string;
  private readonly locks: LocksLike | null;
  /** resolves once other tabs have been looked for and what they left is known */
  readonly ready: Promise<void>;

  constructor(private readonly o: JobOptions) {
    this.awake = o.awake ?? new KeepAwake();
    this.key = `${o.name}:half-written`;
    this.partKey = `${o.name}:begun`;
    this.lock = `${o.name}:send`;
    this.news = `${o.name}:sending`;
    const locks = o.locks === undefined ? ((globalThis.navigator as unknown as { locks?: LocksLike } | undefined)?.locks ?? null) : o.locks;
    this.locks = locks?.request ? locks : null;
    this.ready = this.look();
    globalThis.addEventListener?.("storage", (e) => {
      const k = (e as StorageEvent).key;
      if (k === this.key || k === this.partKey || k === this.news || k === null) void this.look();
    });
    globalThis.document?.addEventListener?.("visibilitychange", () => void (document.visibilityState === "visible" && this.look()));
  }

  // ---- what is remembered
  private get mark(): Mark | null {
    return this.real ? this.realMark : this.demo;
  }
  private get realMark(): Mark | null {
    const k = kept(this.key);
    if (k === "written" || k === "last" || k === "sent") return k;
    return k !== null ? "written" : this.stored ? null : this.memory;
  }
  private set realMark(m: Mark | null) {
    this.memory = m;
    this.stored = keep(this.key, m);
  }
  private set mark(m: Mark | null) {
    if (!this.real) this.demo = m;
    else this.realMark = m;
  }
  /** An attempt may have left the unit half-written (this one or an earlier one, in any tab). */
  get hurt() {
    return this.mark === "written" || this.mark === "last";
  }
  /** The same of the real unit, also while this tab is on the demo unit. */
  get realHurt() {
    return this.realMark === "written" || this.realMark === "last";
  }
  /** The real unit was left in the last part of an install: its power must stay on until its owner has said how that ended. */
  get realLast() {
    return this.realMark === "last";
  }
  /** Something went out to the real unit and did not end: its update mode holds a part of the file (or, while a tab sends, will if that breaks off).
   *  Only with `parts` */
  get begun() {
    return !!this.o.parts && (this.partStored ? kept(this.partKey) !== null : this.partMemory);
  }
  private set begun(on: boolean) {
    if (!this.o.parts || !this.real) return;
    this.partMemory = on;
    this.partStored = keep(this.partKey, on ? "yes" : null);
  }
  /** The unit has been off since: it holds no part of a file any more. What was written, or not, still stands. */
  wasOff() {
    if (!this.begun || !this.looked || this.running || this.held || this.elsewhere) return;
    this.partMemory = false;
    this.partStored = keep(this.partKey, null);
  }
  /** The same, and it is over: the page may say that the unit won't start, and offer to bring it back. */
  get broke() {
    return this.mark === "written" && !this.held && !this.running && (!this.real || (this.looked && !this.elsewhere));
  }
  /** An install on the real unit broke off, and no tab is writing to it just now: also while this one is on the demo unit. */
  get realBroke() {
    return this.realMark === "written" && this.looked && !this.elsewhere && !(this.real && (this.running || this.held));
  }
  /** While this tab is on the demo unit: a real unit was left in the last part of an install, so its power must stay on. `use(true)` shows it (`held`) */
  get warns() {
    return !this.real && this.looked && !this.elsewhere && this.realMark === "last";
  }
  /** Everything went to a unit that says nothing by itself: ask it. */
  get unasked() {
    return this.mark === "sent";
  }

  // ---- other tabs
  /** Is another tab sending, and what have the others left? While one is, it is asked again every second: nothing is waited for with a
   *  lock of our own, which would stand in the way of a tab that wants to send. */
  private async look(): Promise<void> {
    const turn = ++this.looks;
    let there = false;
    try {
      there = !!(await this.locks?.query?.())?.held?.some((l) => l.name === this.lock && l.mode !== "shared");
    } catch {
      /* no answer: taken as nobody */
    }
    if (turn !== this.looks) return; // a later look knows better
    if (this.letGo || (this.real && this.running)) there = false; // it is this tab's own
    this.elsewhere = there;
    if (there) this.unsure = false; // it has told
    this.looked = true;
    this.again?.(); // one wait at a time, however often others make it look
    this.again = there ? later(() => void this.look(), LOOK_MS) : null;
    const last = this.real && !there && this.mark === "last";
    if (last && !this.running && !this.held) {
      // the page that sent is gone, whatever this one showed until now: its owner still has to be told to leave the power on
      // `confirmed` is only a guess, for a page that shows a number: how far it got nobody knows (`cutOff`)
      this.set({ is: "failed", confirmed: this.o.blocks - 1, written: true, stopped: false, keepOn: true, cutOff: true, why: CUT_OFF });
      this.o.restored?.();
    } else if (this.held && !this.letGo && this.real && !last) this.set({ is: "none" }); // its owner has said so in another tab
    else this.o.tell();
  }
  /** The lock, or null if another tab has it. Rejects if the browser can't say. */
  private take(): Promise<(() => void) | null> {
    const locks = this.locks;
    if (!locks) return Promise.resolve(() => undefined);
    return new Promise((ok, no) => {
      void locks.request(this.lock, { ifAvailable: true }, (lock) => (lock ? new Promise<void>((done) => ok(() => done())) : (ok(null), Promise.resolve()))).catch(no);
    });
  }

  /** A short question to a real unit before it is sent to (who is it?), with other tabs kept out: a connection that isn't one program's
   *  alone (HID) would carry it into the middle of what another tab is sending. Null: another tab has the unit, or the browser can't say.
   *  Ask for the device before, since its owner may leave the browser's list open for as long as they like. */
  async alone<T>(ask: () => Promise<T>): Promise<{ said: T } | null> {
    if (this.running || this.held) return null;
    const free = this.real ? await this.take().catch(() => ((this.unsure = true), null)) : () => undefined;
    if (!free) return (void this.look(), null);
    if (this.real) this.unsure = false;
    try {
      return { said: await ask() };
    } finally {
      free();
    }
  }
  /** From now on it is a real unit (true) or the demo unit. */
  use(real: boolean) {
    if (this.running || this.held) return;
    this.real = real;
    this.demo = null;
    this.state = { is: "none" };
    if (real) void this.look();
  }
  get running() {
    return this.state.is === "running";
  }
  /** The unit may be rewriting its update mode: nothing on the page may lead to its power being cut, until its owner has said what it
   *  shows (`release`). */
  get held() {
    return this.state.is === "failed" && !!this.state.keepOn;
  }
  /** Whether the page may say that this attempt changed nothing in the unit. */
  get unhurt() {
    return !this.hurt && !(this.state.is === "failed" && this.state.written);
  }
  private set(s: SendState) {
    this.state = s;
    this.stalled = false;
    this.still?.();
    this.still = this.running ? later(() => ((this.stalled = true), this.o.tell()), STILL_MS) : null;
    if (this.real && (this.running || this.held)) this.unwarn ??= warnOnLeave();
    else (this.unwarn?.(), (this.unwarn = null));
    if (!this.running && !this.held && this.letGo) {
      this.letGo(); // not before: other tabs wait as long as the power must stay on
      this.letGo = null;
      keep(this.news, null);
    }
    this.o.tell();
  }
  /** Forget the last attempt's outcome (not what it did to the unit). */
  reset() {
    if (this.running || this.held) return;
    this.set({ is: "none" });
  }
  /** Its owner has looked, and says that no other tab is sending (`unsure`). */
  sure() {
    if (this.running || this.held) return;
    this.unsure = false;
    if (this.state.is === "failed" && this.state.refused === "browser") this.set({ is: "none" });
    else this.o.tell();
  }

  /** `send` is one of send.ts's senders, given what to report to. `keepOnFrom` as in its plan. */
  async run(send: (w: Watch) => Promise<Outcome>, keepOnFrom = Infinity): Promise<void> {
    if (this.running || this.held) return;
    const stopper = (this.stopper = new AbortController());
    this.stopping = false;
    this.set({ is: "running", confirmed: 0, of: this.o.blocks }); // at once: a second click must find it running
    const nothing = (why: string, refused: "tab" | "browser") => this.set({ is: "failed", confirmed: 0, written: false, stopped: false, why, refused });
    if (this.real) {
      try {
        this.letGo = await this.take();
      } catch (e) {
        this.unsure = true;
        return nothing(`${UNSURE_TAB} (${(e as Error).message})`, "browser");
      }
      if (!this.letGo) return (nothing(BUSY_TAB, "tab"), void this.look());
      this.elsewhere = this.unsure = false;
      keep(this.news, `${Date.now()} ${Math.random()}`);
    }
    await this.go(send, keepOnFrom, stopper);
  }
  private async go(send: (w: Watch) => Promise<Outcome>, keepOnFrom: number, stopper: AbortController) {
    const { blocks: of, silent } = this.o, from = Math.min(this.o.firstWritten, of - 1), before = this.mark, part = this.begun; // read now: another tab may have left one
    const reach = (confirmed: number) => {
      if (confirmed >= of) return;
      const m: Mark | null = confirmed >= keepOnFrom ? "last" : confirmed >= from ? "written" : null;
      if (m && this.mark !== m) this.mark = m;
    };
    let confirmed = 0, begun = false, end: SendState;
    this.begun = true; // before anything goes out, also with a sender that doesn't say when that is
    void this.awake.start();
    try {
      reach(0);
      end = await send({
        signal: stopper.signal,
        begun: () => void (begun = true),
        progress: (n) => {
          confirmed = n;
          reach(n); // before the next block goes out
          this.set({ is: "running", confirmed, of });
        },
      });
    } catch (e) {
      begun = true; // nobody knows
      end = { is: "failed", confirmed, written: confirmed >= from, stopped: false, ...(confirmed >= keepOnFrom ? { keepOn: true } : {}), why: `Something went wrong in the page: ${(e as Error).message}` };
    }
    // stopped or broken before anything was written: only what an earlier attempt left still stands
    this.mark = end.is === "done" ? (silent ? "sent" : null) : end.is === "failed" && end.written ? (end.keepOn ? "last" : "written") : before === "last" ? "written" : before;
    this.sentPart = end.is === "failed" && (begun || confirmed > 0 || end.confirmed > 0 || end.written);
    this.begun = this.sentPart || (part && end.is !== "done");
    this.stopping = false;
    this.stopper = null;
    this.awake.stop();
    this.set(end);
  }
  /** null: asked for once. true: said again. false: go on after all. */
  stop(sure: boolean | null) {
    if (!this.running) return;
    if (sure) this.stopper?.abort();
    this.stopping = sure !== false;
    this.o.tell();
  }
  /** The unit has answered in normal use, or its owner says that it starts: whatever broke off before has been put right. Never while a
   *  tab is sending. Returns whether nothing is remembered any more. `real`: said of the real unit, whatever this tab is on. */
  async runs(real = this.real): Promise<boolean> {
    if (this.running || this.held) return false;
    const mark = () => (real ? this.realMark : this.demo);
    if (mark() === null && !(real && this.begun)) return true;
    if (real) {
      const free = await this.take().catch(() => null);
      if (!free) return (void this.look(), false);
      if (!this.running && !this.held) {
        this.realMark = null;
        if (this.o.parts) (this.partMemory = false), (this.partStored = keep(this.partKey, null));
      }
      free();
    } else this.demo = null;
    this.o.tell();
    return mark() === null;
  }
  /** Its owner says what the unit showed in the end; "starts": it is in normal use already. */
  release(well: boolean | "starts") {
    if (this.state.is !== "failed" || !this.held) return;
    this.mark = well ? null : "written";
    if (well) this.begun = false;
    this.set(well === "starts" ? { is: "none" } : well ? { is: "done" } : { ...this.state, keepOn: false, ended: true });
  }
}
