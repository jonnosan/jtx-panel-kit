/** The picture of a unit's pixel screen: one shade number (an index into the panel's palette) for each pixel. What reads the unit
 *  puts areas in, whole or in pieces; the panel draws only the bands of rows that changed. Any size, up to 256 shades. */

export interface Area {
  x: number;
  y: number;
  w: number;
  h: number;
}
/** A stretch of `n` pixels of one shade in a row. */
export interface Run {
  x: number;
  y: number;
  n: number;
}
/** rows in a band, the least that is drawn again */
export const BAND = 8;

export class Pixels {
  /** row by row, one byte a pixel */
  readonly data: Uint8Array;
  private stamps: number[];
  private ears = new Set<(changed: Area) => void>();

  constructor(readonly width: number, readonly height: number) {
    if (!(width > 0 && height > 0 && Number.isInteger(width) && Number.isInteger(height))) throw new RangeError(`a screen of ${width} x ${height}`);
    this.data = new Uint8Array(width * height);
    this.stamps = Array.from({ length: Math.ceil(height / BAND) }, () => 0);
  }
  get bands() {
    return this.stamps.length;
  }
  /** Goes up each time a band's pixels change. */
  stamp(band: number) {
    return this.stamps[band] ?? 0;
  }
  /** Puts `shades` (row by row, `a.w * a.h` of them) at an area. Returns the smallest area that really changed, or null; the
   *  listeners hear of nothing else. */
  put(a: Area, shades: ArrayLike<number>): Area | null {
    if (![a.x, a.y, a.w, a.h].every((n) => Number.isInteger(n) && n >= 0) || a.x + a.w > this.width || a.y + a.h > this.height) throw new RangeError(`area ${a.x},${a.y} ${a.w}x${a.h} is outside the screen`);
    if (shades.length !== a.w * a.h) throw new RangeError(`${shades.length} pixels for an area of ${a.w}x${a.h}`);
    let x0 = this.width, x1 = -1, y0 = this.height, y1 = -1;
    for (let j = 0, i = 0; j < a.h; j++)
      for (let k = 0; k < a.w; k++, i++) {
        const at = (a.y + j) * this.width + a.x + k;
        const v = shades[i] ?? 0;
        if (this.data[at] === v) continue;
        this.data[at] = v;
        x0 = Math.min(x0, a.x + k);
        x1 = Math.max(x1, a.x + k);
        y0 = Math.min(y0, a.y + j);
        y1 = a.y + j;
      }
    if (x1 < 0) return null;
    for (let b = Math.floor(y0 / BAND); b <= Math.floor(y1 / BAND); b++) this.stamps[b] = (this.stamps[b] ?? 0) + 1;
    const changed = { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
    for (const e of [...this.ears]) e(changed);
    return changed;
  }
  /** The whole screen at once. */
  putAll(shades: ArrayLike<number>) {
    return this.put({ x: 0, y: 0, w: this.width, h: this.height }, shades);
  }
  subscribe(fn: (changed: Area) => void) {
    this.ears.add(fn);
    return () => void this.ears.delete(fn);
  }
  /** A band's pixels as runs, by shade; shade 0 is the background and left out. */
  runs(band: number): Map<number, Run[]> {
    const out = new Map<number, Run[]>();
    for (let y = band * BAND; y < Math.min(this.height, (band + 1) * BAND); y++)
      for (let x = 0; x < this.width; ) {
        const v = this.data[y * this.width + x] ?? 0;
        const from = x;
        while (x < this.width && this.data[y * this.width + x] === v) x++;
        if (!v) continue;
        const list = out.get(v);
        if (list) list.push({ x: from, y, n: x - from });
        else out.set(v, [{ x: from, y, n: x - from }]);
      }
    return out;
  }
}
/** Runs as the `d` of an SVG path, one unit a pixel. */
export const pathOf = (runs: readonly Run[]) => runs.map((r) => `M${r.x} ${r.y}h${r.n}v1h-${r.n}z`).join("");
