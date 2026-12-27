/** The way through steps that an owner does partly by hand: which one is open, what it still waits for, which boxes are ticked, and what of that
 *  outlasts a reload of the page. No page and no device in here. A step waits for its ticks (all of `ticks`, one of `oneOf`) and for whatever
 *  else the device's code says (`lacks`); a step opens only when all before it are done.
 *
 *  Some ticks are true only while somebody says so ("the card is in the unit"). They are never kept (`onlyNow`), and those about one unit are
 *  asked again when another one comes (`ofTheUnit`), up to the step from which the unit comes and goes by itself (`until`).
 *
 *  Kept is the way, the step and the ticks, in the browser's store for this one tab, which goes with the tab. Never a file. */
export interface Tick {
  id: string;
  text: string;
}
export interface WalkStep {
  id: string;
  ticks?: readonly Tick[];
  /** answers that exclude each other: one of them */
  oneOf?: readonly Tick[];
}
export interface WalkRules {
  /** in words what else this step waits for; empty: nothing. `stands`: the owner has said after a reload that things are as they were */
  lacks(step: string, stands: boolean): readonly string[];
  onlyNow?: readonly string[];
  ofTheUnit?: readonly string[];
  /** the step that brings about what the owner then vouches for (the file on the card): only a way that was kept after it can `stand`.
   *  Left out: none can */
  standsAfter?: string;
  /** from this step on another unit changes nothing, since the unit comes and goes there by itself */
  until: string;
  /** something runs that must not be walked away from */
  running?(): boolean;
}
export interface Kept {
  way: string;
  step: string;
  ticks: readonly string[];
}

/** Whether the owner of a kept way may be asked if things are still as they were, also before a Walk is made of it. */
export function mayStand(steps: readonly WalkStep[], standsAfter: string | undefined, k: Kept) {
  const at = (id: string) => steps.findIndex((s) => s.id === id);
  return standsAfter !== undefined && at(k.step) > at(standsAfter);
}
export class Walk<S extends WalkStep = WalkStep> {
  at: string;
  private readonly on = new Set<string>();
  private other = false;
  /** After a reload: the owner has said that things are as they were, so `onlyNow` isn't asked again, unless somebody goes back. */
  stands = false;
  /** where to go on after a reload, once what is missing is there again */
  private goal: string | null = null;
  private readonly ears = new Set<() => void>();

  constructor(readonly way: string, readonly steps: readonly S[], private readonly rules: WalkRules) {
    const first = steps[0];
    if (!first) throw new RangeError(`the way "${way}" has no steps`);
    for (const s of [rules.until, rules.standsAfter]) if (s !== undefined && this.index(s) < 0) throw new RangeError(`the way "${way}" has no step ${s}`);
    this.at = first.id;
  }
  subscribe(fn: () => void) {
    this.ears.add(fn);
    return () => void this.ears.delete(fn);
  }
  tell() {
    for (const e of [...this.ears]) e();
  }
  private index(id: string) {
    return this.steps.findIndex((s) => s.id === id);
  }
  get step(): S {
    return this.steps[this.index(this.at)] as S;
  }
  get last() {
    return this.index(this.at) === this.steps.length - 1;
  }
  private get running() {
    return this.rules.running?.() ?? false;
  }

  // ---- ticks
  private has(id: string) {
    return this.on.has(id) || (this.stands && (this.rules.onlyNow ?? []).includes(id));
  }
  ticked(id: string) {
    return this.on.has(id);
  }
  private owner(id: string) {
    return this.steps.find((s) => [...(s.ticks ?? []), ...(s.oneOf ?? [])].some((t) => t.id === id));
  }
  tick(id: string, on: boolean) {
    const s = this.owner(id);
    if (this.running || !s) return;
    if (on) {
      if (s.oneOf?.some((t) => t.id === id)) for (const t of s.oneOf) this.on.delete(t.id);
      this.on.add(id);
    } else this.on.delete(id);
    this.tell();
  }
  /** Something the owner said no longer holds (a new file is on the card). Doesn't tell: the caller does. */
  untick(...ids: string[]) {
    for (const id of ids) this.on.delete(id);
  }

  // ---- order
  /** What a step waits for, in words; empty: it is done. */
  missing(id: string): readonly string[] {
    const s = this.steps[this.index(id)];
    if (!s) throw new RangeError(`no step ${id} here`);
    const out = (s.ticks ?? []).filter((t) => !this.has(t.id)).map((t) => t.text);
    if (s.oneOf?.length && !s.oneOf.some((t) => this.has(t.id))) out.push(s.oneOf.map((t) => t.text).join(", or: "));
    return [...out, ...this.rules.lacks(id, this.stands)];
  }
  /** Every step before it is done. */
  open(id: string) {
    const i = this.index(id);
    return i >= 0 && this.steps.slice(0, i).every((s) => this.missing(s.id).length === 0);
  }
  go(id: string) {
    if (this.running) return false;
    this.askAgain(); // another unit came while something ran: before the step is left, not after
    if (!this.open(id)) return this.tell(), false;
    this.at = id;
    this.goal = null;
    if (this.stands) this.other = true; // to before what the owner said held: it is asked again
    this.askAgain();
    this.tell();
    return true;
  }
  next() {
    const s = this.steps[this.index(this.at) + 1];
    return !!s && this.go(s.id);
  }
  back() {
    const s = this.steps[this.index(this.at) - 1];
    return !!s && this.go(s.id);
  }

  /** Another unit, or none: what the owner said of the one before is asked again. */
  otherUnit() {
    this.other = true;
    this.askAgain();
    this.tell();
  }
  private askAgain() {
    const ids = [...(this.rules.ofTheUnit ?? []), ...(this.stands ? (this.rules.onlyNow ?? []) : [])];
    if (!this.other || this.running || this.index(this.at) >= this.index(this.rules.until)) return;
    this.other = false;
    const asked = this.steps.findIndex((s) => [...(s.ticks ?? []), ...(s.oneOf ?? [])].some((t) => ids.includes(t.id) && this.has(t.id)));
    this.untick(...ids);
    this.stands = false;
    if (asked >= 0 && this.index(this.at) > asked) this.at = (this.steps[asked] as S).id;
  }

  // ---- over a reload
  /** Null at the first step and at the last: nothing would be lost. */
  get kept(): Kept | null {
    const step = (this.stands && this.goal) || this.at;
    if (this.index(step) <= 0 || this.last) return null;
    return { way: this.way, step, ticks: [...this.on].filter((t) => !(this.rules.onlyNow ?? []).includes(t)) };
  }
  /** Whether the owner may be asked if things are still as they were: only when they had got past `standsAfter`. */
  mayStand(k: Kept) {
    return mayStand(this.steps, this.rules.standsAfter, k);
  }
  /** Goes on as far as what was kept allows. `still`: the owner has just said that things are as they were; it counts only if it `mayStand`. */
  restore(k: Kept, still: boolean) {
    this.on.clear();
    for (const id of k.ticks) if (this.owner(id) && !(this.rules.onlyNow ?? []).includes(id)) this.on.add(id);
    this.stands = still && this.mayStand(k);
    this.goal = this.index(k.step) >= 0 ? k.step : null;
    this.land();
    this.tell();
  }
  /** What was missing after `restore` is there again (the right file, chosen once more): on as far as that allows. Once; from there on the owner
   *  goes by Next. */
  goOn() {
    if (!this.goal || this.running) return;
    this.land();
    this.goal = null;
    this.tell();
  }
  /** To the step of before, or the first one before it that waits for something. */
  private land() {
    const to = this.goal ? this.index(this.goal) : 0;
    this.at = (this.steps.find((s, i) => i >= to || this.missing(s.id).length > 0) as S).id;
  }
}

// ---- the store
export type TabStore = Pick<Storage, "getItem" | "setItem" | "removeItem">;
export const tabStore = (): TabStore | null => {
  try {
    return typeof sessionStorage === "undefined" ? null : sessionStorage;
  } catch {
    return null; // switched off by the visitor
  }
};
/** What was kept under `key`, if it is for this version of the page's steps (`fits`) and one of `ways`. Anything odd counts as nothing. */
export function readKept(store: TabStore | null, key: string, fits: string, ways: (way: string) => readonly WalkStep[] | null): Kept | null {
  try {
    const k = JSON.parse(store?.getItem(key) ?? "null") as (Partial<Kept> & { for?: string }) | null;
    if (!k || k.for !== fits || typeof k.way !== "string" || !Array.isArray(k.ticks)) return null;
    const at = ways(k.way)?.findIndex((s) => s.id === k.step) ?? -1;
    return at < 1 ? null : { way: k.way, step: k.step as string, ticks: k.ticks.filter((t) => typeof t === "string") };
  } catch {
    return null;
  }
}
/** Keeps a walk as it goes, until the returned function is called. Another way that was kept isn't lost by only looking at this one: it is
 *  written over once this one has got past its first step (or was restored: `own`), and cleared at the last step. */
export function keepWalk(w: Walk, store: TabStore | null, key: string, fits: string, own = false): () => void {
  return w.subscribe(() => {
    const k = w.kept;
    if (k) own = true;
    if (own && (k || w.last)) writeKept(store, key, fits, k);
  });
}
export function writeKept(store: TabStore | null, key: string, fits: string, k: Kept | null) {
  try {
    if (k) store?.setItem(key, JSON.stringify({ for: fits, ...k }));
    else store?.removeItem(key);
  } catch {
    // full, or switched off: it is only not remembered
  }
}
