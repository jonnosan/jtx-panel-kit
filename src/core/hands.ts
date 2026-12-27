/** What a hand on the page has just set, until the unit says so itself. Without this a knob that is being turned jumps back: the reading that
 *  arrives next was made before the unit got the value. A value stays the hand's until a reading that BEGAN after it had gone out.
 *
 *      hands.set("tone", 64); pacer.idle().then(() => hands.sent("tone"));   // or after the session's `run`
 *      const n = hands.reading(); const state = await read(x); hands.read(n);   // the poller
 *      const shown = hands.get("tone") ?? state.tone; */
export class Hands<K> {
  private readonly held = new Map<K, { v: number; from: number }>();
  private readings = 0;
  set(key: K, v: number) {
    this.held.set(key, { v, from: Infinity });
  }
  /** It has gone out. If another value came after it, that one's own `sent` will say so. */
  sent(key: K, v?: number) {
    const h = this.held.get(key);
    if (h && (v === undefined || h.v === v)) h.from = this.readings;
  }
  get(key: K): number | undefined {
    return this.held.get(key)?.v;
  }
  /** A reading begins now. */
  reading(): number {
    return ++this.readings;
  }
  /** It has arrived. Returns whether something is the unit's again. */
  read(n: number): boolean {
    let freed = false;
    for (const [k, h] of this.held) if (n > h.from) freed = this.held.delete(k) || freed;
    return freed;
  }
  /** It wasn't sent after all (or, with nothing named, the unit went): what the unit says counts. */
  drop(key?: K) {
    if (key === undefined) this.held.clear();
    else this.held.delete(key);
  }
}
