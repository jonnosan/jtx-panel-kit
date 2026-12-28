/** The unit a page works with just now: none, the demo unit, or a real one over MIDI. Connecting, following the ports, one tab at a time,
 *  and letting everything go again, in the order that every page needs:
 *
 *  - only the owner's click asks the browser for MIDI, and what it says no with is told in words;
 *  - nothing at all is sent until the unit is this tab's (guards.ts, `holdUnit`), and then only a ping until it has answered;
 *  - what the device's code began (keys, polling) ends before the session does, and may still send its last messages;
 *  - the owner can't change the ports while a long job runs, and before they are changed the unit that is left may be told (`leave`);
 *  - another tab may ask for the unit (`takeOver`): it gets it unless a long job runs here;
 *  - while a firmware is on its way, by whatever road, nothing here changes the unit (`hold`), and where it goes over this very connection nothing
 *    else goes out on it (`hush`). install/installer asks for both by itself.
 *
 *  The device gives its session and what to do with it (`begin`); the page listens to `state`. */
import { guardJobs, holdUnit } from "./guards.js";
import { type Line, lineOver } from "./line.js";
import type { Log } from "./log.js";
import { MidiPorts, midiSupport, requestMidi, type MidiAccessLike } from "./midi.js";
import { type Port, tap } from "./port.js";
import type { Session } from "./session.js";
import { keep } from "./store.js";
import { later } from "./timer.js";
import { Topics } from "./topics.js";

export interface DemoPort extends Port {
  start?(): void;
}
export interface LinkOptions {
  /** the unit's name in this browser: one tab holds it at a time */
  name: string;
  log: Log;
  /** the device's session over this port (its ping, time-out and refused codes) */
  session(port: Port): Session;
  /** the unit is this tab's: its keys and polling begin. Returns what ends them */
  begin(session: Session): () => void;
  /** just before it ends, while messages still go out in their turn: let go of keys, end what the unit does for the page */
  end?(): void;
  /** the very last moment, with nothing waited for any more: what must still reach the unit goes out at once (`Keys.releaseAtOnce`). Only while
   *  the unit answers */
  last?(): void;
  /** The owner is choosing another port, and the one that is there still works: let go of keys and notes on the unit that is left. At once, in
   *  messages that need no answer (`Keys.releaseAtOnce`), since the port is changed right after. Called whether or not that unit has
   *  answered, but never for a unit that another tab holds. */
  leave?(): void;
  /** the storage key of the ports, if not the kit's own */
  remember?: string;
  /** seconds a message to the owner stays */
  saySeconds?: number;
  /** the page's own words in place of these */
  words?: {
    /** the browser is waiting for its owner to allow MIDI */
    asking?: string;
    /** the browser didn't allow MIDI */
    denied?: string;
    /** the unit can't be let go of: a job runs */
    holds?: (job: string) => string;
  };
}
const NO_MIDI = { safari: "Safari has no Web MIDI. Use Chrome or Edge on a computer, or try the demo unit.", insecure: "Web MIDI needs the page over https.", "no-webmidi": "This browser has no Web MIDI. Use Chrome or Edge on a computer, or try the demo unit." } as const;
/** Why this browser can't reach a unit over MIDI, in words, or null. */
export const noMidi = (): string | null => {
  const s = midiSupport();
  return s.ok ? null : NO_MIDI[s.reason];
};
const ASK_MS = 700;
interface Hold { why: string; powerOn: boolean }
export const TAKEN = "Another tab of this page has taken the unit over.";

export class Link {
  mode: "none" | "demo" | "unit" = "none";
  demo: DemoPort | null = null;
  ports: MidiPorts | null = null;
  session: Session | null = null;
  /** for the owner; gone after a while */
  message = "";
  /** another tab holds the unit, and this one waits */
  elsewhere = false;
  private readonly topics = new Topics<"state">();
  private offs: (() => void)[] = [];
  private ends: (() => void) | null = null;
  private letGo: (() => void) | null = null;
  private quiet: (() => void) | null = null;
  private behind: (() => void) | null = null;
  private turn = 0;
  private ending = false;
  private readonly held = new Set<Hold>();
  private readonly stays = new Set<{ why: string }>();
  /** why nothing goes out, and what ends that for the session that is there */
  private readonly hushes = new Map<{ why: string }, (() => void) | null>();
  /** nothing of the page's or the session's gets through to the port */
  private shut = false;
  private readonly id = `${Date.now()}.${Math.random()}`;
  private readonly askKey: string;
  private readonly noKey: string;

  constructor(private readonly o: LinkOptions, private readonly midi: () => Promise<MidiAccessLike> = requestMidi) {
    this.askKey = `${o.name}:wanted`;
    this.noKey = `${o.name}:wanted-no`;
    globalThis.addEventListener?.("storage", (e) => this.heard(e as StorageEvent));
  }
  on(fn: () => void) {
    return this.topics.on("state", fn);
  }
  tell() {
    this.topics.tell("state");
  }
  /** `stays`: until another message, or none, takes its place */
  say(text: string, stays = false) {
    this.message = text;
    this.quiet?.();
    this.quiet = text && !stays ? later(() => ((this.message = ""), (this.quiet = null), this.tell()), (this.o.saySeconds ?? 9) * 1000) : null;
    this.tell();
  }
  /** The unit answers. */
  get linked() {
    return this.session?.status.phase === "ready" && !this.hushed;
  }
  /** It should answer and doesn't, or no port is there: the page shows what to try. */
  get silent() {
    if (this.mode === "none" || this.linked || this.elsewhere) return false;
    if (this.hushed && this.ports?.link === "open") return false; // it isn't asked
    return this.session?.status.phase !== "checking" || (!!this.ports && this.ports.link !== "open");
  }
  /** Which unit, connected or not. */
  get words() {
    const at = this.mode === "demo" ? "Demo unit" : (this.ports?.port.name ?? "");
    if (this.mode === "none") return "Not connected";
    if (this.elsewhere) return `${at}: in use by another tab`;
    if (this.ports && this.ports.link !== "open") return this.ports.link === "unplugged" ? `${at}: unplugged` : "Choose the ports";
    if (this.hushed) return `${at}: kept quiet`;
    return this.linked ? at : this.session?.status.phase === "checking" ? `${at}, asking…` : `${at} does not answer`;
  }

  /** Why the unit can't be let go of just now: a long job runs, or the page holds it. */
  get holds(): string | null {
    return [...this.held][0]?.why ?? this.session?.busy.holds("job") ?? null;
  }
  /** Until the returned function is called: no connecting, no demo unit, no other port, no disconnecting, and no other tab gets the unit. For what
   *  the session doesn't know of, as a firmware that goes out over USB, or past the session. `powerOn`: a unit is being written to, so no part of
   *  the page may say that its power can be cut (`Trouble` keeps its causes to itself) */
  hold(why: string, { powerOn = false }: { powerOn?: boolean } = {}): () => void {
    const h: Hold = { why, powerOn };
    this.held.add(h);
    this.tell();
    return () => void (this.held.delete(h) && this.tell());
  }
  /** Until the returned function is called: a unit's power must stay on, though nothing is written to it just now (`powerOn` says so). It can be connected
   *  and let go of as always, since the way on may lead over this connection. */
  keepOn(why: string): () => void {
    const s = { why };
    this.stays.add(s);
    this.tell();
    return () => void (this.stays.delete(s) && this.tell());
  }
  /** A unit is being written to, or must stay on, in words, or null. */
  get powerOn(): string | null {
    return [...this.held].find((h) => h.powerOn)?.why ?? [...this.stays][0]?.why ?? null;
  }
  /** Why nothing is sent to the unit just now, or null. */
  get hushed(): string | null {
    return this.mode === "unit" ? ([...this.hushes.keys()][0]?.why ?? null) : null;
  }
  /** From now on a real unit hears nothing from here but what goes through `stream()`: no ping, no reading, no key, also if it is connected
   *  only later. `still`: what was on its way has ended. After `end` the unit is asked again who it is, since it may have started anew. */
  hush(why: string): { end(): void; still: Promise<void> } {
    const h = { why };
    this.hushes.set(h, null);
    const still = this.quieten();
    this.tell();
    const end = () => {
      const free = this.hushes.get(h);
      if (!this.hushes.delete(h)) return;
      if (!this.hushes.size) {
        this.shut = false;
        if (this.mode === "unit" && this.ports?.link === "open") this.session?.recheck(); // before what waits may go on
      }
      free?.();
      this.tell();
    };
    return { end, still };
  }
  private async quieten() {
    const s = this.session;
    if (!s || this.mode !== "unit") return;
    for (const [h, free] of this.hushes) if (!free) this.hushes.set(h, s.busy.begin(h.why, { all: true }));
    await s.idle();
    if (this.session === s && this.hushes.size) this.shut = true;
  }
  /** Why a firmware can't go out over this connection just now, or null. */
  get cantStream(): string | null {
    if (this.mode !== "unit" || !this.ports) return "Choose the MIDI ports of the unit first.";
    if (this.elsewhere) return "Another tab of this page is using the unit. Take it over first, or close that tab.";
    if (this.ports.link !== "open") return this.ports.link === "unplugged" ? "The MIDI port is unplugged." : "Choose the unit's input and its output first.";
    return this.ends ? null : "The page is still taking the unit. Try again in a moment.";
  }
  /** The connection as it is now, for a firmware that must arrive whole (`sendTimed`). Every message is in the log. Null: `cantStream`. */
  stream(): ReturnType<MidiPorts["stream"]> | null {
    if (this.cantStream || !this.ports) return null;
    const to = this.ports.stream();
    return { lost: () => to.lost(), send: (m) => (this.o.log.add("out", m), to.send(m)) };
  }
  /** The same with the way back, for a unit that answers what it is sent. `close` it when done. Null: `cantStream`. */
  line(): Line | null {
    const to = this.stream();
    return to && this.ports && lineOver(this.ports, to);
  }
  /** That something isn't done while `job` holds the unit, in words for the owner. */
  notNow(job: string) {
    return this.o.words?.holds?.(job) ?? `Not now: ${job}.${this.held.size ? "" : " Wait until that has ended, or stop it first."}`;
  }
  private refuse(): boolean {
    const job = this.holds;
    if (job) this.say(this.notNow(job));
    return !!job;
  }
  /** Returns whether it began: not while a long job runs on the unit that is there. */
  startDemo(unit: DemoPort): boolean {
    if (this.refuse()) return false;
    this.stop();
    unit.start?.();
    this.demo = unit;
    this.mode = "demo";
    this.wire(unit);
    return true;
  }
  /** Only on the owner's click: the browser may ask for permission. Returns whether it got as far as the ports. */
  async connect(): Promise<boolean> {
    if (this.refuse()) return false;
    const no = noMidi(), turn = ++this.turn;
    if (no) return this.say(no), false;
    let access: MidiAccessLike;
    // allowed before, it answers at once; else its question may be easy to miss, and the page would seem to do nothing
    const asking = this.o.words?.asking ?? "The browser is asking whether this page may use MIDI: look near the address, and allow it.";
    const quiet = later(() => turn === this.turn && this.say(asking, true), ASK_MS), answered = () => (quiet(), this.message === asking && this.say(""));
    try {
      access = await this.midi();
      answered();
    } catch {
      answered();
      return this.say(this.o.words?.denied ?? "The browser did not allow MIDI. Allow it for this page (the icon by the address) and try again."), false;
    }
    if (turn !== this.turn || this.refuse()) return false; // the demo was started meanwhile, or it was clicked again; or a job began
    this.stop();
    const ports = (this.ports = this.o.remember ? new MidiPorts(access, this.o.remember) : new MidiPorts(access));
    this.mode = "unit";
    // the session hears of the port before anything that `begin` adds
    this.wire(ports.port, (s) => this.offs.push(
      ports.watch((link, back, another) => {
        if (link !== "open") s.unplugged();
        if (back) s.recheck(another);
        this.tell();
      }),
    ));
    this.offs.push(ports.guard(() => {
      if (this.refuse()) return false;
      if (this.ends && ports.link === "open") this.o.leave?.();
      return true;
    }));
    const s = this.session;
    if (ports.link === "open") s?.recheck();
    else s?.unplugged();
    this.tell();
    return true;
  }
  private wire(port: Port, first: (s: Session) => void = () => undefined) {
    const seen = tap(port, (d, m) => this.o.log.add(d, m));
    this.shut = !!this.hushed;
    const s = (this.session = this.o.session({ ...seen, send: (m, at) => void (this.shut || seen.send(m, at)) }));
    void this.quieten();
    this.offs.push(s.subscribe(() => this.tell()), guardJobs(s));
    first(s);
    const begin = () => {
      if (this.session !== s || this.ends) return;
      this.elsewhere = false;
      this.ends = this.o.begin(s);
      this.tell();
    };
    // the demo is each tab's own
    if (this.mode === "demo") begin();
    else {
      const hold = () => (this.letGo = holdUnit(this.o.name, s.busy, { onHeld: begin }));
      hold();
      // another waiting tab asked for the unit: behind it in the line, though this one waited first
      this.behind = () => {
        this.letGo?.();
        this.letGo = null;
        this.offs.push(later(() => this.session === s && !this.ends && !this.letGo && hold(), 400));
      };
      const wait = later(() => {
        if (this.session === s && !this.ends) (this.elsewhere = true), this.tell();
      }, 600);
      this.offs.push(wait);
    }
    this.tell();
  }

  // ---- another tab
  /** Ask the tab that has the unit to let go. It is this tab's as soon as that one does. */
  takeOver() {
    const s = this.session, none = () => this.elsewhere && this.session === s && this.say("The other tab doesn't answer. Close it, and this one goes on by itself.");
    if (!this.elsewhere) return;
    this.say("");
    if (!keep(this.askKey, `${this.id} ${Date.now()} ${Math.random()}`)) return void none();
    keep(this.askKey, null); // the others have been told; nothing of it stays in the browser
    this.offs.push(later(() => void (this.message || none()), 3000));
  }
  private heard(e: StorageEvent) {
    if (e.key === this.askKey && e.newValue && this.mode === "unit" && this.ends) {
      const job = this.holds;
      if (job) return keep(this.noKey, `${Date.now()} ${job}`), void keep(this.noKey, null);
      void this.disconnect().then(() => this.say(TAKEN));
    } else if (e.key === this.askKey && e.newValue && !e.newValue.startsWith(this.id) && this.elsewhere) this.behind?.();
    else if (e.key === this.noKey && e.newValue && this.elsewhere) this.say(`It didn't let go: ${e.newValue.replace(/^\d+ /, "")}. Wait until that has ended.`);
  }

  // ---- the end
  /** Once, and only if something began. */
  private finish() {
    if (this.ends && !this.ending) this.o.end?.();
    this.ending = true;
  }
  stop() {
    this.turn++;
    this.finish();
    if (this.ends && this.linked) this.o.last?.();
    this.ends?.();
    this.ends = null;
    this.ending = false;
    for (const off of this.offs.splice(0)) off();
    this.session?.close();
    this.demo?.close();
    this.ports?.close();
    for (const h of this.hushes.keys()) this.hushes.set(h, null); // they go on for whatever is connected next
    this.shut = false;
    this.letGo?.(); // last: whoever waits may begin now
    this.letGo = this.session = this.demo = this.ports = this.behind = null;
    this.mode = "none";
    this.elsewhere = false;
    this.tell();
  }
  /** What is still on its way (keys let go) goes out first, for at most a second and a half. Returns whether it did: not while the page holds
   *  the unit (`hold`). */
  async disconnect(): Promise<boolean> {
    if (this.held.size) return !this.refuse();
    const s = this.session;
    this.finish();
    s?.busy.begin("disconnecting", { polls: false }); // no control and no job begins any more; it ends with the session
    if (s && this.linked) await Promise.race([s.run(async () => 0), new Promise((r) => later(() => r(0), 1500))]).catch(() => undefined);
    if (this.session === s) this.stop();
    return true;
  }
}
