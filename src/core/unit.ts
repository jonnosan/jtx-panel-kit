/** The model of a page's unit: the log, connecting, the demo unit, and what goes on at the top of every page. A device's own model extends it with
 *  what its panel shows and what a hand on it does. `app/panel` draws the page from it.
 *
 *  The device gives: its session (the ping, the time-out, the refused codes), what begins when the unit is this tab's (keys, reading), how to let go
 *  of what the page holds, its demo unit, and its firmware in words. */
import { Link, type DemoPort } from "./link.js";
import { type Describe, Log } from "./log.js";
import type { MidiAccessLike } from "./midi.js";
import type { Port } from "./port.js";
import type { Session } from "./session.js";
import { Topics } from "./topics.js";

export interface UnitOptions {
  /** the page's short name, for what it keeps in the browser ("NAME-ports") and for "one tab at a time" */
  name: string;
  /** every message in words, for the log */
  describe: Describe;
  /** ports that name themselves as this unit: taken by themselves if exactly one is there and none was remembered */
  ports?: RegExp;
  midi?: (() => Promise<MidiAccessLike>) | undefined;
  /** the log's size in bytes */
  logBytes?: number;
}
export abstract class UnitModel<T extends string = string> {
  readonly name: string;
  readonly log: Log;
  readonly link: Link;
  /** the demo unit has the maker's own firmware on it just now */
  stock = false;
  private readonly topics = new Topics<T | "state">();
  private readonly named: RegExp | undefined;

  constructor(o: UnitOptions) {
    this.name = o.name;
    this.named = o.ports;
    this.log = new Log(o.describe, o.logBytes);
    this.link = new Link({
      name: `${o.name}-unit`, remember: `${o.name}-ports`, log: this.log,
      session: (port) => this.sessionOver(port),
      begin: (s) => this.begin(s),
      end: () => this.letGo(),
      last: () => this.letGoAtOnce(),
      leave: () => this.letGoAtOnce(),
    }, o.midi);
    this.link.on(() => this.tell());
  }

  // ---- the device's own
  protected abstract sessionOver(port: Port): Session;
  /** The unit is this tab's: keys and reading begin. Returns what ends them. */
  protected abstract begin(s: Session): () => void;
  /** Let go of every key and note, in its turn: the page is disconnecting, or the owner pressed "Notes off". */
  abstract letGo(): void;
  /** The same with nothing waited for: the tab is closing, or another port was chosen. In messages that need no answer. */
  abstract letGoAtOnce(): void;
  protected abstract demoUnit(stock: boolean): DemoPort;
  /** Which firmware answers, in words ("our build 5"), or null while none does. */
  abstract get firmware(): string | null;
  /** It answers, and this page was not written for its firmware: nothing is read or sent. */
  get strange(): boolean {
    return false;
  }

  /** What answers is our firmware: true; another that this page knows: false; it isn't known yet: null. The last step of an install says that ours is on
   *  the unit only for true. As it is here an answer is taken for ours, since most units answer this page with nothing else: a device whose original
   *  firmware answers too must say it itself. */
  get ours(): boolean | null {
    return !this.stock;
  }
  /** What answers is the very build that this page installs: true; an older or another one of ours: false; it isn't known yet: null. Only looked at where
   *  `ours` is true. Left out: whatever is ours counts as that build, so a device whose older builds of ours answer too must say it itself. */
  get newest(): boolean | null {
    return this.ours;
  }

  // ---- every page's
  on(t: T | "state", fn: () => void) {
    return this.topics.on(t, fn);
  }
  tell(t: T | "state" = "state") {
    this.topics.tell(t);
  }
  /** A line across the page; gone after a while. */
  say(text: string) {
    this.link.say(text);
  }
  get mode() {
    return this.link.mode;
  }
  get session() {
    return this.link.session;
  }
  /** It answers, with a firmware that this page knows. */
  get linked() {
    return this.link.linked && !this.strange;
  }
  demo(stock = false): boolean {
    const was = this.stock;
    this.stock = stock;
    if (this.link.startDemo(this.demoUnit(stock))) return true;
    this.stock = was;
    return false;
  }
  /** Only from a click: the browser may ask for permission. */
  async connect(): Promise<boolean> {
    if (!(await this.link.connect())) return false;
    this.stock = false; // that was the demo unit's
    const ports = this.link.ports;
    // nothing but a ping goes out until it has answered, so a wrong guess does no harm
    if (ports && this.named)
      for (const side of ["input", "output"] as const) {
        const fits = ports.ports(side).filter((p) => this.named?.test(p.name));
        if (!ports.chosen[side] && !ports.waitingFor(side) && fits.length === 1 && fits[0]) void ports.choose(side, fits[0].id);
      }
    return true;
  }
  /** Not while a long job runs: it would be cut off half-way. */
  async disconnect(): Promise<boolean> {
    const job = this.link.holds;
    if (job) return this.say(this.link.notNow(job)), false;
    return this.link.disconnect();
  }
  /** The page is going. */
  stop() {
    this.link.stop();
  }
}
