/** Notes that the page holds down. Each is let go of when its key is, on `letGo` (Notes off, disconnecting, the window losing the focus) and when
 *  the tab closes: a note-off needs no answer, so it goes out at once, past the session's queue. */
export class HeldNotes {
  private readonly held = new Map<number, number>();
  /** @param send to the unit; @param channel 1 to 16, asked at each note: a note ends on the channel it began on; @param tell draw again */
  constructor(private readonly send: (m: Uint8Array) => void, private readonly channel: () => number, private readonly tell: () => void = () => undefined) {}
  has(n: number) {
    return this.held.has(n);
  }
  get any() {
    return this.held.size > 0;
  }
  down(n: number, velocity = 100) {
    if (this.held.has(n)) return;
    const ch = this.channel();
    this.held.set(n, ch);
    this.send(Uint8Array.of(0x90 | (ch - 1), n, velocity));
    this.tell();
  }
  up(n: number) {
    const ch = this.held.get(n);
    if (ch === undefined) return;
    this.held.delete(n);
    this.send(Uint8Array.of(0x80 | (ch - 1), n, 0));
    this.tell();
  }
  letGo() {
    for (const n of [...this.held.keys()]) this.up(n);
  }
}
