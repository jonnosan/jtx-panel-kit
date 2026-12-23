/** Keys that go down and up, keys held by a latch, and a data wheel, over a Session. No drawing here: the panel says "down",
 *  "up" and "turned by n"; this decides what goes to the unit. The device says how one key goes down or up (`KeySender`) and
 *  its data file gives the rules (`KeyRules`, from `keyRules`).
 *
 *  - **Down and up.** A key's down is sent when it goes down on the page and its up when it comes up. An up is sent only for a
 *    key whose down went out. Every send names its code, so the session refuses refused codes too.
 *  - **Refused** codes are never sent, down, up, latched or as a wheel step; the panel draws them out of reach with the reason.
 *  - **Latch.** A latchable key pressed with latch (Shift, or latch mode on) stays down: its up goes when it is pressed again,
 *    on `releaseAll`, and when the page lets go by itself. Other keys are pressed, not held, and the page says so.
 *  - **The page lets go by itself** of every held key and drops the wheel's steps: when the stop key is pressed (before it is
 *    sent), when busy begins (the ups still go), when the unit stops answering or the port goes (nothing can be sent then: the
 *    page says the unit may still hold the key), when the tab closes (`releaseAtOnce`), and of a key held down by hand for longer
 *    than `holdMs` (a lost pointer-up).
 *  - **The wheel.** Steps ADD UP into one signed count (a step back cancels one on), at most `most` either way, more are
 *    dropped. One step is sent at a time, the next only when the last was answered, and each step queues behind what was asked
 *    meanwhile, so a wheel kept turning can't hold other keys back. */
import { NoAnswer, Refused, type Exchange, type Session } from "./session.js";
import { later } from "./timer.js";

export interface KeySender {
  down(x: Exchange, code: number): Promise<unknown>;
  up(x: Exchange, code: number): Promise<unknown>;
  /** The tab is closing: send the up now, waiting for nothing. False: nothing could be sent. */
  upAtOnce?(code: number): boolean;
  /** A code's name for the page's notes. */
  name?(code: number): string;
}
export interface KeyRules {
  refused: ReadonlyMap<number, string>;
  latchable: ReadonlySet<number>;
  wheel?: { inc: number; dec: number; most: number };
  /** pressing this key lets go of everything first and drops the wheel's steps (a STOP key) */
  stop?: number;
  /** a key held down by hand longer than this is let go by the page, ms */
  holdMs?: number;
}
/** The rules as a data file writes them: codes as numbers, or as strings of numbers in an object's keys. */
export interface RawKeyRules {
  refused?: Record<string, string>;
  latchable?: number[];
  wheel?: { inc: number; dec: number; most: number };
  stop?: number;
  holdMs?: number;
}
export function keyRules(raw: RawKeyRules = {}): KeyRules {
  return {
    refused: new Map(Object.entries(raw.refused ?? {}).map(([k, v]) => [Number(k), v])),
    latchable: new Set(raw.latchable ?? []),
    ...(raw.wheel ? { wheel: raw.wheel } : {}),
    ...(raw.stop !== undefined ? { stop: raw.stop } : {}),
    ...(raw.holdMs !== undefined ? { holdMs: raw.holdMs } : {}),
  };
}

export interface KeysState {
  /** keys whose down went out and whose up hasn't */
  down: ReadonlySet<number>;
  /** of those, the ones held by a latch */
  latched: ReadonlySet<number>;
  /** wheel steps waiting: + inc, - dec */
  pending: number;
  latchMode: boolean;
  /** what the page has to say about the keys, or null */
  note: { text: string; bad: boolean } | null;
}

export class Keys {
  private isDown = new Set<number>();
  private latched = new Set<number>();
  /** keys whose next up from the page is not sent */
  private swallow = new Set<number>();
  private timers = new Map<number, () => void>();
  private pending = 0;
  private stepping = false;
  private latchMode = false;
  private note: KeysState["note"] = null;
  private ears = new Set<() => void>();
  /** ups owed to a unit that stopped answering: sent when it answers again */
  private owed = new Set<number>();
  private offs: (() => void)[] = [];

  constructor(private readonly session: Session, private readonly send: KeySender, readonly rules: KeyRules) {
    let phase = session.status.phase;
    let busy = session.status.busy;
    this.offs.push(
      session.subscribe((s) => {
        if (s.phase !== phase && (s.phase === "silent" || s.phase === "unplugged" || s.phase === "closed")) this.lost(s.phase);
        if (s.phase === "ready" && this.owed.size) {
          for (const c of this.owed) this.queueUp(c, true);
          this.owed.clear();
        }
        if (s.busy && s.busy !== busy && session.busy.holds("controls")) this.releaseAll(`Let go: ${s.busy}`);
        phase = s.phase;
        busy = s.busy;
      }),
    );
  }

  state(): KeysState {
    return { down: new Set(this.isDown), latched: new Set(this.latched), pending: this.pending, latchMode: this.latchMode, note: this.note };
  }
  subscribe(fn: () => void) {
    this.ears.add(fn);
    return () => void this.ears.delete(fn);
  }
  private changed() {
    for (const e of [...this.ears]) e();
  }
  private say(text: string | null, bad = false) {
    this.note = text === null ? null : { text, bad };
    this.changed();
  }
  private name(code: number) {
    return this.send.name?.(code) ?? `key ${code}`;
  }
  /** Why `code` can't be sent, or undefined. */
  refused(code: number) {
    return this.rules.refused.get(code) ?? this.session.refused(code);
  }

  setLatchMode(on: boolean) {
    this.latchMode = on;
    this.changed();
  }

  // ---- what the panel says ----
  down(code: number, o: { latch?: boolean } = {}) {
    const no = this.refused(code);
    if (no) {
      this.swallow.add(code);
      return this.say(`${this.name(code)} was not sent: ${no}.`, true);
    }
    if (this.latched.has(code)) {
      // pressed again: lets go of the latch; this press's own up is not sent again
      this.swallow.add(code);
      this.latched.delete(code);
      return this.queueUp(code);
    }
    const want = !!o.latch || this.latchMode;
    const latch = want && this.rules.latchable.has(code);
    if (want && !latch) this.say(`${this.name(code)} was pressed, not held: only ${[...this.rules.latchable].map((c) => this.name(c)).join(", ") || "no key"} can be held from the page.`);
    if (code === this.rules.stop) {
      this.dropWheel();
      this.releaseAll(null);
    }
    if (latch) this.latched.add(code);
    else if (this.rules.holdMs) this.timers.set(code, later(() => this.timedOut(code), this.rules.holdMs));
    this.session
      .run(async (x) => {
        await this.send.down(x, code);
        this.isDown.add(code);
        this.changed();
      }, { control: true, code })
      .catch((e) => this.failed(code, e));
    this.changed();
  }
  up(code: number) {
    this.clearTimer(code);
    if (this.swallow.delete(code)) return;
    if (this.latched.has(code)) return; // held by its latch
    this.queueUp(code);
  }
  /** A click: down, then up. */
  press(code: number) {
    this.down(code);
    this.up(code);
  }
  /** The wheel turned `n` steps: + towards inc, - towards dec. */
  turn(n: number) {
    const w = this.rules.wheel;
    if (!n || !w) return;
    const no = this.refused(w.inc) ?? this.refused(w.dec) ?? this.session.busy.holds("controls");
    if (no) return this.say(`The wheel was not sent: ${no}.`, true);
    const phase = this.session.status.phase;
    if (phase === "unplugged" || phase === "closed") return;
    const want = this.pending + n;
    this.pending = Math.max(-w.most, Math.min(w.most, want));
    if (want !== this.pending) this.say(`The wheel is ahead of the unit: at most ${w.most} steps wait, the rest were dropped.`);
    this.step();
    this.changed();
  }
  /** Every held key's up, the wheel's waiting steps dropped. */
  releaseAll(why: string | null = null) {
    this.dropWheel();
    const all = new Set([...this.isDown, ...this.latched]);
    this.latched.clear();
    for (const c of all) {
      this.clearTimer(c);
      this.swallow.delete(c);
      this.queueUp(c);
    }
    if (why && all.size) this.say(why);
    this.changed();
  }
  /** The tab is closing: every held key's up sent now, waiting for nothing. False if one couldn't be. */
  releaseAtOnce(): boolean {
    let ok = true;
    for (const c of new Set([...this.isDown, ...this.latched])) ok = (this.send.upAtOnce?.(c) ?? false) && ok;
    this.isDown.clear();
    this.latched.clear();
    this.pending = 0;
    return ok;
  }
  dispose() {
    for (const off of this.offs.splice(0)) off();
    for (const c of [...this.timers.keys()]) this.clearTimer(c);
  }

  // ---- inside ----
  private queueUp(code: number, anyway = false) {
    this.session
      .run(async (x) => {
        if (!anyway && !this.isDown.has(code)) return; // its down never went out
        this.isDown.delete(code);
        this.changed();
        await this.send.up(x, code);
      }, { code })
      .catch((e) => this.failed(code, e));
  }
  private step() {
    const w = this.rules.wheel;
    if (this.stepping || !this.pending || !w) return;
    this.stepping = true;
    const code = this.pending > 0 ? w.inc : w.dec;
    this.session
      .run(async (x) => {
        const s = Math.sign(this.pending);
        if (!s) return;
        const c = s > 0 ? w.inc : w.dec;
        this.pending -= s;
        this.changed();
        await this.send.down(x, c);
        await this.send.up(x, c);
      }, { control: true, code })
      .then(
        () => ((this.stepping = false), this.step()),
        (e) => {
          this.stepping = false;
          this.dropWheel();
          this.failed(code, e);
        },
      );
  }
  private dropWheel() {
    this.pending = 0;
  }
  private timedOut(code: number) {
    this.timers.delete(code);
    if (this.latched.has(code)) return;
    this.swallow.add(code); // the pointer-up, if it comes after all
    this.queueUp(code);
    this.say(`${this.name(code)} was held for ${Math.round((this.rules.holdMs ?? 0) / 1000)} s, so the page let it go.`);
  }
  private clearTimer(code: number) {
    this.timers.get(code)?.();
    this.timers.delete(code);
  }
  private failed(code: number, e: unknown) {
    if (e instanceof Refused) return this.say(`${this.name(code)} was not sent: ${e.why}.`, true);
    if (e instanceof NoAnswer) return; // `lost` says it
    this.say(`${this.name(code)}: ${e instanceof Error ? e.message : String(e)}`, true);
  }
  /** The unit stopped answering, or the port went. Silent: the ups are queued and go as soon as it answers again (after the
   *  session's ping). Unplugged or closed: nothing can be sent, so the page forgets them and says the unit may still hold them. */
  private lost(phase: string) {
    const held = [...new Set([...this.isDown, ...this.latched, ...this.owed])];
    this.owed.clear();
    this.isDown.clear();
    this.latched.clear();
    this.swallow.clear();
    for (const c of [...this.timers.keys()]) this.clearTimer(c);
    this.dropWheel();
    if (!held.length) return this.changed();
    const names = held.map((c) => this.name(c)).join(", ");
    const them = held.length > 1 ? "them" : "it";
    if (phase === "silent") {
      for (const c of held) this.owed.add(c);
      this.say(`The unit stopped answering with ${names} held. The page lets go of ${them} as soon as it answers; if it doesn't, press ${them} on the unit.`, true);
    } else this.say(`${phase === "unplugged" ? "The port went" : "The page let go of the unit"} with ${names} held. The unit may still hold ${them}: press ${them} on the unit.`, true);
  }
}
