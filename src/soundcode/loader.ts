/** Puts a program of ours into a sound chip, and says what runs there now. It knows no device: the device gives the steps (its messages, its checks,
 *  what counts as right), and this holds them to the rules that every such job has:
 *
 *  - steps go in their order, each only when the one before it is right. A step that ends with a program of ours in the chip is the switch-over: put it last,
 *    or as near to the end as the device allows, so that a fault before it finds the sound of before still playing;
 *  - what a step displaces it can promise to put back (`c.undo`). On any fault, and when the owner stops the job, every promise still open is kept, in the
 *    order they were made. So promise first what would be lost for good (the unit's memory), then the chip's own sound, which a power cycle also brings back;
 *  - `runs` is what plays now: known, or honestly "unknown". From the moment a step that changes it begins until it is done, it is unknown: a lost
 *    answer doesn't mean a lost request. After a fault it stays unknown, unless the unit said more (`LoadFault`) or a promise put the sound back;
 *  - nothing is sent while another job has the unit (the device's `job` refuses), and one job runs at a time.
 *
 *      const loader = new Loader({ job: (why, fn) => session.job(why, fn), ping: (x) => x(ping.message, ping.match), tell });
 *      const out = await loader.do("loading the bells", [
 *        { words: "Sending the program", weight: 9, run: (c) => c.pieces(pieces, async (p) => { if ((await c.x(put(p), sumOf)) !== sum(p)) throw new LoadFault("A piece came back wrong."); }) },
 *        { words: "Starting it", leaves: { is: "ours", id: "bells", name: "Bells" }, run: async (c) => {
 *            c.undo({ words: "Going back to the stock sound", leaves: { is: "stock" }, run: async () => void (await c.x(stock(), done)) });
 *            await c.x(start(), done);
 *        } },
 *      ]);
 *
 *  A loader is for one connection: make a new one with each session, and what was known of the old unit goes with the old one. For a port that goes and
 *  comes back, or a unit that may have been switched off, call `forget()`, also while a job runs: the step under way then can't say any more what it left. Storing in the unit is the same kind of job, with steps that change nothing in the chip. */
import { tellAll } from "../core/port.js";
import { NoAnswer, PortBack, Refused } from "../core/session.js";

export type Runs =
  /** the page can't tell: after a connection, a break or a fault */
  | { is: "unknown" }
  /** the maker's own sound */
  | { is: "stock" }
  /** the chip answers nothing, or was left without a program */
  | { is: "nothing" }
  /** `partly`: it is in, but something is missing, in words for its owner ("the keys don't reach it yet") */
  | { is: "ours"; id: string; name: string; partly?: string };
export const UNKNOWN: Runs = { is: "unknown" }, STOCK: Runs = { is: "stock" }, NOTHING: Runs = { is: "nothing" };

/** Something that wasn't right, in words for the owner: whole sentences. */
export class LoadFault extends Error {
  /** @param runs what runs now, where the unit said it: a refusal that changed nothing gives `c.was` */
  constructor(words: string, readonly runs?: Runs) {
    super(words);
    this.name = "LoadFault";
  }
}

/** What a step works with. */
export interface Doing<X> {
  /** what the device's `job` gave: usually the session's `Exchange` */
  readonly x: X;
  /** what ran before the job */
  readonly was: Runs;
  /** how far this step is */
  told(done: number, of: number): void;
  /** Ends the step here if the owner has pressed Stop. `pieces` asks before each piece */
  check(): void;
  /** The same for code that takes a signal. What it throws then counts as stopped */
  readonly signal: AbortSignal;
  /** One after another. `send` returns when a piece is out (and checked, where the unit can), and throws when it isn't right */
  pieces<P>(list: readonly P[], send: (piece: P, i: number) => void | Promise<void>): Promise<void>;
  /** From now on this is done if anything goes wrong, also in a later step. Say it BEFORE the first message that makes it necessary. Returns what takes the
   *  promise back: when a later fault no longer needs it, or the last step has done the same by itself */
  undo(u: Undo<X>): () => void;
}
export interface Undo<X> {
  words: string;
  /** what runs once it is done; left out: it changes nothing there */
  leaves?: Runs;
  /** Here nothing can be stopped */
  run(c: Doing<X>): Promise<void>;
}
export interface Step<X> {
  /** what the owner reads meanwhile */
  words: string;
  /** its share of the time, next to the other steps' (1) */
  weight?: number;
  /** what runs once it is done; left out: it changes nothing there */
  leaves?: Runs;
  /** the owner can't stop the job from here on. From a step on that leaves a program of ours it is so anyway */
  firm?: boolean;
  run(c: Doing<X>): Promise<void>;
}
export interface Progress {
  why: string;
  words: string;
  done: number;
  of: number;
  /** 0 to 1, of the whole job. On the way back it stands still */
  share: number;
  canStop: boolean;
  /** something went wrong, or it was stopped: it is being put right */
  back: boolean;
}
export interface Outcome {
  /** "refused": another job has the unit, or the page knows a reason: nothing was sent */
  is: "done" | "stopped" | "failed" | "refused";
  /** the fault or the reason, for the owner; "" when done */
  words: string;
  error?: unknown;
  /** the step that didn't end well, counted from 0; -1: none had begun (a refusal, or a unit that didn't answer the first ping) */
  step: number;
  /** what couldn't be put back, and why: these the owner must be told */
  left: { words: string; error: unknown }[];
}
export interface LoaderOptions<X> {
  /** The unit to itself for as long as `fn` runs: `session.job`, or what the device has around it. It throws `Refused` when it can't be */
  job(why: string, fn: (x: X) => Promise<void>): Promise<unknown>;
  /** The session's own ping. After a break in the connection nothing else is taken (`PortBack`), so it goes before a promise is kept. Without it a
   *  break leaves the unit as it is. The answer must be the same unit's: ports are not changed under a job (`Link` refuses it) */
  ping?(x: X): Promise<unknown>;
  tell?(): void;
}
const sentence = (e: unknown) => (e instanceof Error ? e.message : String(e)).replace(/([^.!?])$/, "$1.");

export class Loader<X> {
  /** what runs in the chip now */
  runs: Runs = UNKNOWN;
  /** the job under way, or null */
  now: Progress | null = null;
  private was: Runs = UNKNOWN;
  /** counts what the device said by `know` and `forget`: what it says while a step runs is newer than what the step was to leave */
  private word = 0;
  private stopping = new AbortController();
  constructor(private readonly o: LoaderOptions<X>) {}

  private tell() {
    tellAll([() => this.o.tell?.()]); // a fault in the page's drawing must not break a job off
  }
  /** The device found out by itself (the unit says which program it plays), or remembers it from an earlier visit. */
  know(runs: Runs) {
    this.word++;
    this.was = this.runs = runs;
    this.tell();
  }
  /** The port went, or the unit may have been switched off. */
  forget() {
    this.know(UNKNOWN);
  }
  /** The owner's Stop. False: too late, or nothing runs. */
  stop(): boolean {
    if (!this.now?.canStop) return false;
    this.stopping.abort();
    return true;
  }

  /** Runs the steps. It never throws: what became of it is in the answer, and what runs now in `runs`. */
  async do(why: string, steps: readonly Step<X>[]): Promise<Outcome> {
    if (this.now) return { is: "refused", words: this.now.why, error: new Refused(this.now.why), step: -1, left: [] };
    const all = steps.reduce((n, s) => n + (s.weight ?? 1), 0) || 1, undos: Undo<X>[] = [], left: Outcome["left"] = [];
    let step = -1, before = 0, firm = false;
    const show = (p: Partial<Progress>) => {
      this.now = { ...(this.now as Progress), ...p };
      this.tell();
    };
    this.was = this.runs;
    const { signal } = (this.stopping = new AbortController());
    this.now = { why, words: "", done: 0, of: 0, share: 0, canStop: true, back: false };
    this.tell();
    try {
      await this.o.job(why, async (x) => {
        const now = () => this.was;
        const doing = (sig: AbortSignal): Doing<X> => {
          const told = (done: number, of: number) => show({ done, of, ...(this.now?.back ? {} : { share: (before + (of ? done / of : 0) * (steps[step]?.weight ?? 1)) / all }) });
          const check = () => sig.throwIfAborted();
          return {
            x, told, check, signal: sig,
            get was() { return now(); },
            async pieces(list, send) {
              told(0, list.length);
              for (const [i, p] of list.entries()) {
                check();
                await send(p, i);
                told(i + 1, list.length);
              }
            },
            undo(u) {
              undos.push(u);
              return () => void (undos.includes(u) && undos.splice(undos.indexOf(u), 1));
            },
          };
        };
        const c = doing(signal), back = doing(new AbortController().signal);
        try {
          for (const s of steps) {
            c.check();
            step++;
            firm ||= !!s.firm || s.leaves?.is === "ours";
            show({ words: s.words, done: 0, of: 0, share: before / all, canStop: !firm });
            const { word } = this;
            if (s.leaves) this.runs = UNKNOWN;
            await s.run(c);
            if (s.leaves && word === this.word) this.runs = s.leaves;
            before += s.weight ?? 1;
          }
        } catch (e) {
          if (e instanceof LoadFault && e.runs) this.runs = e.runs;
          show({ canStop: false, back: true });
          for (const u of undos) {
            show({ words: u.words, done: 0, of: 0 });
            const { word } = this;
            if (u.leaves) this.runs = UNKNOWN;
            try {
              await u.run(back).catch((again: unknown) => {
                if (!(again instanceof PortBack) || !this.o.ping) throw again;
                return this.o.ping(x).then(() => u.run(back));
              });
              if (u.leaves && word === this.word) this.runs = u.leaves;
            } catch (error) {
              left.push({ words: u.words, error });
            }
          }
          throw e;
        }
      });
      return { is: "done", words: "", step: steps.length - 1, left };
    } catch (error) {
      const stopped = signal.aborted && !(error instanceof LoadFault || error instanceof NoAnswer), is = stopped ? "stopped" : error instanceof Refused && step < 0 ? "refused" : "failed";
      return { is, words: stopped ? "Stopped." : is === "refused" ? (error as Refused).why : sentence(error), error, step, left };
    } finally {
      this.now = null;
      this.tell();
    }
  }
}
