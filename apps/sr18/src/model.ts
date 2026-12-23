/** The page's one source of truth: which unit, does it answer, what its screen says, which keys are held. */
import { useEffect, useReducer } from "preact/hooks";
import { guardJobs, holdUnit } from "../../../src/core/guards.js";
import { Keys } from "../../../src/core/keys.js";
import { Log } from "../../../src/core/log.js";
import { MidiPorts, midiSupport, requestMidi, type Side } from "../../../src/core/midi.js";
import { Poller } from "../../../src/core/poller.js";
import { tap, type Port } from "../../../src/core/port.js";
import { Session } from "../../../src/core/session.js";
import { RULES, TIMEOUT_MS, Writer, keyName, ping, readRunning, readScreen, type PingInfo } from "./device.js";
import { describer } from "./meaning.js";
import { DemoUnit } from "./unit.js";

export const VERSION = "kit panel 1, 23 Dec 2026";
export const LOCK = "sr18-unit";
type Topic = "state" | "screen";
const REMEMBER = "sr18-ports";

function remembered(): Partial<Record<Side, string>> {
  try {
    return JSON.parse(localStorage.getItem(REMEMBER) ?? "{}") as Partial<Record<Side, string>>;
  } catch {
    return {};
  }
}

export class Model {
  mode: "none" | "demo" | "unit" = "none";
  unit: DemoUnit | null = null;
  ports: MidiPorts | null = null;
  session: Session | null = null;
  keys: Keys | null = null;
  writer = new Writer();
  log = new Log(describer(), 2048);
  screen = "";
  running = false;
  /** the screen was read since the unit last answered */
  fresh = false;
  firmware: PingInfo | null = null;
  message = "";
  private poller: Poller | null = null;
  private offs: (() => void)[] = [];
  private endPlaying: (() => void) | null = null;
  private ears: Record<Topic, Set<() => void>> = { state: new Set(), screen: new Set() };

  on(t: Topic, fn: () => void) {
    this.ears[t].add(fn);
    return () => void this.ears[t].delete(fn);
  }
  tell(t: Topic = "state") {
    for (const e of [...this.ears[t]]) e();
  }
  get linked() {
    return this.session?.status.phase === "ready";
  }

  startDemo() {
    this.stop();
    const u = new DemoUnit();
    u.start();
    this.unit = u;
    this.mode = "demo";
    this.offs.push(u.onChange(() => this.tell()));
    this.link(u);
  }
  /** Only on the owner's click: the browser may ask for MIDI permission. */
  async connect(): Promise<void> {
    const ok = midiSupport();
    if (!ok.ok) {
      this.message = ok.reason === "safari" ? "Safari has no Web MIDI. Use Chrome or Edge, or try the demo unit." : ok.reason === "insecure" ? "Web MIDI needs the page over https." : "This browser has no Web MIDI. Use Chrome or Edge, or try the demo unit.";
      return this.tell();
    }
    let access;
    try {
      access = await requestMidi();
    } catch {
      this.message = "The browser did not allow MIDI. Allow it for this page (the lock or settings icon by the address) and try again.";
      return this.tell();
    }
    this.stop();
    const ports = new MidiPorts(access, remembered());
    this.ports = ports;
    this.mode = "unit";
    this.link(ports.port);
    const s = this.session;
    this.offs.push(
      ports.watch((link, back) => {
        if (link === "unplugged" || link === "failed" || link === "none") s?.unplugged();
        if (back) s?.recheck();
        this.tell();
      }),
    );
    if (ports.link === "open") s?.recheck();
    else s?.unplugged();
    this.tell();
  }
  /** The owner chose a port: remembered by name for next time (Q11). */
  rememberPort(side: Side, name: string | null) {
    try {
      const r = remembered();
      if (name) r[side] = name;
      else delete r[side];
      localStorage.setItem(REMEMBER, JSON.stringify(r));
    } catch {
      /* no storage: chosen again next time */
    }
  }

  private link(port: Port) {
    const s = new Session(
      tap(port, (d, m) => this.log.add(d, m)),
      { message: ping.message, match: (m) => { const r = ping.match(m); if (r) this.firmware = r; return r; } },
      TIMEOUT_MS,
      undefined,
      { refused: RULES.refused },
    );
    this.session = s;
    this.writer = new Writer();
    const w = this.writer;
    this.keys = new Keys(s, { down: (x, c) => w.key(x, c, true), up: (x, c) => w.key(x, c, false), upAtOnce: (c) => w.upAtOnce(s.port, c), name: keyName }, RULES);
    this.offs.push(this.keys.subscribe(() => this.tell()));
    this.offs.push(
      s.subscribe((now) => {
        if (now.phase !== "ready") {
          this.writer.loaded = null; // switched off and on? read it back before calling it
          if (this.fresh) (this.fresh = false), this.tell("screen");
          this.playing(false);
        }
        this.tell();
      }),
    );
    this.poller = new Poller(
      s,
      [{ every: 1, job: async (x) => {
        const text = await readScreen(x);
        const run = await readRunning(x);
        const changed = text !== this.screen || run !== this.running || !this.fresh;
        this.screen = text;
        this.running = run;
        this.fresh = true;
        this.playing(run);
        if (changed) this.tell("screen");
      } }],
      { gapMs: 60, retryMs: 1000, paused: () => document.hidden || (!!this.ports && this.ports.link !== "open") },
    );
    this.offs.push(holdUnit(LOCK, s.busy), guardJobs(s));
    this.tell();
  }
  /** While it plays the page says so; nothing is held back by it (STOP must go), but no long job starts. */
  private playing(on: boolean) {
    if (on && !this.endPlaying) this.endPlaying = this.session?.busy.begin("the unit is playing", { controls: false, polls: false }) ?? null;
    if (!on && this.endPlaying) (this.endPlaying(), (this.endPlaying = null));
  }

  stop() {
    this.keys?.releaseAll();
    this.keys?.dispose();
    this.poller?.stop();
    this.endPlaying?.();
    this.endPlaying = null;
    for (const off of this.offs.splice(0)) off();
    this.session?.close();
    this.unit?.close();
    this.ports?.close();
    this.unit = this.session = this.poller = this.keys = this.ports = null;
    this.mode = "none";
    this.screen = "";
    this.running = this.fresh = false;
    this.firmware = null;
    this.tell("screen");
    this.tell();
  }
  /** Disconnect: held keys let go first (their ups go out), then the session closes. */
  async disconnect() {
    const s = this.session;
    if (s && this.linked && this.keys) {
      this.keys.releaseAll();
      await Promise.race([s.run(async () => 0), new Promise((r) => setTimeout(r, 1500))]).catch(() => undefined);
    }
    this.stop();
  }
  /** The tab is closing: every held key let go at once. */
  leaving() {
    if (this.linked) this.keys?.releaseAtOnce();
    this.stop();
  }
  say(text: string) {
    this.message = text;
    this.tell();
    setTimeout(() => this.message === text && ((this.message = ""), this.tell()), 6000);
  }
}

/** Draw again when that part of the model changes. */
export function useModel(m: Model, t: Topic = "state") {
  const [, again] = useReducer((n: number) => n + 1, 0);
  useEffect(() => m.on(t, () => again(0)), [m, t]);
}
