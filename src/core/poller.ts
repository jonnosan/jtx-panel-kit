/** Reads the unit over and over when nothing else wants it. One read at a time, a gap between them, slower after a missed
 *  answer (never off), and none while `paused` says so (a hidden tab) or while the session's busy holds polling. */
import type { Exchange, Session } from "./session.js";
import { sleep } from "./timer.js";

export interface Read {
  /** 1 = every round, 3 = every third */
  every: number;
  job: (x: Exchange) => Promise<unknown>;
}
export class Poller {
  private on = true;
  private stopNow = new AbortController();
  constructor(session: Session, reads: Read[], o: { gapMs: number; retryMs: number; paused: () => boolean }) {
    void (async () => {
      for (let n = 0; this.on; n++) {
        let gap = o.gapMs;
        const phase = session.status.phase;
        if (phase === "closed") break;
        if (!o.paused() && !session.busy.holds("polls")) {
          for (const r of reads) {
            if (n % r.every || !this.on) continue;
            try {
              await session.run(r.job, { low: true });
            } catch {
              gap = o.retryMs;
              break;
            }
          }
        }
        await sleep(gap, this.stopNow.signal).catch(() => undefined);
      }
    })();
  }
  stop() {
    this.on = false;
    this.stopNow.abort();
  }
}
