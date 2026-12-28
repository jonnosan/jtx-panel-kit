/** The browser's Web MIDI as a Port, and the owner's choice of ports. Rules, each from a fault met on a real page:
 *
 *  - Input and output are chosen apart: many interfaces name their two sides differently.
 *  - Nothing is chosen for the owner: no first port by default. A port chosen before is found again by its name (ids change
 *    between sessions), and only when exactly one port has that name; also when it turns up after connecting, as a unit does
 *    that is switched on later.
 *  - The page never changes port by itself. When the chosen port goes, the link says "unplugged" and sends nothing; when the
 *    same port comes back (the same id, or the one port with its name that wasn't there while the chosen one was) it is taken
 *    again and the link says "back", so the session checks with a ping before anything else (`Session.recheck`). Another port
 *    appearing changes nothing. Where two had the name, only the same id is taken again: else the owner chooses.
 *  - A port that won't open is "failed": on Windows most interfaces serve one program at a time, so another may have it.
 *  - Incoming bytes go through the reassembler (port.ts): real-time bytes out, a SysEx in pieces joined.
 *  - `send(message, at)` passes the time on to the browser, which sends it then.
 *
 *  The types below are the part of Web MIDI this file uses, so tests can drive it without a browser. */
import { MidiReassembler, type Port, tellAll } from "./port.js";

export interface MidiPortLike {
  readonly id: string;
  readonly name: string | null;
  readonly state: string;
  open?(): Promise<unknown>;
  /** "open" once somebody has opened it */
  readonly connection?: string;
}
/** `timeStamp`: when it came, on the `performance.now()` clock */
export interface MidiMessageLike {
  readonly data: Uint8Array | null;
  readonly timeStamp?: number;
}
export interface MidiInputLike extends MidiPortLike {
  addEventListener(type: "midimessage", fn: (e: MidiMessageLike) => void): void;
  removeEventListener(type: "midimessage", fn: (e: MidiMessageLike) => void): void;
}
export interface MidiOutputLike extends MidiPortLike {
  send(data: number[] | Uint8Array, timestamp?: number): void;
}
interface PortMap<P> {
  forEach(fn: (p: P) => void): void;
  get(id: string): P | undefined;
}
export interface MidiAccessLike {
  readonly inputs: PortMap<MidiInputLike>;
  readonly outputs: PortMap<MidiOutputLike>;
  addEventListener(type: "statechange", fn: (e: unknown) => void): void;
  removeEventListener(type: "statechange", fn: (e: unknown) => void): void;
}

export type MidiSupport = { ok: true } | { ok: false; reason: "no-webmidi" | "safari" | "insecure" };
/** Can this browser do Web MIDI with SysEx at all? Safari has none; Firefox asks for a site permission. */
export function midiSupport(nav: { userAgent?: string; requestMIDIAccess?: unknown } = navigator, secure = globalThis.isSecureContext): MidiSupport {
  const ua = nav.userAgent ?? "";
  const safari = /Safari\//.test(ua) && !/(Chrome|Chromium|Edg|OPR|Firefox|FxiOS|CriOS)\//.test(ua);
  if (typeof nav.requestMIDIAccess !== "function") return { ok: false, reason: safari ? "safari" : "no-webmidi" };
  if (safari) return { ok: false, reason: "safari" };
  if (secure === false) return { ok: false, reason: "insecure" };
  return { ok: true };
}
/** Ask the browser for MIDI with SysEx. Only ever on the owner's click: it may ask for permission. */
export const requestMidi = (nav: Navigator = navigator) => nav.requestMIDIAccess({ sysex: true }) as unknown as Promise<MidiAccessLike>;

export interface Choice {
  id: string;
  name: string;
}
export type Link = "none" | "open" | "unplugged" | "failed";
export type Side = "input" | "output";

function list<P extends MidiPortLike>(m: PortMap<P>): Choice[] {
  const out: Choice[] = [];
  m.forEach((p) => p.state !== "disconnected" && out.push({ id: p.id, name: p.name ?? p.id }));
  return out;
}
/** The port to stay on: the chosen id if it is there, else the one port with exactly the chosen name, else none. Never another:
 *  with a `twin` (two ports had that name at once) a name says nothing. */
export function samePort(ports: Choice[], chosen: Choice | null, twin = false): Choice | null {
  if (!chosen) return null;
  const byId = ports.find((p) => p.id === chosen.id);
  if (byId || twin) return byId ?? null;
  const named = ports.filter((p) => p.name === chosen.name);
  return named.length === 1 ? (named[0] as Choice) : null;
}

/** One key per page address, so that two pages on one site don't share a choice. */
const portsKey = () => `midi-ports:${globalThis.location?.pathname ?? ""}`;
function readPorts(key: string | null): Partial<Record<Side, string>> {
  const out: Partial<Record<Side, string>> = {};
  if (key === null) return out;
  try {
    const kept = JSON.parse(globalThis.localStorage?.getItem(key) ?? "{}") as Record<string, unknown> | null;
    for (const side of ["input", "output"] as const) {
      const name = kept?.[side];
      if (typeof name === "string" && name) out[side] = name;
    }
  } catch {
    /* no storage, or not ours: chosen by hand */
  }
  return out;
}
function keepPorts(key: string | null, side: Side, name: string | null) {
  if (key === null) return;
  try {
    const { [side]: _, ...rest } = readPorts(key);
    globalThis.localStorage?.setItem(key, JSON.stringify(name ? { ...rest, [side]: name } : rest));
  } catch {
    /* no storage: chosen again next time */
  }
}

/** The owner's choice of ports, and one Port over it that stays the same object while ports come and go. */
export class MidiPorts {
  chosen: Record<Side, Choice | null> = { input: null, output: null };
  link: Link = "none";
  /** why the link is "failed", in words */
  problem = "";
  /** messages not sent because no port was there */
  unsent = 0;
  /** the last choice was refused (`guard`): the ports are what they were */
  refused = false;
  readonly port: Port;
  private readonly key: string | null;
  private input: MidiInputLike | null = null;
  private output: MidiOutputLike | null = null;
  private ears = new Set<(m: Uint8Array) => void>();
  private watchers = new Set<(link: Link, back: boolean, another: boolean) => void>();
  private listWatchers = new Set<() => void>();
  private guards = new Set<(side: Side, id: string | null) => boolean | void>();
  /** a remembered name whose port isn't there yet */
  private wanted: Record<Side, string | null> = { input: null, output: null };
  /** another port had the chosen one's name while both were there */
  private twin: Record<Side, boolean> = { input: false, output: false };
  /** the choice `follow` is working on: a port that opens late must not undo a later choice */
  private turn = 0;
  /** the owner chose another port than the one that was there, and the link isn't open on it yet */
  private anew = false;
  /** counts every change of the link */
  private epoch = 0;
  private readonly re = new MidiReassembler((m) => tellAll(this.ears, m));
  /** For who listens, while it is told of a message: when that came, by the browser's word (`performance.now()`). A busy page may get round to it much later.
   *  Now, if the browser gives no time that can be right */
  cameAt = 0;
  private readonly onMessage = (e: MidiMessageLike) => {
    const now = performance.now(), t = e.timeStamp ?? 0;
    this.cameAt = t > 0 && t <= now ? t : now;
    if (e.data) this.re.push(e.data);
  };
  private readonly onState = () => {
    this.adopt();
    void this.follow();
    tellAll(this.listWatchers);
  };

  /** The owner's choice is remembered in this browser without the app doing anything: names only (Q11), used next time where
   *  exactly one port has the name.
   *  @param remember the storage key, if the page's own address won't do; null: remember nothing; names: the app
   *  keeps them itself, as pages did before this. Privacy must mention what is kept */
  constructor(private readonly access: MidiAccessLike, remember: string | null | Partial<Record<Side, string>> = portsKey()) {
    this.key = typeof remember === "string" ? remember : null;
    const remembered = typeof remember === "object" && remember ? remember : readPorts(this.key);
    access.addEventListener("statechange", this.onState);
    for (const side of ["input", "output"] as const) {
      const name = remembered[side];
      if (name) this.wanted[side] = name;
    }
    this.adopt();
    const self = this;
    this.port = {
      get name() {
        const i = self.chosen.input?.name, o = self.chosen.output?.name;
        return i && o && i !== o ? `${i} / ${o}` : (i ?? o ?? "no port");
      },
      send: (m, at) => {
        if (this.link !== "open" || !this.output) return void this.unsent++;
        this.output.send(m, at);
      },
      listen: (fn) => (this.ears.add(fn), () => void this.ears.delete(fn)),
      close: () => this.close(),
    };
    void this.follow();
  }

  ports(side: Side): Choice[] {
    return side === "input" ? list(this.access.inputs) : list(this.access.outputs);
  }
  /** The remembered name still waited for, or null. */
  waitingFor(side: Side): string | null {
    return this.wanted[side];
  }
  /** Take a remembered port once it is there. Two of that name: the page can't know which, so the owner chooses, also if one of
   *  them goes later. */
  private adopt() {
    for (const side of ["input", "output"] as const) {
      const name = this.wanted[side];
      if (!name) continue;
      const named = this.ports(side).filter((p) => p.name === name);
      if (!named.length) continue;
      this.wanted[side] = null;
      if (named.length === 1) this.chosen[side] = named[0] as Choice;
    }
  }
  /** Asked before the owner's choice changes a port, while the old one is still there: false refuses it, and tells the owner why.
   *  Else it is the moment to let go of keys and notes on the unit that is left. It must send at once (`Keys.releaseAtOnce`,
   *  `port.send`): nothing is waited for. `Link` has one already (its `leave`). */
  guard(fn: (side: Side, id: string | null) => boolean | void) {
    this.guards.add(fn);
    return () => void this.guards.delete(fn);
  }
  /** The owner's own choice; nothing else ever changes it. null: none. A `guard` may refuse it (`refused`). */
  choose(side: Side, id: string | null): Promise<void> {
    this.refused = [...this.guards].some((g) => g(side, id) === false);
    if (this.refused) return Promise.resolve();
    if (id !== this.chosen[side]?.id) this.anew = true;
    this.chosen[side] = id === null ? null : (this.ports(side).find((p) => p.id === id) ?? null);
    this.wanted[side] = null;
    this.twin[side] = false;
    this.problem = "";
    keepPorts(this.key, side, this.chosen[side]?.name ?? null);
    return this.follow(true);
  }
  /** Told on every change of the link; `back` when the same port has returned or the owner chose another, so the unit must
   *  be asked again before anything is sent. `another`: it is the owner's new choice, so another unit may be there:
   *  `session.recheck(another)` */
  watch(fn: (link: Link, back: boolean, another: boolean) => void) {
    this.watchers.add(fn);
    return () => void this.watchers.delete(fn);
  }

  /** Told whenever a port of any kind comes or goes: for a list on the page. */
  watchList(fn: () => void) {
    this.listWatchers.add(fn);
    return () => void this.listWatchers.delete(fn);
  }

  private find(side: Side): Choice | null {
    const ports = this.ports(side), chosen = this.chosen[side];
    if (chosen && ports.some((p) => p.id === chosen.id) && ports.some((p) => p.id !== chosen.id && p.name === chosen.name)) this.twin[side] = true;
    return samePort(ports, chosen, this.twin[side]);
  }
  /** Take the chosen ports where they are now. */
  private async follow(chose = false) {
    const was = this.link, turn = ++this.turn;
    const i = this.find("input");
    const o = this.find("output");
    if (!this.chosen.input || !this.chosen.output) return this.attach(null, null, "none", chose);
    if (!i || !o) return this.attach(null, null, "unplugged", chose);
    const input = this.access.inputs.get(i.id) ?? null, output = this.access.outputs.get(o.id) ?? null;
    if (!input || !output) return this.attach(null, null, "unplugged", chose);
    if (!chose && was === "open" && input.id === this.input?.id && output.id === this.output?.id) return;
    try {
      // only what isn't open: in Firefox open() on an open port never answers, and opening raises the change that leads here again
      await Promise.all([input, output].map((p) => (p.connection === "open" ? undefined : p.open?.())));
    } catch {
      if (turn !== this.turn) return;
      this.problem = "The port would not open. Another program may be using it: close it and choose the port again.";
      return this.attach(null, null, "failed", chose);
    }
    if (turn !== this.turn) return;
    this.chosen = { input: i, output: o }; // the same port with a new id
    this.attach(input, output, "open", true); // opened from another state, or another port: ask the unit again
  }
  private attach(input: MidiInputLike | null, output: MidiOutputLike | null, link: Link, back: boolean) {
    if (input?.id !== this.input?.id) {
      this.input?.removeEventListener("midimessage", this.onMessage);
      this.re.reset();
      input?.addEventListener("midimessage", this.onMessage);
      this.input = input;
    }
    this.output = output;
    const changed = link !== this.link || (back && link === "open");
    this.link = link;
    if (changed) this.epoch++;
    const another = this.anew && link === "open";
    if (another) this.anew = false;
    if (changed) tellAll(this.watchers, link, back && link === "open", another);
  }
  /** The port as it is now, for a stream that must arrive whole: `lost` says why it no longer is this one connection (unplugged, also
   *  if it came back, or chosen anew), and `send` throws then. The ordinary `port` only counts what it couldn't send. */
  stream(): { send(m: Uint8Array): void; lost(): string | null } {
    const epoch = this.epoch;
    const lost = () => (this.link !== "open" || !this.output ? "The MIDI port has gone." : epoch !== this.epoch ? "The MIDI port went away for a moment." : null);
    return {
      lost,
      send: (m) => {
        const why = lost();
        if (why) throw new Error(why);
        this.output?.send(m);
      },
    };
  }
  /** What the reassembler dropped and took out, for the log's notes. */
  get counts() {
    return { dropped: this.re.dropped, realtime: this.re.realtime };
  }
  close() {
    this.access.removeEventListener("statechange", this.onState);
    this.attach(null, null, "none", false);
    this.watchers.clear();
    this.listWatchers.clear();
    this.guards.clear();
  }
}
