/** Who is told what: a page's model names its topics, so that lights that change many times a second redraw only themselves. A listener
 *  that throws stops nobody (port.ts, `tellAll`). */
import { tellAll } from "./port.js";

export class Topics<T extends string> {
  private readonly ears = new Map<T, Set<() => void>>();
  on(t: T, fn: () => void): () => void {
    const s = this.ears.get(t) ?? new Set();
    this.ears.set(t, s.add(fn));
    return () => void s.delete(fn);
  }
  tell(t: T) {
    tellAll(this.ears.get(t) ?? []);
  }
}
