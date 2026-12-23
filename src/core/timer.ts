/** Timers that keep time in a hidden tab. A browser throttles a hidden page's own timers (about one wake-up a second, and
 *  after minutes hidden as few as one a minute); a dedicated worker's timers are not throttled that way, and its message
 *  back is not a timer task on the page. So `later` runs its timers in a small worker (`timer-worker.ts`) where the browser
 *  has one, and falls back to the page's own `setTimeout` where it has none, where the content policy refuses it, or where it
 *  dies (a timer already waiting is moved over with the time it has left).
 *
 *  The worker is a file of its own, so the page's content policy needs `worker-src 'self'` (the kit's build sets it); without
 *  it the browser refuses the worker and the page's own timers are used. A single-file page has no worker file and uses them.
 *  `yieldNow` lets other tasks run: `setTimeout(0)` while the tab is visible (the page paints), a MessageChannel task while
 *  it is hidden (a hidden tab's `setTimeout(0)` can wait a second, or a minute). */

export interface TimerWorker {
  postMessage(msg: { id: number; ms?: number }): void;
  onmessage: ((ev: { data: unknown }) => void) | null;
  onerror: ((ev: { preventDefault?(): void }) => void) | null;
  terminate?(): void;
}

function browserWorker(): TimerWorker | null {
  if (typeof Worker === "undefined" || typeof location === "undefined" || location.protocol === "file:") return null;
  try {
    return new Worker(new URL("./timer-worker.ts", import.meta.url), { type: "module" }) as unknown as TimerWorker;
  } catch {
    return null; // a policy that refuses workers: the page's own timers still work
  }
}

interface Pending {
  fn: () => void;
  due: number;
}

class Clock {
  /** undefined: not tried yet; null: none, the page's own timers */
  private worker: TimerWorker | null | undefined;
  private next = 1;
  private pending = new Map<number, Pending>();
  private moved = new Map<number, ReturnType<typeof setTimeout>>();
  constructor(private readonly make: () => TimerWorker | null) {}

  get inWorker() {
    return !!this.worker;
  }

  later(fn: () => void, ms: number): () => void {
    ms = Math.max(0, ms);
    const w = this.ensure();
    if (!w) {
      const t = setTimeout(fn, ms);
      return () => clearTimeout(t);
    }
    const id = this.next++;
    this.pending.set(id, { fn, due: now() + ms });
    w.postMessage({ id, ms });
    return () => {
      if (this.pending.delete(id)) this.worker?.postMessage({ id });
      const t = this.moved.get(id);
      if (t !== undefined) (clearTimeout(t), this.moved.delete(id));
    };
  }

  private ensure(): TimerWorker | null {
    if (this.worker !== undefined) return this.worker;
    let w: TimerWorker | null = null;
    try {
      w = this.make();
    } catch {
      w = null;
    }
    this.worker = w;
    if (!w) return null;
    w.onmessage = (ev) => {
      const p = this.pending.get(ev.data as number);
      if (!p) return;
      this.pending.delete(ev.data as number);
      p.fn();
    };
    w.onerror = (ev) => {
      ev.preventDefault?.();
      this.failOver();
    };
    return w;
  }

  /** The worker died: every waiting timer goes to the page's own timers, with the time it has left. */
  failOver() {
    const w = this.worker;
    this.worker = null;
    try {
      w?.terminate?.();
    } catch {
      /* gone already */
    }
    const t0 = now();
    for (const [id, p] of this.pending)
      this.moved.set(id, setTimeout(() => (this.moved.delete(id), p.fn()), Math.max(0, p.due - t0)));
    this.pending.clear();
  }

  dispose() {
    try {
      this.worker?.terminate?.();
    } catch {
      /* gone already */
    }
    this.worker = undefined;
    this.pending.clear();
    for (const t of this.moved.values()) clearTimeout(t);
    this.moved.clear();
  }
}

const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());
let clock = new Clock(browserWorker);

/** Run `fn` after `ms`, on the worker where there is one. Returns a cancel. */
export const later = (fn: () => void, ms: number) => clock.later(fn, ms);
/** Run `fn` every `ms` until the returned function is called. Each wait starts when the last run ended. */
export function every(fn: () => void, ms: number): () => void {
  let stop: (() => void) | null = null;
  let on = true;
  const tick = () => {
    if (!on) return;
    fn();
    if (on) stop = later(tick, ms);
  };
  stop = later(tick, ms);
  return () => ((on = false), stop?.());
}
/** Resolve after `ms`, or reject when `signal` aborts. */
export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((ok, no) => {
    if (signal?.aborted) return no(signal.reason);
    const abort = () => (cancel(), no(signal?.reason));
    const cancel = later(() => (signal?.removeEventListener("abort", abort), ok()), ms);
    signal?.addEventListener("abort", abort, { once: true });
  });
}
/** Is `later` on the worker just now (false before the first timer and after a failure)? */
export const timersInWorker = () => clock.inWorker;
/** Tests: start over with a worker from `make` (null: none). */
export function resetTimers(make: () => TimerWorker | null = browserWorker) {
  clock.dispose();
  clock = new Clock(make);
}

/** Let other tasks run (see the top of this file). */
export function yieldNow(): Promise<void> {
  const hidden = typeof document !== "undefined" && document.visibilityState === "hidden";
  if (hidden && typeof MessageChannel !== "undefined")
    return new Promise((ok) => {
      const ch = new MessageChannel();
      ch.port1.onmessage = () => (ch.port1.close(), ok());
      ch.port2.postMessage(null);
    });
  return new Promise((ok) => setTimeout(ok, 0));
}
