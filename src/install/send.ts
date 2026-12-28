/** Sending a firmware. Two senders, for units that answer every block (`sendBlocks`, over a Wire) and for those that say nothing
 *  (`sendTimed`, a stream of messages a given time apart). The same rules hold in both:
 *
 *  - The image is checked by SHA-256 against what may be sent, on a copy, and the copy is what goes out.
 *  - Nothing is ever sent twice, skipped, or gone on with after a fault. A wrong or missing answer ends it. The way on is the
 *    device's own: usually its power taken away, update mode again, and the first block.
 *  - The outcome says what the owner must know, and never more: whether the unit may have begun to write in THIS attempt (an earlier
 *    one is the installer's to remember), and whether its power must stay on.
 *  - Waits are kept in a hidden tab too (core/timer.ts). */
import { sha256 } from "../files/bytes.js";
import { sleep } from "../core/timer.js";
import { type Wire, WireError } from "./wire.js";

export type Outcome =
  | { is: "done" }
  | {
      is: "failed";
      /** blocks the unit confirmed (or, where it says nothing, messages sent) */
      confirmed: number;
      /** the unit may have begun to erase or write */
      written: boolean;
      /** the owner stopped it */
      stopped: boolean;
      /** the unit may be rewriting its own update mode: its power must stay on */
      keepOn?: boolean;
      /** Everything went in, but a check at the end failed: what the unit holds was read back wrong, or it said no (`BlockPlan.finish`). The page then doesn't
       *  call the new firmware complete, whatever `confirmed` says. A sender of a page's own that reads back sets it too */
      unsound?: boolean;
      why: string;
    };
export interface Watch {
  /** The first message that is part of the firmware, or opens the way for it, goes out right after this: from then on the unit holds a part, until it is
   *  whole. A sender of a page's own calls it too, but not for the question who is there */
  begun?(): void;
  progress?(confirmed: number, of: number): void;
  signal?: AbortSignal | undefined;
}
const failed = (why: string, o: Partial<Extract<Outcome, { is: "failed" }>> = {}): Outcome => ({ is: "failed", confirmed: 0, written: false, stopped: false, why, ...o });
const NOT_OURS = "The page's file isn't one it knows. Nothing was sent.";

/** The image as it may be sent: a copy, checked. null: it isn't one of the `allowed`. */
async function checked(image: Uint8Array, allowed: readonly string[]): Promise<Uint8Array | null> {
  const copy = new Uint8Array(image);
  return allowed.includes(await sha256(copy)) ? copy : null;
}

/** How one kind of unit takes a firmware, block by block. Every message in it is the device's own code's. */
export interface BlockPlan {
  /** SHA-256 of the images that may be sent */
  allowed: readonly string[];
  /** Who is there and which version, asked again right before the start: null to go on, or why not. */
  ready(w: Wire): Promise<string | null>;
  /** the message that begins an update, and how long its answer may take */
  start: Uint8Array;
  startMs: number;
  blocks: number;
  /** the transfers of block n, in order; the unit answers once, after the last */
  block(image: Uint8Array, n: number): Uint8Array[];
  blockMs(n: number): number;
  /** the start message already makes the unit erase, so whatever goes wrong from there on has written */
  startWrites?: boolean;
  /** After every block was taken: what ends the update (a last message, a look for answers too many). null: it ended well, else why not. The
   *  outcome then says that all blocks were confirmed, and that they can't be trusted (`unsound`). If it throws, only that the end broke off */
  finish?(w: Wire): Promise<string | null>;
  /** null: the unit took it. Else why not, in words. `to`: the block it answers, or the start */
  refusal(answer: Uint8Array, to: number | "start"): string | null;
  silent: string;
  /** the first block that makes the unit erase or write; before it nothing has changed */
  firstWritten: number;
  /** once this block has gone out unanswered, the unit may be rewriting its update mode: its power must stay on */
  keepOnFrom?: number;
  /** ms after every answer */
  pauseMs: number;
}
export async function sendBlocks(w: Wire, given: Uint8Array, p: BlockPlan, { begun: tellBegun, progress, signal }: Watch = {}): Promise<Outcome> {
  const image = await checked(given, p.allowed);
  if (!image) return failed(NOT_OURS);
  let sent = 0, confirmed = 0, begun = false;
  const end = (why: string, stopped = false, unsound = false) => {
    const keepOn = p.keepOnFrom !== undefined && sent > p.keepOnFrom && confirmed < p.blocks;
    return failed(why, { confirmed, written: sent > p.firstWritten || (begun && !!p.startWrites), stopped, ...(keepOn ? { keepOn } : {}), ...(unsound ? { unsound } : {}) });
  };
  const answer = async (ms: number, to: number | "start") => {
    const a = await w.receive(ms);
    return a ? p.refusal(a, to) : p.silent;
  };
  const rest = () => (p.pauseMs ? sleep(p.pauseMs) : null);
  try {
    const not = await p.ready(w);
    if (not) return end(not);
    if (signal?.aborted) return end("Stopped before anything was sent.", true);
    begun = true;
    tellBegun?.();
    await w.send(p.start);
    const no = await answer(p.startMs, "start");
    if (no) return end(no);
    await rest();
    for (let n = 0; n < p.blocks; n++) {
      if (signal?.aborted) return end("Stopped.", true);
      const parts = p.block(image, n);
      sent = n + 1;
      for (const m of parts) await w.send(m);
      const why = await answer(p.blockMs(n), n);
      if (why) return end(why);
      confirmed++; // not inside the call: with nobody watching it wouldn't be counted
      progress?.(confirmed, p.blocks);
      await rest();
    }
    const ended = await p.finish?.(w);
    return ended ? end(ended, false, true) : { is: "done" };
  } catch (e) {
    if (e instanceof WireError) return end(e.message);
    throw e;
  }
}

/** How a unit that answers nothing takes a firmware: whole messages, each followed by a wait. */
export interface TimedPlan {
  allowed: readonly string[];
  messages(image: Uint8Array): Uint8Array[];
  /** ms to wait after message n: its time on the cable and what the unit needs to use it. After the last one: until the unit has
   *  surely finished writing, so that the page goes on saying that its power must stay on */
  waitMs(n: number, message: Uint8Array): number;
  /** the first message after which the unit may erase or write; Infinity: only once everything has arrived and been checked */
  firstWritten: number;
  /** the unit writes once it has the last message: if that is where it fails, its power must stay on */
  keepOnAtEnd?: boolean;
}
/** The way to the unit. Both must notice that a port has gone, also for a moment (`MidiPorts.stream`). */
export interface Stream {
  /** hands over one message, or throws */
  send(m: Uint8Array): void;
  /** why what was sent may not have arrived whole, or null */
  lost(): string | null;
}
/** "done" says that everything went out, not that the unit took it: `SendJob` keeps that open (`silent`) until the unit answers. */
export async function sendTimed(to: Stream, given: Uint8Array, p: TimedPlan, { begun: tellBegun, progress, signal, left }: Watch & { left?(ms: number): void } = {}): Promise<Outcome> {
  const image = await checked(given, p.allowed);
  if (!image) return failed(NOT_OURS);
  const all = p.messages(image), waits = all.map((m, n) => p.waitMs(n, m));
  let ms = waits.reduce((a, b) => a + b, 0), sent = 0;
  // `begun`: messages of which at least a part may have gone. The last of them may have completed the file
  const end = (why: string, begun = sent, stopped = false) => {
    const complete = begun === all.length;
    return failed(why, { confirmed: sent, written: begun > p.firstWritten || complete, stopped, ...(complete && p.keepOnAtEnd ? { keepOn: true } : {}) });
  };
  for (let n = 0; n < all.length; n++) {
    if (signal?.aborted) return end(n ? "Stopped." : "Stopped before anything was sent.", sent, true);
    const gone = to.lost();
    if (gone) return end(gone);
    if (!n) tellBegun?.();
    try {
      to.send(all[n] as Uint8Array);
    } catch (e) {
      return end((e as Error).message, n + 1);
    }
    sent = n + 1;
    progress?.(sent, all.length);
    if (waits[n]) await sleep(waits[n] ?? 0);
    left?.((ms -= waits[n] ?? 0));
    const since = to.lost();
    if (since) return end(since);
  }
  return { is: "done" };
}
