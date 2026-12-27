/** What a page driving a unit takes from the browser, each skipped where the browser lacks it:
 *
 *  - `holdUnit`: a Web Lock, so one tab drives a unit at a time. Held for as long as the page is connected. If another tab has
 *    it, the page waits `graceMs` (that tab may be letting go: a reload) and then says busy ("another tab ...") until it gets it.
 *    A Web Lock reaches only the tabs of one address: two different pages on one unit can't see each other. `onHeld` is told
 *    once the lock is this tab's (at once where the browser has no locks): start anything that sends by itself only then.
 *  - `guardJobs`: while a long job runs (`Session.job`), the screen is kept awake (taken again when the tab comes back, since the
 *    browser drops it when hidden) and closing the tab asks first.
 *  - `warnOnLeave`, `KeepAwake` on their own. `yieldNow` is in timer.ts. */
import type { Busy } from "./busy.js";
import type { Session } from "./session.js";
import { later } from "./timer.js";

export const LOCK_GRACE_MS = 500;

interface LocksLike {
  request(name: string, opts: { ifAvailable?: boolean; signal?: AbortSignal }, fn: (lock: unknown) => Promise<unknown>): Promise<unknown>;
}

/** Take the unit's lock and keep it until the returned function is called. `busy` says so while another tab has it. */
export function holdUnit(name: string, busy: Busy, o: { graceMs?: number; locks?: LocksLike | null; why?: string; onHeld?: () => void } = {}): () => void {
  const locks = o.locks === undefined ? ((globalThis.navigator as unknown as { locks?: LocksLike } | undefined)?.locks ?? null) : o.locks;
  if (!locks?.request) {
    let letGo = false;
    const told = o.onHeld;
    if (told) queueMicrotask(() => void (letGo || told())); // after holdUnit has returned, and not once released, as on the lock path
    return () => void (letGo = true);
  }
  const why = o.why ?? "Another tab of this page is using the unit. Close it, or wait until it lets go.";
  let free: (() => void) | null = null;
  let gone = false;
  let end: (() => void) | null = null;
  const stop = new AbortController();
  const hold = (lock: unknown) => {
    if (!lock) return Promise.resolve(false);
    end?.();
    end = null;
    if (gone) return Promise.resolve(true);
    const held = new Promise<boolean>((r) => (free = () => r(true)));
    try {
      o.onHeld?.(); // `free` is set first, so a release from inside onHeld lets go of the lock
    } catch (e) {
      queueMicrotask(() => {
        throw e;
      });
    }
    return held;
  };
  void locks.request(name, { ifAvailable: true }, async (lock) => {
    if (lock) return hold(lock);
    // someone else has it: wait for it, saying busy once the grace has passed
    const cancel = later(() => {
      if (!gone) end = busy.begin(why, { controls: true, polls: true });
    }, o.graceMs ?? LOCK_GRACE_MS);
    void locks.request(name, { signal: stop.signal }, async (l) => (cancel(), hold(l))).catch(() => cancel());
    return false;
  });
  return () => {
    gone = true;
    end?.();
    end = null;
    stop.abort();
    const f = free;
    free = null;
    f?.();
  };
}

interface WakeSentinel {
  released: boolean;
  release(): Promise<void>;
}
interface DocLike {
  visibilityState: string;
  addEventListener(t: "visibilitychange", fn: () => void): void;
  removeEventListener(t: "visibilitychange", fn: () => void): void;
}
interface NavLike {
  wakeLock?: { request(type: "screen"): Promise<WakeSentinel> };
}

/** Keeps the screen awake while started. */
export class KeepAwake {
  private sentinel: WakeSentinel | null = null;
  private on = false;
  private readonly visible = () => this.on && this.doc?.visibilityState === "visible" && void this.take();
  constructor(
    private readonly doc: DocLike | null = typeof document === "undefined" ? null : document,
    private readonly nav: NavLike | null = typeof navigator === "undefined" ? null : (navigator as unknown as NavLike),
  ) {}
  async start() {
    if (this.on) return;
    this.on = true;
    this.doc?.addEventListener("visibilitychange", this.visible);
    await this.take();
  }
  stop() {
    this.on = false;
    this.doc?.removeEventListener("visibilitychange", this.visible);
    void this.sentinel?.release().catch(() => undefined);
    this.sentinel = null;
  }
  get held() {
    return !!this.sentinel && !this.sentinel.released;
  }
  private async take() {
    const wl = this.nav?.wakeLock;
    if (!wl) return;
    try {
      this.sentinel = await wl.request("screen");
      if (!this.on) this.stop();
    } catch {
      this.sentinel = null; // refused (a hidden tab, battery saving): the job goes on, the screen may sleep
    }
  }
}

interface WinLike {
  addEventListener(t: "beforeunload", fn: (e: { preventDefault(): void; returnValue?: unknown }) => void): void;
  removeEventListener(t: "beforeunload", fn: (e: { preventDefault(): void; returnValue?: unknown }) => void): void;
}
/** Closing or reloading the tab asks first, until the returned function is called. Each call has its own warning, so one job's
 *  end can't take away another's. */
export function warnOnLeave(win: WinLike | null = typeof window === "undefined" ? null : window): () => void {
  const ask = (e: { preventDefault(): void; returnValue?: unknown }) => {
    e.preventDefault();
    e.returnValue = "";
  };
  win?.addEventListener("beforeunload", ask);
  return () => win?.removeEventListener("beforeunload", ask);
}

/** While the session runs a long job: screen awake, and a question before the tab closes. Returns a function that stops it. */
export function guardJobs(session: Session, o: { awake?: KeepAwake; win?: WinLike | null } = {}): () => void {
  const awake = o.awake ?? new KeepAwake();
  let on = false;
  let unwarn: (() => void) | null = null;
  const look = () => {
    const now = !!session.busy.holds("job");
    if (now === on) return;
    on = now;
    unwarn?.();
    unwarn = on ? warnOnLeave(o.win) : null;
    if (on) void awake.start();
    else awake.stop();
  };
  const off = session.busy.subscribe(look);
  return () => {
    off();
    if (on) (unwarn?.(), awake.stop());
    on = false;
  };
}
