/** Why the unit can't take everything just now: a long job, the unit playing, another tab holding it. A counter, so jobs can
 *  nest: each `begin` gives its own `end`, and the unit is free again when every one has ended. Each reason says what it holds
 *  back: controls (refused at once, with the reason), polling (waits), or neither (it is only shown). */
export interface Reason {
  why: string;
  /** controls are refused while it lasts */
  controls: boolean;
  /** polling waits while it lasts */
  polls: boolean;
  /** nothing at all of the session's goes out while it lasts, not even a ping: the unit is in its update mode. Only a long job's own messages would */
  all: boolean;
  /** a long job of this page: the tab warns before closing, the screen is kept awake */
  job: boolean;
}

export class Busy {
  private reasons: Reason[] = [];
  private ears = new Set<() => void>();

  /** Returns `end`; calling it more than once does nothing. */
  begin(why: string, o: Partial<Omit<Reason, "why">> = {}): () => void {
    const r: Reason = { why, controls: o.controls ?? true, polls: o.polls ?? true, all: o.all ?? false, job: o.job ?? false };
    this.reasons.push(r);
    this.tell();
    let on = true;
    return () => {
      if (!on) return;
      on = false;
      this.reasons.splice(this.reasons.indexOf(r), 1);
      this.tell();
    };
  }
  /** How many are open. */
  get count() {
    return this.reasons.length;
  }
  /** The first open reason in words, or null. */
  get why(): string | null {
    return this.reasons[0]?.why ?? null;
  }
  /** The first reason that holds this back, or null. */
  holds(what: "controls" | "polls" | "job" | "all"): string | null {
    return this.reasons.find((r) => r[what])?.why ?? null;
  }
  subscribe(fn: () => void) {
    this.ears.add(fn);
    return () => void this.ears.delete(fn);
  }
  private tell() {
    for (const e of [...this.ears]) e();
  }
}
