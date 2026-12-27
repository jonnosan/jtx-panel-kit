/** Keys that go down and up, keys held by a latch, and a data wheel, over a Session. No drawing here: the panel says "down",
 *  "up" and "turned by n"; this decides what goes to the unit. The device says how one key goes down or up (`KeySender`) and
 *  its data file gives the rules (`KeyRules`, from `keyRules`).
 *
 *  - **Down and up.** A key's down is sent when it goes down on the page and its up when it comes up. An up is sent only for a
 *    key whose down went out, and is not even queued for a key whose down was refused or never asked for (a queued job makes
 *    a doubtful session ping). Every send names its code, so the session refuses refused codes too.
 *  - **Ups wait** while the session's busy holds polling only in a session made with `ownOnly` (a unit that must hear nothing
 *    but the job): they go when it ends. Otherwise they go in their turn, also while busy.
 *  - **An up is owed** from when it is asked for until it was answered, or its sender said something else than "no answer". While it is owed it
 *    goes out again each time the unit answers again, however often it falls silent in between, unless the key was pressed anew.
 *  - **Refused** codes are never sent, down, up, latched or as a wheel step; the panel draws them out of reach with the reason.
 *  - **Latch.** A latchable key pressed with latch (Shift, or latch mode on) stays down: its up goes when it is pressed again,
 *    on `releaseAll`, and when the page lets go by itself. Other keys are pressed, not held, and the page says so.
 *  - **Tap** (`rules.tap`). A key let go within `afterMs` goes out as ONE session job, down, `forMs`, up, so no poll and no other
 *    key can get between: for a unit where a key held a little too long does something else. Its down waits until the key is let
 *    go, is held longer than `afterMs`, or another key or knob is used (then it is the one held under it).
 *  - **Forget** (`forget`): the unit restarts (an update), so it holds nothing: what is held, owed or queued is dropped, unsent.
 *  - **The page lets go by itself** of every held key and drops the wheel's steps: when the stop key is pressed (before it is
 *    sent), when busy begins (the ups still go), when the unit stops answering or the port goes (nothing can be sent then: the
 *    page says the unit may still hold the key), when the tab closes (`releaseAtOnce`), and of a key held down by hand for longer
 *    than `holdMs` (a lost pointer-up).
 *  - **The wheel.** Steps ADD UP into one signed count (a step back cancels one on), at most `most` either way, more are
 *    dropped. One step is sent at a time, the next only when the last was answered, and each step queues behind what was asked
 *    meanwhile, so a wheel kept turning can't hold other keys back. A panel with several endless knobs names them in
 *    `rules.wheels`; each has its own count, and the steps that wait when a key goes down or up are sent before it, in its job:
 *    turning to a menu's line and clicking takes that line. (`rules.wheel` keeps to the rule above.) */
import { NoAnswer, Refused, type Exchange, type Session } from "./session.js";
import { later, sleep } from "./timer.js";

export interface KeySender {
  /** Sends one key's down and waits for the unit's answer to it (`x(message, match)`): what it resolves to isn't looked at */
  down(x: Exchange, code: number): Promise<unknown>;
  /** `NoAnswer` from it: the key may still be down, and the up is sent again when the unit answers. A sender that never sends an up twice
   *  throws another error, with what the page is to say, once it has sent it; until then `NoAnswer` is right for it too. */
  up(x: Exchange, code: number): Promise<unknown>;
  /** One step of a wheel, for a unit where a step is one message and not a down and an up. */
  step?(x: Exchange, code: number): Promise<unknown>;
  /** The tab is closing: send the up now, waiting for nothing. False: nothing could be sent. */
  upAtOnce?(code: number): boolean;
  /** A code's name for the page's notes. */
  name?(code: number): string;
}
export interface WheelRule {
  inc: number;
  dec: number;
  /** the most steps that wait, either way */
  most: number;
}
export interface TapRule {
  /** held longer than this, a key goes down by itself; let go sooner, it is one tap */
  afterMs: number;
  /** a tap's time between down and up */
  forMs: number;
}
export interface KeyRules {
  refused: ReadonlyMap<number, string>;
  latchable: ReadonlySet<number>;
  wheel?: WheelRule;
  /** more endless knobs, by the control's id */
  wheels?: Readonly<Record<string, WheelRule>>;
  tap?: TapRule;
  /** pressing this key lets go of everything first and drops the wheel's steps (a STOP key) */
  stop?: number;
  /** a key held down by hand longer than this is let go by the page, ms */
  holdMs?: number;
}
/** The rules as a data file writes them: codes as numbers, or as strings of numbers in an object's keys. */
export interface RawKeyRules {
  refused?: Record<string, string>;
  latchable?: number[];
  wheel?: WheelRule;
  wheels?: Record<string, WheelRule>;
  tap?: TapRule;
  stop?: number;
  holdMs?: number;
}
export function keyRules(raw: RawKeyRules = {}): KeyRules {
  return {
    refused: new Map(Object.entries(raw.refused ?? {}).map(([k, v]) => [Number(k), v])),
    latchable: new Set(raw.latchable ?? []),
    ...(raw.wheel ? { wheel: raw.wheel } : {}),
    ...(raw.wheels ? { wheels: raw.wheels } : {}),
    ...(raw.tap ? { tap: raw.tap } : {}),
    ...(raw.stop !== undefined ? { stop: raw.stop } : {}),
    ...(raw.holdMs !== undefined ? { holdMs: raw.holdMs } : {}),
  };
}

export interface KeysState {
  /** keys whose down went out and whose up hasn't */
  down: ReadonlySet<number>;
  /** of those, the ones held by a latch */
  latched: ReadonlySet<number>;
  /** pressed on the page, nothing sent yet: a tap, or the start of a hold (`rules.tap`) */
  waiting: ReadonlySet<number>;
  /** wheel steps waiting: + inc, - dec */
  pending: number;
  /** the same for each knob of `rules.wheels` that has any */
  turning: ReadonlyMap<string, number>;
  latchMode: boolean;
  /** what the page has to say about the keys, or null */
  note: { text: string; bad: boolean } | null;
}

/** the one wheel of `rules.wheel` */
const MAIN = "";

export class Keys {
  private isDown = new Set<number>();
  private latched = new Set<number>();
  /** keys whose next up from the page is not sent */
  private swallow = new Set<number>();
  private timers = new Map<number, () => void>();
  /** pressed, not sent yet, each with its timer */
  private waiting = new Map<number, () => void>();
  private pending = new Map<string, number>();
  private stepping = new Set<string>();
  private latchMode = false;
  private note: KeysState["note"] = null;
  private ears = new Set<() => void>();
  /** ups not answered yet: the code has left the sets above, the key may still be down */
  private owed = new Set<number>();
  /** of those, the ones with a job in the queue or running */
  private going = new Set<number>();
  /** downs in the queue or running, by code: their up may still be owed */
  private downing = new Map<number, number>();
  /** downs that went out and aren't answered yet: the unit may hold these keys already */
  private sent = new Set<number>();
  /** how often `lost` has let go of everything */
  private losses = 0;
  /** how often `forget` has: a down or tap queued before it sends nothing */
  private forgets = 0;
  private offs: (() => void)[] = [];

  constructor(private readonly session: Session, private readonly send: KeySender, readonly rules: KeyRules) {
    let phase = session.status.phase;
    let busy = session.status.busy;
    this.offs.push(
      session.subscribe((s) => {
        if (s.phase !== phase && (s.phase === "silent" || s.phase === "unplugged" || s.phase === "closed")) this.lost(s.phase);
        if (s.phase === "ready") for (const c of this.owed) this.payUp(c);
        if (s.busy && s.busy !== busy && session.busy.holds("controls")) this.releaseAll(`Let go: ${s.busy}`);
        phase = s.phase;
        busy = s.busy;
      }),
    );
  }

  state(): KeysState {
    return { down: new Set(this.isDown), latched: new Set(this.latched), waiting: new Set(this.waiting.keys()), pending: this.pending.get(MAIN) ?? 0, turning: new Map([...this.pending].filter(([id]) => id !== MAIN)), latchMode: this.latchMode, note: this.note };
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
    if (this.rules.tap) this.swallow.delete(code); // a new press: an old one's up is no longer awaited
    this.commitWaiting(code);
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
    if (latch) {
      this.latched.add(code);
      return this.goDown(code);
    }
    const held = this.session.busy.holds("controls");
    if (this.rules.tap && !held) {
      if (!this.waiting.has(code)) this.waiting.set(code, later(() => this.commit(code), this.rules.tap.afterMs));
      return this.changed();
    }
    if (this.rules.holdMs) this.timers.set(code, later(() => this.timedOut(code), this.rules.holdMs));
    this.goDown(code);
  }
  private goDown(code: number) {
    const turned = this.turnedSoFar();
    const latch = this.latched.has(code), losses = this.losses, forgets = this.forgets;
    this.downing.set(code, (this.downing.get(code) ?? 0) + 1);
    this.session
      .run(async (x) => {
        if (forgets !== this.forgets) return; // the unit restarted while this waited (`forget`)
        await this.stepsFirst(x, turned);
        // the unit fell silent while this waited, and `lost` let go of the latch: nobody would send this down's up
        if (latch && losses !== this.losses && !this.latched.has(code)) return;
        // with taps the key counts as down before it is sent: if the answer is missed, it may be, and its up is owed
        if (this.rules.tap) return void (await this.sureDown(x, code));
        this.sent.add(code);
        try {
          await this.send.down(x, code);
        } catch (e) {
          // the unit may have it, with only the answer lost: its up is owed. `lost` has run by now, if it runs at all
          const { phase } = this.session.status;
          if (e instanceof NoAnswer && phase !== "unplugged" && phase !== "closed") this.owed.add(code);
          throw e;
        } finally {
          this.sent.delete(code);
        }
        this.owed.delete(code); // this press has an up of its own
        this.isDown.add(code);
        this.changed();
      }, { control: true, code })
      .finally(() => this.doneDown(code))
      .catch((e) => this.unpaid(code, e));
    this.changed();
  }
  private doneDown(code: number) {
    const n = (this.downing.get(code) ?? 1) - 1;
    if (n > 0) this.downing.set(code, n);
    else this.downing.delete(code);
  }
  up(code: number) {
    this.clearTimer(code);
    if (this.swallow.delete(code)) return;
    if (this.stopWaiting(code)) return this.tapNow(code);
    if (this.latched.has(code)) return; // held by its latch
    this.queueUp(code);
  }
  /** A click: down, then up; with `rules.tap` as one job. */
  press(code: number) {
    this.down(code);
    this.up(code);
  }
  /** The wheel turned `n` steps: + towards inc, - towards dec. `id`: which knob of `rules.wheels`. */
  turn(n: number, id = MAIN) {
    const w = this.wheel(id);
    if (!n || !w) return;
    const no = this.refused(w.inc) ?? this.refused(w.dec) ?? this.session.busy.holds("controls");
    if (no) return this.say(`The wheel was not sent: ${no}.`, true);
    const phase = this.session.status.phase;
    if (phase === "unplugged" || phase === "closed") return;
    this.commitWaiting(); // a key pressed just before is held under it
    const want = (this.pending.get(id) ?? 0) + n;
    const kept = Math.max(-w.most, Math.min(w.most, want));
    this.setPending(id, kept);
    if (want !== kept) this.say(`The wheel is ahead of the unit: at most ${w.most} steps wait, the rest were dropped.`);
    this.step(id);
    this.changed();
  }
  /** Every held key's up, the wheel's waiting steps dropped. */
  releaseAll(why: string | null = null) {
    this.dropWheel();
    this.dropWaiting();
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
  /** The tab is closing: the up of every key that may be down sent now, waiting for nothing, also of those whose up is owed or still on
   *  its way (sent twice it does no harm). False if one couldn't be: that one stays owed, for a page that comes back. */
  releaseAtOnce(): boolean {
    let ok = true;
    for (const c of new Set([...this.isDown, ...this.latched, ...this.owed, ...this.sent])) {
      if (this.send.upAtOnce?.(c)) this.owed.delete(c);
      else (this.owed.add(c), (ok = false));
    }
    this.isDown.clear();
    this.latched.clear();
    this.dropWaiting();
    this.pending.clear();
    return ok;
  }
  /** The unit is restarting (an update): it holds no key afterwards, so nothing is let go. Every held, latched or owed key is
   *  forgotten, the wheel's steps dropped, and the downs, taps and ups still queued send nothing. */
  forget() {
    this.forgets++;
    this.isDown.clear();
    this.latched.clear();
    this.owed.clear();
    for (const c of [...this.timers.keys()]) this.clearTimer(c);
    this.dropWaiting();
    this.dropWheel();
    this.changed();
  }
  dispose() {
    for (const off of this.offs.splice(0)) off();
    for (const c of [...this.timers.keys()]) this.clearTimer(c);
    this.dropWaiting();
  }

  // ---- inside ----
  /** Down and up as one job: nothing else goes out between them. */
  private tapNow(code: number) {
    this.changed();
    const turned = this.turnedSoFar(), forgets = this.forgets;
    this.session
      .run(async (x) => {
        if (forgets !== this.forgets) return;
        await this.stepsFirst(x, turned);
        await this.sureDown(x, code);
        const ms = this.rules.tap?.forMs ?? 0;
        if (ms) await sleep(ms);
        if (!this.isDown.has(code)) return; // let go meanwhile (`lost`)
        await this.sendUp(x, code);
      }, { control: true, code })
      .catch((e) => this.unpaid(code, e));
  }
  private async sureDown(x: Exchange, code: number) {
    this.isDown.add(code);
    this.changed();
    try {
      await this.send.down(x, code);
      this.owed.delete(code);
    } catch (e) {
      if (!(e instanceof NoAnswer)) (this.isDown.delete(code), this.changed()); // it never went
      throw e;
    }
  }
  /** A waiting key turned out to be held. */
  private commit(code: number) {
    if (!this.stopWaiting(code)) return;
    if (this.rules.holdMs) this.timers.set(code, later(() => this.timedOut(code), this.rules.holdMs));
    this.goDown(code);
  }
  private commitWaiting(but?: number) {
    for (const c of [...this.waiting.keys()]) if (c !== but) this.commit(c);
  }
  private stopWaiting(code: number) {
    const cancel = this.waiting.get(code);
    cancel?.();
    return this.waiting.delete(code);
  }
  /** Not sent at all; the up that still comes from the page isn't either. */
  private dropWaiting() {
    for (const c of [...this.waiting.keys()]) (this.stopWaiting(c), this.swallow.add(c));
  }
  private wheel(id: string) {
    return id === MAIN ? this.rules.wheel : this.rules.wheels?.[id];
  }
  private setPending(id: string, n: number) {
    if (n) this.pending.set(id, n);
    else this.pending.delete(id);
  }
  /** `isDown` until it is asked for, `owed` until it is answered: at no moment is the key in neither. */
  private async sendUp(x: Exchange, code: number) {
    this.owed.add(code);
    this.isDown.delete(code);
    this.changed();
    try {
      await this.send.up(x, code);
    } catch (e) {
      if (!(e instanceof NoAnswer)) this.owed.delete(code);
      throw e;
    }
    this.owed.delete(code);
  }
  private queueUp(code: number) {
    // no down went out nor is on its way (refused, or never asked for), and no up is owed from a silent spell: nothing to let
    // go, and no job to queue. An owed up still queues a job: it brings the ping, and payUp sends the up
    if (!this.isDown.has(code) && !this.downing.has(code) && !this.owed.has(code)) return;
    const turned = this.turnedSoFar();
    this.session
      .run(async (x) => {
        await this.stepsFirst(x, turned);
        if (!this.isDown.has(code)) return; // its down never went out, or its up is owed by now
        await this.sendUp(x, code);
      }, { code })
      .catch((e) => this.unpaid(code, e));
  }
  /** An owed up. */
  private payUp(code: number) {
    if (this.going.has(code)) return;
    this.going.add(code);
    this.session
      .run(async (x) => {
        if (this.owed.has(code)) await this.sendUp(x, code);
      }, { code })
      .finally(() => this.going.delete(code))
      .catch((e) => this.unpaid(code, e));
  }
  private unpaid(code: number, e: unknown) {
    if (e instanceof NoAnswer && this.session.status.phase === "ready") {
      // `lost` was not told, or it is over by now: nobody else sends the up
      if (this.isDown.delete(code)) (this.latched.delete(code), this.owed.add(code));
      if (this.owed.has(code)) return this.payUp(code);
    }
    this.failed(code, e);
  }
  private step(id: string) {
    const w = this.wheel(id);
    const waits = this.pending.get(id) ?? 0;
    if (this.stepping.has(id) || !waits || !w) return;
    this.stepping.add(id);
    const code = waits > 0 ? w.inc : w.dec;
    this.session
      .run(async (x) => {
        await this.oneStep(x, id, w);
      }, { control: true, code })
      .then(
        () => (this.stepping.delete(id), this.step(id)),
        (e) => {
          this.stepping.delete(id);
          this.dropWheel();
          this.failed(code, e);
        },
      );
  }
  private async oneStep(x: Exchange, id: string, w: WheelRule) {
    const n = this.pending.get(id) ?? 0;
    const s = Math.sign(n);
    if (!s) return;
    const c = s > 0 ? w.inc : w.dec;
    this.setPending(id, n - s);
    this.changed();
    if (this.send.step) return void (await this.send.step(x, c));
    await this.send.down(x, c);
    await this.send.up(x, c);
  }
  /** The named knobs' steps that wait now. */
  private turnedSoFar() {
    return [...this.pending].filter(([id]) => id !== MAIN);
  }
  /** Sends those of them that still wait. */
  private async stepsFirst(x: Exchange, turned: [string, number][]) {
    for (const [id, was] of turned) {
      const w = this.wheel(id);
      for (let left = Math.abs(was); w && left > 0 && Math.sign(this.pending.get(id) ?? 0) === Math.sign(was); left--) await this.oneStep(x, id, w);
    }
  }
  private dropWheel() {
    this.pending.clear();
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
    this.losses++;
    const held = [...new Set([...this.isDown, ...this.latched, ...this.owed])];
    this.owed.clear();
    this.isDown.clear();
    this.latched.clear();
    this.swallow.clear();
    for (const c of [...this.timers.keys()]) this.clearTimer(c);
    this.dropWaiting();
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
