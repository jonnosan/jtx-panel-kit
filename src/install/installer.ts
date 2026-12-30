/** Our firmware on, and the maker's back: the steps of the Firmware tab, for a unit that this page can write to. On a real unit, or on a pretend one to
 *  practise with. `app/Firmware` draws it; what is sent, and what an answer means, is the device's (`Route`).
 *
 *  The way it goes: is this for me, the risks, the owner's own data, the maker's file (from which ours is made and checked), finding the unit in its
 *  update mode, sending, looking whether it took. A unit that goes another way (a chip changed by hand, a job of many parts) has a view of its
 *  own over `walk`, `job` and `app/Steps`.
 *
 *  What every route keeps to: images are sent only if their SHA-256 is right; the pretend files can't reach a real unit; nothing is sent twice or gone
 *  on with after a fault; after an install that broke off, in this tab, another one or before a reload, a real unit is only spoken to again when its
 *  owner has said that it was off, or the page has seen it go (`whenGone`, where that means off: `goneIsOff`). Broke off is every one of which a part
 *  went out, also if nothing was written yet: the unit's update mode holds that part, and what came next would be taken for the rest of it.
 *
 *  `tie` it to the page's Link (app/panel and app/Firmware do), and nothing on the page can take the unit away while it is written to: no connecting, no
 *  demo unit, no other port, no other tab. A route over the page's own MIDI connection (`midi`) has that connection to itself from the step `find` on:
 *  nothing else goes out on it until the unit is asked again. */
import type { Link } from "../core/link.js";
import { keep, kept } from "../core/store.js";
import { BUSY_TAB, UNSURE_TAB, SendJob, type SendState } from "./job.js";
import type { Outcome, Watch } from "./send.js";
import { Walk, type WalkStep } from "./walk.js";

export type Way = "on" | "off";
/** a file and the sum it must have when it is sent */
export interface Image { bytes: Uint8Array; sum: string }
/** on: ours; off: the maker's */
export type Images = Readonly<Record<Way, Image>>;

/** How firmware gets into this unit. `U`: the way to it once it is found (a Wire, a stream of MIDI, a folder on its card). */
export interface Route<U> {
  /** the page's short name: for what is remembered of an install that broke off */
  name: string;
  /** messages or blocks in a whole job */
  blocks(way: Way): number;
  /** the first block after which the unit has changed; 0 if the start itself erases (install/job) */
  firstWritten: number;
  /** from this block on the unit's power must stay on whatever happens (it rewrites its update mode, or writes everything once it has the last
   *  message). The same number as in the plan of the sender (`BlockPlan.keepOnFrom`; with `TimedPlan.keepOnAtEnd` the last message) */
  keepOnFrom?: number | ((way: Way) => number);
  /** It goes out over the page's own MIDI connection: the page stays connected, the ports are chosen in the step `find`, and `open` gives
   *  `link.stream()` */
  midi?: boolean;
  /** false: after an install that broke off the unit needs no power cycle before it is written to again (a file on a card, a chip) */
  powerCycle?: boolean;
  /** The unit takes its firmware while it runs (from its memory), and after an install that broke off it must STAY ON: it can take the file again, and
   *  switched off it may not start. The page says so wherever it speaks of that install, also in another tab and after a reload, and no text of the kit's
   *  has the unit switched off, until a file has gone in whole. No power cycle is asked for, `keepOnFrom` isn't looked at (its owner needn't say how it
   *  ended), and an answer proves nothing (`answersWhenWhole`). Words: `sending.offAnyway`. Only if a file may be sent again from its first block */
  stayOn?: boolean;
  /** the unit says nothing while it is written to: "done" means only that everything was sent */
  silent?: boolean;
  /** a unit that answers this page after it was started is whole: what broke off before has been put right. Only if that is so */
  answersWhenWhole?: boolean;
  /** both images from the owner's file, checked; rejects with why not, in words for its owner */
  images(file: Uint8Array): Promise<Images>;
  /** the same for the pretend unit, of our own bytes */
  pretendImages(): Promise<Images>;
  /** no file bigger than this is read */
  mostBytes: number;
  /** why this browser can't reach the unit's update mode, or null */
  cant(): string | null;
  /** Straight from a click: the browser asks its owner which unit. null: none was chosen. `gone`: call it when the unit goes, or what is on the page
   *  ("found") isn't so any more. Over MIDI the installer sees that by itself */
  open(gone: () => void): Promise<U | null>;
  /** `pull`: its cable is pulled half-way */
  pretend(way: Way, pull: boolean): U;
  /** who is there: null if it is the right unit in its update mode, or why not. Must change nothing */
  greet(unit: U): Promise<string | null>;
  send(unit: U, image: Image, watch: Watch, way: Way): Promise<Outcome>;
  /** Asked of the same unit once everything was sent, with `stayOn`: true only if the route itself heard, just before it sent, that something else ran than
   *  what this way sends (the other firmware, another build of ours, the update mode). The firmware that was sent then proves by answering that the unit was
   *  off and on, and its owner isn't asked. On the way back only for ours or the update mode, never for
   *  another version of the maker's: that one's answer can't be told from the one that was sent. Left out, or not sure: false */
  ranOther?(unit: U, way: Way): boolean;
  close(unit: U): unknown;
  /** Tells whenever this kind of unit is unplugged or switched off. Where the browser can't know (MIDI), leave it out */
  whenGone?(told: () => void): void;
  /** true: a unit that goes has lost its power, since it has no other than the cable's. Left out: only the cable may have come out, so after an install
   *  that broke off its owner is asked whether it was off */
  goneIsOff?: boolean;
  /** how to get back into update mode, as a sentence */
  again: string;
  /** the title of the step `find`. Left out: "Update mode", or with `stayOn` "Find the unit" */
  findTitle?: string;
  /** the button that leads there after an install that broke off. Left out: "Back to update mode", with `stayOn` "Back to finding the unit", and where
   *  `findTitle` is given, back to that */
  backLabel?: string;
  /** steps of the device's own, each before one of the usual ones */
  more?: readonly { before: StepId; step: WalkStep; lacks?(): readonly string[] }[];
}
export type StepId = "choose" | "risk" | "own" | "file" | "find" | "send" | "check";
const STEPS: readonly (WalkStep & { id: StepId })[] = [
  { id: "choose" }, { id: "risk", ticks: [{ id: "risk", text: "read what can go wrong" }] }, { id: "own", ticks: [{ id: "own", text: "look after what is stored in your unit" }] },
  { id: "file" }, { id: "find" }, { id: "send" }, { id: "check" },
];
const STAY = "an install broke off, and the unit needs the file once more, from the Firmware tab";
const UNSURE = "another tab of this page may be writing a firmware, and the browser can't tell";
const LEAVE_ON = `${UNSURE_TAB} Leave the unit's power on until you know that none is.`;
const SWITCH_OFF = "Switch the unit off first: an install broke off, and its update mode may still hold a part of it. If it has been off since, say so with the button above.";
const why = (e: unknown) => (e instanceof Error ? e.message : String(e));

export class Installer<U = unknown> {
  way: Way = "on";
  /** on a pretend unit */
  practice: boolean;
  images: Images | null = null;
  /** a unit in update mode is there and has said who it is */
  found = false;
  said: { text: string; bad: boolean } | null = null;
  /** pull the pretend cable half-way */
  pull = false;
  walk: Walk;
  readonly job: SendJob;
  /** An install broke off, and nobody knows any more which way it was going: its owner says, in the first step */
  asks = false;
  /** after a reload in the last part of an install: nothing is known of the steps before `send`, and they were done */
  past = false;
  /** The unit has been seen to go since the last break, or its owner has said so */
  private fresh = false;
  /** something is being read or looked for */
  private waiting = false;
  private looking = false;
  /** from the click until what the job left is written down */
  private sending = false;
  /** everything went out over the page's own connection, and the unit hasn't been asked again: it may still be starting */
  private resting = false;
  /** the way of an install that hasn't ended well yet, or that a silent unit hasn't answered for, also in a browser that keeps nothing */
  private broke: Way | null = null;
  /** since the last install ended the unit has been off and on: by its owner's word, or because the other firmware had answered in between */
  private turned = false;
  /** something else than what was sent has answered since, or ran when it was sent (`ranOther`) */
  private other = false;
  private wasHeld = false;
  private link: Link | null = null;
  private syncing: "once" | "again" | null = null;
  private holding: { is: string; end(): void } | null = null;
  private staying: { is: string; end(): void } | null = null;
  private hushing: { is: string; end(): void; still: Promise<void> } | null = null;
  private went = false;
  private unit: U | null = null;
  /** every search for a unit has its number: one that was given up says nothing any more */
  private turn = 0;
  private readonly ears = new Set<() => void>();

  constructor(readonly route: Route<U>) {
    const self = this;
    this.practice = !!route.cant();
    this.job = new SendJob({ name: route.name, get blocks() { return route.blocks(self.way); }, firstWritten: route.firstWritten, silent: !!route.silent, parts: route.powerCycle !== false && !route.stayOn, tell: () => this.tell(), restored: () => this.resume() });
    if (this.practice) this.job.use(false);
    this.walk = this.steps();
    route.whenGone?.(() => {
      this.went = true;
      if (this.found && !this.practice) this.lost();
      if (this.needsOff && route.goneIsOff && !this.sending) this.wasOff();
    });
  }
  /** The title of the step `find`, and the button that leads back to it (`Route.findTitle`, `Route.backLabel`). */
  get findTitle() {
    return this.route.findTitle ?? (this.route.stayOn ? "Find the unit" : "Update mode");
  }
  get backLabel() {
    const { backLabel, findTitle, stayOn } = this.route;
    return backLabel ?? (findTitle ? `Back to "${findTitle}"` : stayOn ? "Back to finding the unit" : "Back to update mode");
  }
  /** The connection that must not change, or send anything, while a unit is written to. Once; a page made of app/panel or app/Firmware has it. */
  tie(link: Link) {
    if (this.link === link) return;
    this.link = link;
    link.on(() => {
      if (this.route.midi && this.found && !this.practice && !this.sending && link.cantStream) this.lost();
    });
    this.sync();
  }
  /** An install broke off, and the unit hasn't been off since: its update mode may hold a part of the file. Also if nothing was written, after a reload,
   *  and when it broke in another tab. */
  get mustGo() {
    return !this.practice && this.needsOff;
  }
  /** The same of the real unit, whatever this tab does just now: the pretend unit doesn't change what the real one needs. */
  get needsOff() {
    return this.broken && !this.fresh && this.route.powerCycle !== false && !this.route.stayOn;
  }
  /** An install on the real unit broke off, here, in another tab or before a reload, and the unit must stay on until the file has gone in (`stayOn`):
   *  whatever this tab does just now. */
  get mustStay() {
    return !!this.route.stayOn && this.job.realBroke;
  }
  private get broken() {
    return this.job.realHurt || this.job.begun;
  }
  /** What an answer of the real unit (`UnitModel.ours`) says of the install that was sent last, also one from before a reload. `newest`: whether it is the
   *  build that this page installs (`UnitModel.newest`). "yes": it took. "other": the other firmware, or another build of ours, is still, or again, the one that runs. "before": it is the one that was sent, but it may have been on the unit already, since with
   *  `stayOn` what runs stays the same until the unit is switched off and on. Null: it can't be told which was sent, or which answers. */
  proof(ours: boolean | null, newest = ours): "yes" | "other" | "before" | null {
    const real = !this.practice, way = this.sent;
    if (ours === null || !way) return null;
    if (ours !== (way === "on")) return "other";
    if (ours && newest !== true) return newest === null ? null : "other";
    return real && this.route.stayOn && !this.turned ? "before" : "yes";
  }
  /** Which way the last install on the real unit went, also one from before a reload; null: nobody knows. */
  get sent(): Way | null {
    return !this.practice && (this.job.realHurt || this.job.unasked) ? this.brokeWay : this.way;
  }
  /** The real unit has answered, with this firmware: app/panel and app/Firmware pass that on. */
  hears(ours: boolean | null, newest = ours) {
    if (this.practice || this.busy || this.turned) return;
    const is = this.proof(ours, newest);
    if (is === "other") this.other = true;
    else if (is === "before" && this.other) this.restarted();
  }
  /** Its owner says that the unit has been switched off and on since the install. */
  restarted() {
    if (this.busy) return;
    this.turned = true;
    this.tell();
  }
  /** `job.runs`, and which way that install went is forgotten too. */
  async runs(real?: boolean): Promise<boolean> {
    const over = await this.job.runs(real);
    if (over && !this.busy && (real || !this.practice)) this.remember(null);
    return over;
  }
  /** Its owner can be asked now whether the unit has been off: not while it, or another tab's, may be writing. */
  get canSayOff() {
    return this.needsOff && !this.busy && !this.job.realLast && !this.job.unsure;
  }
  /** Its owner says that no other tab is sending, where the browser couldn't tell (`job.unsure`). */
  sure() {
    if (this.busy) return;
    this.said = null;
    this.job.sure();
    if (this.walk.at === "send" && !this.found && this.job.state.is === "none") this.again(); // it was let go of when nothing was sent
  }
  /** Why a unit isn't looked for while `mustGo`: it is never to be switched off while another tab may be writing to it. */
  private get offFirst() {
    return this.job.unsure ? LEAVE_ON : SWITCH_OFF;
  }
  /** The unit is off, or was since the install broke off: seen by the page, or said by its owner, since the page may have been loaded after it. */
  wasOff() {
    this.fresh = true;
    this.resting = false;
    this.job.wasOff();
    this.said = null;
    this.tell();
  }
  on(fn: () => void) {
    this.ears.add(fn);
    return () => void this.ears.delete(fn);
  }
  tell() {
    this.sync();
    for (const e of [...this.ears]) e();
  }
  get blocks() {
    return this.route.blocks(this.way);
  }
  get busy() {
    return this.job.running || this.job.held || this.waiting || this.sending || this.job.elsewhere;
  }
  /** What the rest of the page may do just now, from what goes on here. What it does to the link may lead back here: then once more, never one inside
   *  the other. */
  private sync() {
    if (this.syncing) return void (this.syncing = "again");
    do {
      this.syncing = "once";
      this.settle();
    } while ((this.syncing as string) === "again");
    this.syncing = null;
  }
  /** The new word comes before the old one goes, so there is no gap. */
  private settle() {
    const { job, practice } = this, real = !practice, on = job.running || this.sending, at = this.walk?.at;
    if (job.elsewhere || !this.broken) this.fresh = false;
    if (job.elsewhere) this.turned = this.other = false; // that one is sent anew
    if (real && !on && this.route.stayOn && job.state.is === "failed" && job.state.written && !job.held && !job.elsewhere && !job.realHurt) {
      // finished in another tab, or some other way: what this one says of the power, and of sending again, isn't so any more
      this.restart(this.way, false);
      this.said = { text: "The install that broke off here has been finished since, in another tab or some other way.", bad: false };
    }
    if (real && this.found && !on && !job.held && (job.elsewhere || this.mustGo)) {
      // whoever was found there may have a part of another tab's file in it now: it is looked for again, and not before it was off if that one broke
      this.forget();
      if (job.state.is === "none") {
        if (at === "send") this.walk.at = "find";
        this.said = { text: `Another tab of this page has written to a unit since this one was found. ${this.route.again}`, bad: true };
      }
    }
    if (this.wasHeld && !job.held && !on) {
      // its owner has said how it ended, here or in another tab
      this.wasHeld = false;
      if (real && job.state.is === "done") (this.remember(null), (this.resting = !!this.route.midi));
      else if (this.past && job.state.is === "none") this.restart(this.way, false);
    } else if (job.held) this.wasHeld = true;
    const l = this.link;
    if (!l) return;
    const hold: [string, boolean] | null = on ? [practice ? "the pretend install is running" : "a firmware is being written", real]
      : job.held ? [practice ? "the pretend unit's power must stay on" : "the unit's power must stay on, as the Firmware tab says", real]
      : job.elsewhere ? ["another tab of this page is writing a firmware", true]
      : job.warns ? ["a unit's power must stay on, as the Firmware tab says", true]
      : real && (this.looking || this.found) ? [`the Firmware tab keeps the unit for the install. To let go of it, go back there to a step before "${this.findTitle}"`, false] : null;
    const stay = this.mustStay, stays = stay ? STAY : job.unsure ? UNSURE : "", old = this.staying;
    if (stays !== (old?.is ?? "")) this.staying = stays ? { is: stays, end: l.keepOn(stays) } : null;
    const is = hold ? hold.join() : "";
    if (is !== (this.holding?.is ?? "")) {
      const was = this.holding;
      this.holding = hold && { is, end: l.hold(hold[0], { powerOn: hold[1] }) };
      was?.end();
    }
    if (old !== this.staying) old?.end();
    // Only what is done with the real unit counts, and what it still needs, also while this tab practises. By any road: a unit on MIDI cables whose
    // update goes over USB hears both
    const mine = real && !!this.route.midi, busy = real && (on || job.held), free = this.route.stayOn ? "the Firmware tab keeps the connection for the install" : "the unit is in its update mode, or about to be";
    const hush = job.elsewhere && !busy ? "another tab of this page is writing a firmware"
      : (busy && mine) || job.warns ? free
      : !busy && this.needsOff ? (job.unsure ? UNSURE : "an install broke off, and the unit has to be switched off first")
      : stay ? STAY // it still runs, but on half a firmware
      : mine && (this.looking || this.found || this.walk?.at === "find" || this.walk?.at === "send") ? free
      : this.resting ? (this.route.stayOn ? "the unit starts with what was sent to it when it is switched off and on" : "the unit is starting with what was sent to it") : "";
    if (hush !== (this.hushing?.is ?? "")) {
      const was = this.hushing;
      this.hushing = hush ? { is: hush, ...l.hush(hush) } : null;
      was?.end();
    }
  }
  private steps() {
    const all: WalkStep[] = [...STEPS], more = this.route.more ?? [], past = this.past;
    for (const m of more) all.splice(all.findIndex((s) => s.id === m.before), 0, m.step);
    const send = all.findIndex((s) => s.id === "send"), before = new Set(past ? all.slice(0, send).map((s) => s.id) : []);
    if (past) for (let i = 0; i < send; i++) all[i] = { id: (all[i] as WalkStep).id };
    const w = new Walk(this.route.name, all, {
      until: "send",
      lacks: (s) => {
        if (before.has(s)) return [];
        if (s === "choose" && this.asks) return ["say which of the two you want"];
        const own = more.find((m) => m.step.id === s);
        if (own) return own.lacks?.() ?? [];
        if (s === "file" && !this.images) return [this.practice ? "make the pretend file" : "choose the maker's file"];
        if (this.job.state.is === "done") return []; // the unit was let go of after it
        return s === "find" && !this.found ? ["find the unit"] : s === "send" ? [this.job.held ? "say above what the unit did" : this.job.state.is === "failed" ? "do it again" : "send it"] : [];
      },
      running: () => this.busy,
    });
    w.subscribe(() => this.tell());
    return w;
  }
  private forget() {
    const u = this.unit;
    this.turn++;
    this.unit = null;
    this.found = false;
    if (u) void Promise.resolve(this.route.close(u)).catch(() => undefined);
  }
  private get wayKey() {
    return `${this.route.name}:way`;
  }
  private remember(way: Way | null) {
    this.broke = way;
    keep(this.wayKey, way);
  }
  /** Which way the install went that hasn't ended well: as the browser keeps it, or this tab. Null: nobody knows. */
  private get brokeWay(): Way | null {
    const k = kept(this.wayKey);
    return k === "on" || k === "off" ? k : this.broke;
  }
  /** The page was loaded again in the last part of an install, or the tab that sent is gone: straight to the step that says to leave the power on. */
  private resume() {
    const way = this.brokeWay;
    this.forget();
    this.way = way ?? this.way;
    this.asks = !way;
    this.said = null;
    this.past = true;
    this.walk = this.steps();
    this.walk.at = "send";
    this.tell();
  }

  /** From the first step. */
  begin(way: Way = this.way, practice = this.practice) {
    if (this.busy || (!practice && this.route.cant())) return;
    this.restart(way, practice);
    this.tell();
  }
  private restart(way: Way, practice: boolean) {
    this.forget();
    if (practice !== this.practice) this.images = null;
    this.job.use(!practice);
    this.practice = practice;
    this.job.reset();
    this.way = way;
    this.said = null;
    this.pull = this.past = this.asks = false; // `resting` stays: what the real unit does is no matter of which steps are shown
    this.walk = this.steps();
  }
  /** An install that broke off, here or before a reload: from the first step, the way it was going. Where nobody knows that, the first step asks. */
  finish() {
    if (this.busy || this.route.cant()) return;
    const way = this.brokeWay;
    this.restart(way ?? this.way, false);
    this.asks = !way;
    this.tell();
  }
  go(id: string) {
    if (this.busy) return;
    const at = (x: string) => this.walk.steps.findIndex((s) => s.id === x);
    this.said = null;
    if (this.past && at(id) < at("send")) return this.begin(this.way, false); // what the steps before held went with the page that was closed
    if (at(id) < at("send") && this.job.state.is !== "none") this.job.reset(), this.forget();
    if (at(id) < at("find")) this.forget(); // the rest of the page may have the unit again
    this.walk.go(id);
    this.tell();
  }
  next() {
    this.said = null;
    this.walk.next();
    this.tell();
  }
  /** Back to finding the unit, after an install that broke off: what was read and ticked stays. After a reload nothing of that is there: from the first
   *  step. */
  again() {
    if (this.busy) return;
    if (this.past) return this.finish();
    this.forget();
    this.job.reset();
    this.said = null;
    this.walk.go("find");
  }

  /** The maker's file; null: the pretend unit's. */
  async choose(file: Blob | null) {
    if (this.busy) return;
    this.waiting = true;
    this.forget();
    this.job.reset();
    this.images = null;
    this.said = null;
    this.tell();
    try {
      if (!file !== this.practice) throw new Error("This file isn't for the unit you chose above."); // the pretend files never meet a real unit
      if (file && file.size > this.route.mostBytes) throw new Error("This file is far too big to be the right one. Nothing was done with it.");
      this.images = file ? await this.route.images(new Uint8Array(await file.arrayBuffer())) : await this.route.pretendImages();
      this.said = { text: file ? "That is the right file. Our version was made from it and checked, on this computer." : "The pretend files are made.", bad: false };
    } catch (e) {
      this.said = { text: why(e), bad: true };
    }
    this.waiting = false;
    this.tell();
  }
  /** Asks who is there, and changes nothing. */
  async find() {
    if (this.busy || !this.images) return;
    const { route } = this, midi = !!route.midi && !this.practice;
    // a job of the page's own with the unit: the owner may not even have left it
    const no = this.mustGo ? this.offFirst
      : !this.practice && !this.holding && this.link?.holds ? this.link.notNow(this.link.holds) : midi ? (this.link?.cantStream ?? null) : null;
    if (no) return (this.said = { text: no, bad: true }), this.tell();
    this.waiting = this.looking = true;
    this.forget();
    this.job.reset();
    this.said = null;
    this.tell();
    const turn = this.turn;
    try {
      if (midi) await this.hushing?.still; // nothing of the page's own may fall into the firmware
      const unit = this.practice ? route.pretend(this.way, this.pull) : await route.open(() => turn === this.turn && this.lost());
      if (!unit) this.said = { text: midi ? (this.link?.cantStream ?? "The MIDI ports can't be used.") : `No unit was chosen. If the list was empty, ${route.stayOn ? "look at the unit's cable, and whether it is switched on" : "the unit isn't in its update mode yet"}.`, bad: true };
      // while the browser's list was open another tab's install may have begun, and broken off
      else if (this.mustGo) void Promise.resolve(route.close(unit)).catch(() => undefined), (this.said = { text: this.offFirst, bad: true });
      else {
        this.unit = unit;
        // in another tab an install may have begun while the browser's list was open: then not a word goes out from here
        const asked = await this.job.alone(() => route.greet(unit));
        if (!asked || asked.said) this.forget();
        else this.found = true;
        if (!asked) this.said = { text: this.job.unsure ? LEAVE_ON : BUSY_TAB, bad: true };
        else if (asked.said) this.said = { text: `${asked.said} Nothing was changed. ${route.again}`, bad: true };
      }
    } catch (e) {
      this.forget();
      this.said = { text: `${why(e)} Nothing was changed.`, bad: true };
    }
    this.waiting = this.looking = false;
    this.tell();
  }
  /** After an install over the page's own MIDI connection: the unit runs again, by its owner's word, so the page may ask it who it is. */
  ask() {
    if (this.busy) return;
    this.resting = false;
    this.tell();
  }
  /** The unit that was found has gone. While it is written to, the sender notices by itself. */
  private lost() {
    this.found = false;
    if (!this.job.running && this.job.state.is === "none") {
      this.said = { text: `The unit was unplugged or switched off. ${this.route.again}`, bad: true };
      if (this.walk.at === "send") this.walk.go("find");
    }
    this.tell();
  }

  async send() {
    const { images, unit, way, practice, route } = this;
    if (this.busy || !images || !unit || !this.found || this.job.state.is !== "none") return;
    // another tab's install may have broken off on it a moment ago, without a word to this one yet
    if (this.mustGo) return this.tell();
    this.said = null;
    this.went = false;
    this.sending = true;
    if (!practice) this.turned = this.other = false;
    const before = this.brokeWay, was = this.fresh, { keepOnFrom } = route;
    let ran = false;
    await this.job.run(async (watch) => {
      if (!practice) (ran = true), this.remember(way); // here it is this tab's: a job that was refused must not change it
      const end = await route.send(unit, images[way], watch, way);
      return route.stayOn && end.is === "failed" ? { ...end, keepOn: false } : end;
    }, route.stayOn ? undefined : typeof keepOnFrom === "function" ? keepOnFrom(way) : keepOnFrom);
    const end = this.job.state as SendState;
    // where the unit says nothing, which way it went is known until it has answered
    if (ran && end.is === "done") !route.silent && this.remember(null), (this.resting = !!route.midi);
    else if (ran && end.is === "failed" && !end.written) this.remember(before); // only what broke off before still stands
    if (ran && end.is === "done" && route.stayOn) {
      try {
        this.other = route.ranOther?.(unit, way) === true;
      } catch {
        this.other = false; // not sure: its owner is asked. The install is over, and nothing may keep the page from saying so
      }
    }
    this.forget(); // also after a failure: the unit needs its power taken away, and is found again
    this.pull = false;
    this.sending = false;
    if (this.went && route.goneIsOff) this.wasOff();
    else this.fresh = was && end.is === "failed" && !end.written && !this.job.sentPart, this.tell();
  }
}
