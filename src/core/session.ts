/** One request at a time. Jobs queue in order; a job with a key takes the place of one still waiting with the same key (the
 *  newest knob value wins) and goes to the back of the queue, so it can't overtake what was asked before it; low jobs
 *  (polling) run only when nothing else waits. After a missed answer, a new port or the same port back, nothing goes out but a
 *  ping until the ping is answered, so that a late reply can't be taken for the next request's. Nothing is repeated.
 *
 *  `busy` (busy.ts) says why the unit can't take everything now: controls are refused while a reason holds them, polling
 *  waits. `job` runs a long job with the unit to itself. Codes the device's data file refuses are refused here too, whatever
 *  path they come by, as long as the caller names the code (`Keys` always does). */
import { Busy } from "./busy.js";
import type { Port } from "./port.js";
import { later } from "./timer.js";

export class NoAnswer extends Error {
  constructor() {
    super("The unit did not answer");
    this.name = "NoAnswer";
  }
}
/** Not sent, and why. */
export class Refused extends Error {
  constructor(readonly why: string) {
    super(why);
    this.name = "Refused";
  }
}

/** Send one message and wait for the reply that `match` accepts; others are ignored. `ms`: this one's time-out. `soft`: a miss
 *  only rejects, the session doesn't go silent. For a caller that clears the line itself before anything else goes out: it must
 *  follow a soft miss with a ping of its own, not soft (a lost reply among many reads is then no broken connection). */
export type Exchange = <T>(message: Uint8Array, match: (m: Uint8Array) => T | undefined, ms?: number, soft?: boolean) => Promise<T>;
export type Phase = "checking" | "ready" | "silent" | "unplugged" | "closed";
export interface Status {
  phase: Phase;
  /** why the unit can't take everything just now (busy.ts), or null */
  busy: string | null;
  /** round trip of the last request, ms */
  ms: number;
}
export interface RunOptions {
  /** the same key replaces a job still waiting (a knob's value) */
  key?: string;
  /** polling: only when nothing else waits, and not while busy holds polls */
  low?: boolean;
  /** a control: refused while busy holds controls */
  control?: boolean;
  /** the device code it sends: refused if the data file refuses it */
  code?: number;
}

interface Job {
  fn: (x: Exchange) => Promise<unknown>;
  key?: string;
  low: boolean;
  done: (v: unknown) => void;
  fail: (e: unknown) => void;
}

export class Session {
  status: Status = { phase: "checking", busy: null, ms: 0 };
  readonly busy = new Busy();
  private queue: Job[] = [];
  private running = false;
  private doubtful = true;
  private abort: ((e: unknown) => void) | null = null;
  private listeners = new Set<(s: Status) => void>();

  constructor(
    readonly port: Port,
    private readonly ping: { message: Uint8Array; match: (m: Uint8Array) => unknown },
    private readonly timeoutMs = 300,
    private readonly now: () => number = () => performance.now(),
    private readonly o: { refused?: ReadonlyMap<number, string> } = {},
  ) {
    this.busy.subscribe(() => {
      this.set({ busy: this.busy.why });
      void this.pump();
    });
  }

  subscribe(fn: (s: Status) => void) {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  }
  private set(s: Partial<Status>) {
    this.status = { ...this.status, ...s };
    for (const l of [...this.listeners]) l(this.status);
  }
  /** Why `code` may never be sent, or undefined. */
  refused(code: number) {
    return this.o.refused?.get(code);
  }

  /** Resolves to undefined if a newer job with the same key took its place. */
  run<T>(fn: (x: Exchange) => Promise<T>, o: RunOptions = {}): Promise<T | undefined> {
    const phase = this.status.phase;
    if (phase === "closed" || phase === "unplugged") return Promise.reject(new NoAnswer());
    const no = o.code !== undefined ? this.refused(o.code) : undefined;
    if (no) return Promise.reject(new Refused(no));
    const held = o.control ? this.busy.holds("controls") : null;
    if (held) return Promise.reject(new Refused(held));
    return new Promise((done, fail) => {
      const job: Job = { fn, low: o.low ?? false, done: done as Job["done"], fail, ...(o.key ? { key: o.key } : {}) };
      const at = o.key ? this.queue.findIndex((j) => j.key === o.key) : -1;
      if (at >= 0) this.queue.splice(at, 1)[0]?.done(undefined);
      this.queue.push(job);
      void this.pump();
    });
  }

  /** A long job: the unit to itself, controls refused and polling held until it ends; the tab warns before closing (guards.ts).
   *  Refused while any other reason is open: one at a time, and not while the unit plays or another tab has it. */
  async job<T>(why: string, fn: (x: Exchange) => Promise<T>): Promise<T> {
    const other = this.busy.why;
    if (other) throw new Refused(other);
    const end = this.busy.begin(why, { job: true });
    try {
      return (await this.run(fn)) as T;
    } finally {
      end();
    }
  }

  private async pump() {
    if (this.running) return;
    this.running = true;
    for (;;) {
      let i = this.queue.findIndex((j) => !j.low);
      if (i < 0 && !this.busy.holds("polls")) i = 0;
      const job = i < 0 ? undefined : this.queue.splice(i, 1)[0];
      if (!job) break;
      try {
        if (this.doubtful) await this.recover();
        job.done(await job.fn((m, match, ms, soft) => this.exchange(m, match, ms, soft)));
      } catch (e) {
        job.fail(e);
      }
    }
    this.running = false;
  }
  private async recover() {
    await this.exchange(this.ping.message, (m) => this.ping.match(m) ?? undefined);
    this.doubtful = false;
    this.set({ phase: "ready" });
  }
  private exchange<T>(message: Uint8Array, match: (m: Uint8Array) => T | undefined, ms = this.timeoutMs, soft = false): Promise<T> {
    const phase = this.status.phase;
    if (phase === "closed" || phase === "unplugged") return Promise.reject(new NoAnswer());
    return new Promise((ok, no) => {
      const t0 = this.now();
      const end = () => (cancel(), stop(), (this.abort = null));
      const cancel = later(() => {
        end();
        this.doubtful = true;
        if (!soft && this.status.phase !== "closed" && this.status.phase !== "unplugged") this.set({ phase: "silent" });
        no(new NoAnswer());
      }, ms);
      const stop = this.port.listen((m) => {
        const r = match(m);
        if (r === undefined) return;
        end();
        this.status.ms = this.now() - t0;
        ok(r);
      });
      this.abort = (e) => (end(), no(e));
      this.port.send(message);
    });
  }

  /** The port went (unplugged): what waits fails now, and nothing more is sent until `recheck`. */
  unplugged() {
    if (this.status.phase === "closed") return;
    this.doubtful = true;
    for (const j of this.queue.splice(0)) j.fail(new NoAnswer());
    this.abort?.(new NoAnswer());
    this.set({ phase: "unplugged" });
  }
  /** The same port is back, or the owner chose another: nothing but a ping until the unit answers. */
  recheck() {
    if (this.status.phase === "closed") return;
    this.doubtful = true;
    this.set({ phase: "checking" });
  }
  close() {
    for (const j of this.queue.splice(0)) j.fail(new NoAnswer());
    this.abort?.(new NoAnswer());
    this.set({ phase: "closed" });
    this.port.close();
  }
}
