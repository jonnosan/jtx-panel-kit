/** One request at a time. Jobs queue in order; a job with a key takes the place of one still waiting with the same key (the
 *  newest knob value wins); low jobs (polling) run only when nothing else waits. After a missed answer nothing goes out but
 *  a ping until the ping is answered, so that a late reply can't be taken for the next request's. Nothing is repeated. */
import type { Port } from "./port.js";

export class NoAnswer extends Error {
  constructor() {
    super("The unit did not answer");
  }
}
/** Send one message and wait for the reply that `match` accepts; others are ignored. */
export type Exchange = <T>(message: Uint8Array, match: (m: Uint8Array) => T | undefined) => Promise<T>;
export type Phase = "checking" | "ready" | "silent" | "closed";
export interface Status {
  phase: Phase;
  /** what a long job is doing with the unit; polling and controls wait */
  busy: string | null;
  /** round trip of the last request, ms */
  ms: number;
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
  private queue: Job[] = [];
  private running = false;
  private doubtful = true;
  private listeners = new Set<(s: Status) => void>();

  constructor(
    readonly port: Port,
    private readonly ping: { message: Uint8Array; match: (m: Uint8Array) => unknown },
    private readonly timeoutMs = 300,
    private readonly now: () => number = () => performance.now(),
  ) {}

  subscribe(fn: (s: Status) => void) {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  }
  private set(s: Partial<Status>) {
    this.status = { ...this.status, ...s };
    for (const l of this.listeners) l(this.status);
  }

  /** Resolves to undefined if a newer job with the same key took its place. */
  run<T>(fn: (x: Exchange) => Promise<T>, o: { key?: string; low?: boolean } = {}): Promise<T | undefined> {
    if (this.status.phase === "closed") return Promise.reject(new NoAnswer());
    return new Promise((done, fail) => {
      const job: Job = { fn, low: o.low ?? false, done: done as Job["done"], fail, ...(o.key ? { key: o.key } : {}) };
      const at = o.key ? this.queue.findIndex((j) => j.key === o.key) : -1;
      if (at >= 0) {
        this.queue[at]?.done(undefined);
        this.queue[at] = job;
      } else this.queue.push(job);
      void this.pump();
    });
  }

  private async pump() {
    if (this.running) return;
    this.running = true;
    for (;;) {
      let i = this.queue.findIndex((j) => !j.low);
      if (i < 0) i = 0;
      const job = this.queue.splice(i, 1)[0];
      if (!job) break;
      try {
        if (this.doubtful) await this.recover();
        job.done(await job.fn((m, match) => this.exchange(m, match)));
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

  private exchange<T>(message: Uint8Array, match: (m: Uint8Array) => T | undefined): Promise<T> {
    if (this.status.phase === "closed") return Promise.reject(new NoAnswer());
    return new Promise((ok, no) => {
      const t0 = this.now();
      const timer = setTimeout(() => {
        stop();
        this.doubtful = true;
        if (this.status.phase !== "closed") this.set({ phase: "silent" });
        no(new NoAnswer());
      }, this.timeoutMs);
      const stop = this.port.listen((m) => {
        const r = match(m);
        if (r === undefined) return;
        clearTimeout(timer);
        stop();
        this.status.ms = this.now() - t0;
        ok(r);
      });
      this.port.send(message);
    });
  }

  close() {
    for (const j of this.queue.splice(0)) j.fail(new NoAnswer());
    this.set({ phase: "closed" });
    this.port.close();
  }
}
