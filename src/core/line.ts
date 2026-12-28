/** The page's own MIDI connection for a job that sends and hears answers past the session (a firmware in blocks, each of them answered), as it is now:
 *  `MidiPorts.stream`, with the way back. `Link.line()` makes one, with every message in the log. Meanwhile nothing else may use the connection: `link.hush`,
 *  which install/installer does by itself for a route with `midi`. For `sendBlocks`: `lineWire` (install/wire). */
import type { MidiPorts } from "./midi.js";
import { later } from "./timer.js";

export interface Line {
  /** hands over one message, or throws: the port has gone. It has not gone over the cable yet then: 0.32 ms a byte over DIN */
  send(m: Uint8Array): void;
  /** why what was sent, or its answer, may not have arrived, or null. It stays so, also if the port comes back */
  lost(): string | null;
  /** The next message, whatever it is, and when it came by the browser's word (`performance.now()`), not when a busy page got round to it: the time tells an answer to this from one that is late. Null: none within
   *  `ms`. Rejects as soon as the port has gone, also if something had come before. One at a time */
  receive(ms: number): Promise<{ at: number; m: Uint8Array } | null>;
  /** what has come and wasn't read is thrown away */
  drain(): void;
  close(): void;
}
/** messages kept that nobody reads: more than any answer needs */
const MOST = 4096;

export function lineOver(ports: MidiPorts, to: Pick<Line, "send" | "lost"> = ports.stream()): Line {
  const q: { at: number; m: Uint8Array }[] = [];
  let wake: (() => void) | null = null;
  const offs = [
    ports.port.listen((m) => {
      q.push({ at: ports.cameAt, m });
      if (q.length > MOST) q.shift();
      wake?.();
    }),
    ports.watch(() => wake?.()),
  ];
  const whole = () => {
    const why = to.lost();
    if (why) throw new Error(why);
  };
  return {
    send: (m) => to.send(m),
    lost: () => to.lost(),
    async receive(ms) {
      whole();
      if (!q.length && ms > 0)
        await new Promise<void>((ok) => {
          const done = () => (cancel(), (wake = null), ok()), cancel = later(done, ms);
          wake = done;
        });
      whole();
      return q.shift() ?? null;
    },
    drain: () => void (q.length = 0),
    close: () => {
      for (const off of offs.splice(0)) off();
      q.length = 0;
      wake?.();
    },
  };
}
