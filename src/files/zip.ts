/** Reads zip files, stored or deflated. No zip64, no passwords. Everything stays in the browser. */
import { crc32 } from "./bytes.js";

export class ZipError extends Error {
  constructor(why: string) {
    super(why);
    this.name = "ZipError";
  }
}
const LOCAL = 0x04034b50, CENTRAL = 0x02014b50, END = 0x06054b50, UTF8 = 0x0800;
/** A path in a zip that stays below the folder it is unpacked in. */
const safe = (n: string) => n !== "" && !/^[/\\]|^[A-Za-z]:|[\x00-\x1f\\]/.test(n) && n.split("/").every((p, i, all) => (p !== "" || i === all.length - 1) && p !== "." && p !== "..");
/** Every file of a zip, each checked by its length and CRC, or a `ZipError`: never a part of one. `most`: bytes unpacked, all together. */
export async function unzip(zip: Uint8Array, most = 64 * 1024 * 1024): Promise<Map<string, Uint8Array>> {
  const v = new DataView(zip.buffer, zip.byteOffset, zip.length), bad = (why: string) => new ZipError(`This zip file can't be read: ${why}`);
  let end = zip.length - 22;
  const last = Math.max(0, end - 0xffff);
  while (end >= last && v.getUint32(end, true) !== END) end--;
  if (end < last || end < 0) throw new ZipError("This isn't a zip file, or it is cut short");
  const count = v.getUint16(end + 10, true), out = new Map<string, Uint8Array>();
  let at = v.getUint32(end + 16, true), room = most;
  if (v.getUint16(end + 4, true) || v.getUint16(end + 8, true) !== count || count === 0xffff || at === 0xffffffff) throw bad("it is in several parts, or too big");
  if (at + v.getUint32(end + 12, true) !== end) throw bad("it is damaged");
  for (let i = 0; i < count; i++) {
    if (at + 46 > end || v.getUint32(at, true) !== CENTRAL) throw bad("its list is damaged");
    const flags = v.getUint16(at + 8, true), method = v.getUint16(at + 10, true), crc = v.getUint32(at + 16, true);
    const packed = v.getUint32(at + 20, true), size = v.getUint32(at + 24, true), n = v.getUint16(at + 28, true), from = v.getUint32(at + 42, true);
    if (at + 46 + n > end) throw bad("its list is damaged");
    const raw = zip.subarray(at + 46, at + 46 + n);
    const name = flags & UTF8 ? new TextDecoder().decode(raw) : String.fromCharCode(...raw);
    at += 46 + n + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
    if (!safe(name)) throw bad("it has a file name that leads elsewhere");
    if (name.endsWith("/")) continue;
    if (out.has(name)) throw bad(`${name} is in it twice`);
    if (flags & 1) throw bad("it has a password");
    if (method !== 0 && method !== 8) throw bad(`${name} is packed in a way this page doesn't know`);
    if ((room -= size) < 0) throw bad("it holds more than this page takes");
    if (from + 30 > end || v.getUint32(from, true) !== LOCAL) throw bad("it is damaged");
    if (v.getUint16(from + 26, true) !== n || !raw.every((b, k) => b === zip[from + 30 + k])) throw bad("it is damaged");
    const start = from + 30 + v.getUint16(from + 26, true) + v.getUint16(from + 28, true);
    if (start + packed > end) throw bad("it is damaged");
    const body = zip.slice(start, start + packed), d = method === 0 ? body : await inflate(body, size).catch(() => null);
    if (!d || d.length !== size || crc32(d) !== crc) throw bad(`${name} is damaged`);
    out.set(name, d);
  }
  return out;
}
/** Stops as soon as there is more than the zip's list says. */
async function inflate(packed: Uint8Array<ArrayBuffer>, size: number): Promise<Uint8Array | null> {
  const r = new Blob([packed]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader(), out = new Uint8Array(size);
  let at = 0;
  for (;;) {
    const { done, value } = await r.read();
    if (done) return at === size ? out : null;
    if (at + value.length > size) return void (await r.cancel()), null;
    out.set(value, at);
    at += value.length;
  }
}
