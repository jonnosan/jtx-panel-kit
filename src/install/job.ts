/** One firmware on its way, as a page needs it: how far it is, stopping (asked twice), what it left behind, and the browser kept from
 *  spoiling it (screen awake, a question before the tab closes, one tab at a time).
 *
 *  What a broken attempt left is remembered, also over a reload: from the block that may begin to erase until a firmware has gone in
 *  whole, `hurt` is true and the page may not say that nothing was changed. The mark is written before that block goes out. A demo
 *  unit's troubles are never mixed with a real unit's (`use`). */
import { KeepAwake, warnOnLeave } from "../core/guards.js";
import { keep, kept } from "../core/store.js";
import type { Outcome, Watch } from "./send.js";

export type SendState =
  | { is: "none" }
  | { is: "running"; confirmed: number; of: number }
  | Extract<Outcome, { is: "done" }>
  | (Extract<Outcome, { is: "failed" }> & { /** its owner has said that this did not end well */ ended?: boolean });

interface LocksLike {
  request(name: string, opts: { ifAvailable: boolean }, fn: (lock: unknown) => Promise<unknown>): Promise<unknown>;
}
export interface JobOptions {
  /** the name of this unit in this browser: for the mark and the lock */
  name: string;
  blocks: number;
  /** the first block (from 0) that may make the unit erase or write; Infinity: only once it has the last one */
  firstWritten: number;
  tell(): void;
  awake?: Pick<KeepAwake, "start" | "stop">;
  locks?: LocksLike | null;
}
export const BUSY_TAB = "Another tab of this page is sending a firmware. Nothing was sent from here.";

export class SendJob {
  state: SendState = { is: "none" };
  /** the owner has asked to stop, and must say it again */
  stopping = false;
  hurt = false;
  private real = true;
  private stopper: AbortController | null = null;
  private unwarn: (() => void) | null = null;
  private readonly awake: Pick<KeepAwake, "start" | "stop">;
  private readonly key: string;

  constructor(private readonly o: JobOptions) {
    this.awake = o.awake ?? new KeepAwake();
    this.key = `${o.name}:half-written`;
    this.use(true);
  }
  /** From now on it is a real unit (true) or the demo unit. */
  use(real: boolean) {
    if (this.running) return;
    this.real = real;
    this.hurt = real && kept(this.key) !== null;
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
    const guard = this.real && (this.running || this.held);
    if (guard) this.unwarn ??= warnOnLeave();
    else (this.unwarn?.(), (this.unwarn = null));
    this.o.tell();
  }
  private mark(on: boolean) {
    this.hurt = on;
    if (this.real) keep(this.key, on ? new Date().toISOString() : null);
  }
  /** Forget the last attempt's outcome (not what it did to the unit). */
  reset() {
    if (this.running || this.held) return;
    this.set({ is: "none" });
  }

  /** `send` is one of send.ts's senders, given what to report to. `keepOnFrom` as in its plan: for a fault of the page's own. */
  async run(send: (w: Watch) => Promise<Outcome>, keepOnFrom = Infinity): Promise<void> {
    if (this.running || this.held) return;
    const locks = this.o.locks === undefined ? ((globalThis.navigator as unknown as { locks?: LocksLike } | undefined)?.locks ?? null) : this.o.locks;
    if (!this.real || !locks?.request) return this.go(send, keepOnFrom);
    this.set({ is: "running", confirmed: 0, of: this.o.blocks }); // at once: a second click must find it running
    await locks.request(`${this.o.name}:send`, { ifAvailable: true }, async (lock) => {
      if (lock) await this.go(send, keepOnFrom);
      else this.set({ is: "failed", confirmed: 0, written: false, stopped: false, why: BUSY_TAB });
    });
  }
  private async go(send: (w: Watch) => Promise<Outcome>, keepOnFrom: number) {
    const { blocks: of } = this.o, from = Math.min(this.o.firstWritten, of - 1), before = this.hurt;
    const reach = (confirmed: number) => {
      if (confirmed >= from && confirmed < of && !this.hurt) this.mark(true);
    };
    this.stopper = new AbortController();
    this.stopping = false;
    let confirmed = 0, end: SendState;
    this.set({ is: "running", confirmed, of });
    void this.awake.start();
    try {
      reach(0);
      end = await send({
        signal: this.stopper.signal,
        progress: (n) => {
          confirmed = n;
          reach(n); // before the next block goes out
          this.set({ is: "running", confirmed, of });
        },
      });
    } catch (e) {
      end = { is: "failed", confirmed, written: true, stopped: false, ...(confirmed >= keepOnFrom ? { keepOn: true } : {}), why: `Something went wrong in the page: ${(e as Error).message}` };
    }
    // stopped or broken before anything was written: only what an earlier attempt left still stands
    const hurt = end.is === "done" ? false : before || (end.is === "failed" && end.written);
    if (hurt !== this.hurt) this.mark(hurt);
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
  /** The unit has answered in normal use: it runs, so whatever broke off before has been put right. */
  runs() {
    if (!this.running && !this.held && this.hurt) this.mark(false);
  }
  /** Its owner says what the unit showed in the end. */
  release(well: boolean) {
    if (this.state.is !== "failed" || !this.held) return;
    if (well) this.mark(false);
    this.set(well ? { is: "done" } : { ...this.state, keepOn: false, ended: true });
  }
}
