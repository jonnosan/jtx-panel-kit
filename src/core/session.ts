/** One request at a time. Jobs queue in order; a job with a key takes the place of one still waiting with the same key (the
 *  newest knob value wins) and goes to the back of the queue, so it can't overtake what was asked before it; low jobs
 *  (polling) run only when nothing else waits. After a missed answer, a new port or the same port back, nothing goes out but a
 *  ping until the ping is answered, so that a late reply can't be taken for the next request's. Nothing is repeated.
 *
 *  A job that is running when the port comes back, or is changed, has no way on: another unit may be there now, or this one
 *  switched off and on. Whatever it asks next fails with `PortBack` (a `NoAnswer`), and nothing goes out. Two ways past that:
 *  - `goesOn`: the job may go on by itself (reading what is the same whenever it is read). The session pings first, then sends
 *    what the job asked;
 *  - the job sends the session's own ping and it is answered: it has looked who is there, and may tidy up or go on.
 *  What only waited when the owner chose another port fails too (`recheck(true)`), but for polling: it was meant for the unit that was left.
 *  A job that also sends by itself (`port.send`) must ask `line()` before each message. What goes out beside the session, as a
 *  firmware does (`MidiPorts.stream`), isn't touched by any of this: that stream ends at the first break and doesn't come back.
 *
 *  A `soft` request without an answer makes the session doubtful like any other, though it stays "ready": the next job begins with the ping, "ready" is
 *  told once more, and `heard` too, with the answer of the same unit, also if the job sent a ping of its own after the miss. So a page must not take
 *  `heard` for a new unit, and clear there what it knew: compare the answer with the one before. A unit that went is told with null.
 *
 *  `busy` (busy.ts) says why the unit can't take everything now: controls are refused while a reason holds them, polling and
 *  `held` jobs wait while a reason holds polling. With `ownOnly` (a unit that must hear nothing but the job) every job waits
 *  then but a long job's own (`job`). A job that may not run now but was taken from the queue before the reason began waits
 *  again after its ping, if the session had to ping first. `job` runs a long job with the unit to itself. Codes the device's
 *  data file refuses are refused here too, whatever path they come by, as long as the caller names the code (`Keys` always
 *  does). */
import { Busy } from "./busy.js";
import type { Port } from "./port.js";
import { later } from "./timer.js";

export class NoAnswer extends Error {
  constructor() {
    super("The unit did not answer");
    this.name = "NoAnswer";
  }
}
/** The port went away in the middle of a job and is back, or another was chosen: the job goes no further. */
export class PortBack extends NoAnswer {
  override message = "The MIDI connection was broken for a moment.";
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
 *  follow a soft miss with a ping of its own, not soft (a lost reply among many reads is then no broken connection). The next job begins
 *  with the session's ping all the same, and `heard` is told again (see the top of this file). */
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
  /** waits, as polling does, while busy holds polls (never sent into a long job or a unit that must hear nothing);
   *  otherwise in its turn, before polling */
  held?: boolean;
  /** the port may go and come back in the middle of it: the session pings, and then it goes on. Without it the rest of the job
   *  fails with `PortBack` */
  goesOn?: boolean;
}
const sameBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i]);

interface Job {
  fn: (x: Exchange) => Promise<unknown>;
  key?: string;
  low: boolean;
  held: boolean;
  goesOn: boolean;
  /** the long job (`job`) it belongs to: the only kind that runs while a reason holds polls */
  own?: object;
  done: (v: unknown) => void;
  fail: (e: unknown) => void;
}

export class Session<A = unknown> {
  status: Status = { phase: "checking", busy: null, ms: 0 };
  readonly busy = new Busy();
  /** What the last ping's answer said (its `match`: a build, a version), or null: this unit hasn't answered yet. It is there before
   *  "ready" is told, and goes with the unit: unplugged, back, or another port chosen. A unit that only fell silent keeps it. */
  answer: NonNullable<A> | null = null;
  private queue: Job[] = [];
  private running = false;
  private doubtful = true;
  /** counts how often the port went or came back */
  private breaks = 0;
  /** counts how often the owner chose another port */
  private others = 0;
  /** for each job's exchange, the count at which it is open */
  private sinces = new WeakMap<Exchange, () => number>();
  private abort: ((e: unknown) => void) | null = null;
  private listeners = new Set<(s: Status) => void>();
  /** the long jobs (`job`) open now */
  private owners = new Set<object>();
  private idlers: (() => void)[] = [];

  constructor(
    readonly port: Port,
    private readonly ping: { message: Uint8Array; match: (m: Uint8Array) => A | undefined },
    private readonly timeoutMs = 300,
    private readonly now: () => number = () => performance.now(),
    /** `ownOnly`: while a reason holds polls, only a long job's own work runs (without it, every job but polling and `held`) */
    /** `heard`: told of `answer` each time a ping is answered, also when the same unit was there all along (after any miss, a `soft` one too): don't clear
     *  there what the page knew. With null when it goes. (A job that pings by itself has its own
     *  answer in hand: it isn't told here) */
    private readonly o: { refused?: ReadonlyMap<number, string>; ownOnly?: boolean; heard?(answer: NonNullable<A> | null): void } = {},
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
    return this.enqueue(fn, o);
  }
  private enqueue<T>(fn: (x: Exchange) => Promise<T>, o: RunOptions, own?: object): Promise<T | undefined> {
    const phase = this.status.phase;
    if (phase === "closed" || phase === "unplugged") return Promise.reject(new NoAnswer());
    const no = o.code !== undefined ? this.refused(o.code) : undefined;
    if (no) return Promise.reject(new Refused(no));
    const held = o.control ? this.busy.holds("controls") : null;
    if (held) return Promise.reject(new Refused(held));
    return new Promise((done, fail) => {
      const job: Job = { fn, low: o.low ?? false, held: o.held ?? false, goesOn: o.goesOn ?? false, done: done as Job["done"], fail, ...(o.key ? { key: o.key } : {}), ...(own ? { own } : {}) };
      const at = o.key ? this.queue.findIndex((j) => j.key === o.key) : -1;
      if (at >= 0) this.queue.splice(at, 1)[0]?.done(undefined);
      this.queue.push(job);
      void this.pump();
    });
  }

  /** A long job: the unit to itself, controls refused and polling held until it ends; the tab warns before closing (guards.ts).
   *  Refused while any other reason is open: one at a time, and not while the unit plays or another tab has it. */
  async job<T>(why: string, fn: (x: Exchange) => Promise<T>, o: Pick<RunOptions, "goesOn"> = {}): Promise<T> {
    const other = this.busy.why;
    if (other) throw new Refused(other);
    const own = {};
    this.owners.add(own);
    const end = this.busy.begin(why, { job: true });
    try {
      return (await this.enqueue(fn, { ...(o.goesOn ? { goesOn: true } : {}) }, own)) as T;
    } finally {
      this.owners.delete(own);
      end();
    }
  }
  /** Resolves once no job is running (one already under way finishes first). Only with `ownOnly` does what waits behind a
   *  reason stay waiting: without it a plain `run` may still go under the caller's reason. For
   *  a caller that talks to the port itself while its own reason holds the session: so that its first message can't fall
   *  inside a job begun before it. */
  idle(): Promise<void> {
    if (!this.running) return Promise.resolve();
    return new Promise((r) => this.idlers.push(r));
  }
  /** While a reason holds polls, polling and `held` jobs wait; with `ownOnly`, all but a long job's own work. */
  private mayRun(j: Job, polls: boolean) {
    if (this.busy.holds("all")) return !!j.own && this.owners.has(j.own);
    if (!polls) return true;
    return this.o.ownOnly ? !!j.own && this.owners.has(j.own) : !j.low && !j.held;
  }

  private async pump() {
    if (this.running) return;
    this.running = true;
    for (;;) {
      const polls = !!this.busy.holds("polls") || !!this.busy.holds("all");
      let i = this.queue.findIndex((j) => (polls ? this.mayRun(j, true) : !j.low));
      if (i < 0 && !polls) i = 0;
      const job = i < 0 ? undefined : this.queue.splice(i, 1)[0], others = this.others;
      if (!job) break;
      try {
        if (this.doubtful) {
          await this.recover();
          if (others !== this.others && !job.low) throw new PortBack(); // it was meant for the unit that was there when the ping went out
          // a reason began while the ping was out: the job waits for it, at the front, as it was
          if (!this.mayRun(job, !!this.busy.holds("polls"))) {
            this.queue.unshift(job);
            continue;
          }
        }
        job.done(await job.fn(this.exchangeOf(job.goesOn)));
      } catch (e) {
        job.fail(e);
      }
    }
    this.running = false;
    for (const r of this.idlers.splice(0)) r();
  }
  private async recover() {
    let answer: A, others: number;
    // an owner changes one side after the other: an answer that comes meanwhile may be the old unit's, while the next message goes to the new one
    do {
      others = this.others;
      answer = await this.exchange(this.ping.message, (m) => this.ping.match(m) ?? undefined);
    } while (others !== this.others);
    this.hear(answer as NonNullable<A>);
    this.doubtful = false;
    this.set({ phase: "ready" });
  }
  private hear(answer: NonNullable<A> | null) {
    if (answer === null && this.answer === null) return;
    this.answer = answer;
    this.o.heard?.(answer);
  }
  /** What one job asks with: shut once the port has gone or come back since the job began (see the top of this file). */
  private exchangeOf(goesOn: boolean): Exchange {
    let since = this.breaks;
    const x: Exchange = (message, match, ms, soft) => {
      const now = this.breaks, away = this.status.phase === "unplugged" || this.status.phase === "closed";
      if (since === now || away) return this.exchange(message, match, ms, soft);
      const open = <T>(v: T) => ((since = now), v);
      if (sameBytes(message, this.ping.message)) return this.exchange(message, match, ms, soft).then(open);
      if (!goesOn) return Promise.reject(new PortBack());
      return (this.doubtful ? this.recover() : Promise.resolve()).then(open).then(() => x(message, match, ms, soft));
    };
    this.sinces.set(x, () => since);
    return x;
  }
  /** For a job that also sends by itself: `line(x)`, with the `x` that the job was given, is broken once the port has gone or come back, and whole
   *  again when `x` is (after a ping that was answered). `check` throws `PortBack` while it is broken: ask it before each message. Without
   *  `x`, for what only sends, under its own `busy` reason: broken from the first break on, for good. */
  line(x?: Exchange): { readonly broken: boolean; check(): void } {
    const begun = this.breaks, since = (x && this.sinces.get(x)) ?? (() => begun), broken = () => since() !== this.breaks || this.status.phase === "unplugged" || this.status.phase === "closed";
    return {
      get broken() {
        return broken();
      },
      check() {
        if (broken()) throw new PortBack();
      },
    };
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
    this.breaks++;
    for (const j of this.queue.splice(0)) j.fail(new NoAnswer());
    this.abort?.(new NoAnswer());
    this.hear(null);
    this.set({ phase: "unplugged" });
  }
  /** The same port is back, or the owner chose another: nothing but a ping until the unit answers, and a job that is running goes
   *  no further (`goesOn` and the top of this file).
   *
   *  `another`: the owner chose another port (`MidiPorts.watch` says so). What still waited was asked of the unit that was left, so it fails and is
   *  never sent to this one; only polling (`low`) goes on, after the ping, since it reads whatever unit is there. When the same port comes back nothing waits any more: that failed when the port went (`unplugged`), and what
   *  is asked meanwhile fails at once. Called by a page that only wants the unit asked again, what waits goes out after the ping. */
  recheck(another = false) {
    if (this.status.phase === "closed") return;
    this.doubtful = true;
    this.breaks++;
    if (another) {
      this.others++;
      for (const j of this.queue.splice(0)) j.low ? this.queue.push(j) : j.fail(new PortBack());
    }
    this.hear(null);
    this.set({ phase: "checking" });
  }
  close() {
    for (const j of this.queue.splice(0)) j.fail(new NoAnswer());
    this.abort?.(new NoAnswer());
    this.hear(null);
    this.set({ phase: "closed" });
    this.port.close();
  }
}
