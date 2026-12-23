/** Reads the unit over and over when nothing else wants it. One read at a time, a gap between them, slower after a missed
 *  answer (never off), and none while `paused` says so (a hidden tab). */
import type { Exchange, Session } from "./session.js";

export interface Read {
  /** 1 = every round, 3 = every third */
  every: number;
  job: (x: Exchange) => Promise<unknown>;
}

export class Poller {
  private on = true;
  constructor(session: Session, reads: Read[], o: { gapMs: number; retryMs: number; paused: () => boolean }) {
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    void (async () => {
      for (let n = 0; this.on; n++) {
        let gap = o.gapMs;
        if (!o.paused() && !session.status.busy) {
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
        await wait(gap);
      }
    })();
  }
  stop() {
    this.on = false;
  }
}
