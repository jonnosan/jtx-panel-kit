/** One whole MIDI message out, one whole message in. The real Web MIDI port (`midi.ts`), a simulated unit and a test script
 *  all fit. `Inbox` adds a timed receive and a drain on top of `listen`, for code that reads replies one at a time. */
import { later } from "./timer.js";

export interface Port {
  readonly name: string;
  /** @param at when to send, on the `performance.now()` clock; a port that can't schedule sends at once */
  send(message: Uint8Array, at?: number): void;
  /** Returns a function that stops listening. */
  listen(fn: (message: Uint8Array) => void): () => void;
  close(): void;
}

/** Call every listener, also when one of them throws: its error is reported as uncaught, the others still hear. */
export function tellAll<A extends unknown[]>(ears: Iterable<(...a: A) => void>, ...a: A) {
  for (const e of [...ears]) {
    try {
      e(...a);
    } catch (error) {
      queueMicrotask(() => {
        throw error;
      });
    }
  }
}

export type Direction = "out" | "in";

/** A Port that lets a log see everything that passes, in both directions. */
export function tap(port: Port, see: (dir: Direction, message: Uint8Array) => void): Port {
  const stop = port.listen((m) => see("in", m));
  return {
    name: port.name,
    send(m, at) {
      see("out", m);
      port.send(m, at);
    },
    listen: (fn) => port.listen(fn),
    close() {
      stop();
      port.close();
    },
  };
}

const dataBytes = (status: number) =>
  status < 0xc0 ? 2 : status < 0xe0 ? 1 : status < 0xf0 ? 2 : status === 0xf1 || status === 0xf3 ? 1 : status === 0xf2 ? 2 : 0;

/** Turns bytes, in whatever pieces the browser delivers them, into whole messages. A SysEx comes out with its F0 and F7, joined
 *  from as many pieces as it took; channel messages whole, running status expanded. Real-time bytes (F8 to FF) are taken out
 *  wherever they are, also inside a SysEx, and counted. Bytes before a status byte, a SysEx cut short by another status byte,
 *  a lone F7 and a SysEx over `maxSysex` are dropped and counted. */
export class MidiReassembler {
  dropped = 0;
  realtime = 0;
  private sysex: number[] | null = null;
  private msg: number[] | null = null;
  private need = 0;
  private running = 0;
  constructor(private readonly emit: (m: Uint8Array) => void, private readonly maxSysex = 1 << 20) {}

  push(data: ArrayLike<number>) {
    for (let i = 0; i < data.length; i++) this.byte((data[i] ?? 0) & 0xff);
  }
  reset() {
    this.abandon();
    this.running = 0;
  }
  private byte(b: number): void {
    if (b >= 0xf8) return void this.realtime++;
    if (b === 0xf0) {
      this.abandon();
      this.sysex = [0xf0];
      this.running = 0;
      return;
    }
    if (b === 0xf7) {
      if (!this.sysex) return (this.abandon(), void this.dropped++);
      this.sysex.push(0xf7);
      const m = Uint8Array.from(this.sysex);
      this.sysex = null;
      return this.emit(m);
    }
    if (b >= 0x80) {
      this.abandon();
      this.running = b < 0xf0 ? b : 0;
      return this.start(b);
    }
    if (this.sysex) {
      if (this.sysex.length >= this.maxSysex) {
        this.dropped += this.sysex.length + 1;
        this.sysex = null;
      } else this.sysex.push(b);
      return;
    }
    if (this.msg) {
      this.msg.push(b);
      if (--this.need === 0) this.finish();
      return;
    }
    if (this.running) {
      this.start(this.running);
      return this.byte(b);
    }
    this.dropped++;
  }
  private start(status: number) {
    this.msg = [status];
    this.need = dataBytes(status);
    if (this.need === 0) this.finish();
  }
  private finish() {
    const m = Uint8Array.from(this.msg ?? []);
    this.msg = null;
    this.emit(m);
  }
  private abandon() {
    this.dropped += (this.sysex?.length ?? 0) + (this.msg?.length ?? 0);
    this.sysex = this.msg = null;
  }
}

/** Whole messages from a port, queued, read one at a time with a time-out. `drain` throws away what has not been read. */
export class Inbox {
  private q: Uint8Array[] = [];
  private wake: (() => void) | null = null;
  private readonly stop: () => void;
  constructor(port: Port, private readonly most = 4096) {
    this.stop = port.listen((m) => {
      this.q.push(m);
      if (this.q.length > this.most) this.q.shift();
      const w = this.wake;
      this.wake = null;
      w?.();
    });
  }
  /** The next message, or null if none comes within `ms`. Rejects if `signal` aborts. */
  async recv(ms: number, signal?: AbortSignal): Promise<Uint8Array | null> {
    if (signal?.aborted) throw signal.reason;
    const now = this.q.shift();
    if (now || ms <= 0) return now ?? null;
    await new Promise<void>((ok, no) => {
      const done = () => (clean(), ok());
      const abort = () => (clean(), no(signal?.reason));
      const clean = () => {
        cancel();
        signal?.removeEventListener("abort", abort);
        if (this.wake === done) this.wake = null;
      };
      const cancel = later(done, ms);
      this.wake = done;
      signal?.addEventListener("abort", abort, { once: true });
    });
    return this.q.shift() ?? null;
  }
  drain() {
    this.q.length = 0;
  }
  get waiting() {
    return this.q.length;
  }
  close() {
    this.stop();
    this.drain();
  }
}
