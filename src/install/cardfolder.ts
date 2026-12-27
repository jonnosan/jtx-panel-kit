/** A unit's memory card in this computer, as a folder that the owner chose (Chrome and Edge: showDirectoryPicker). Puts firmware files on it
 *  and reads them back. Nothing on the card is lost by it: a file with one of our names and something else in it is kept under another name
 *  first, and nothing is ever deleted. The browser writes a file beside the old one and swaps them when it is whole, so there is never half a
 *  file under the name the unit looks for. Where on the card a file lies can't be seen from here. Which names, sizes and folders is the
 *  device's to say (`CardRules`). */
import { same } from "../files/bytes.js";

/** The parts of FileSystemDirectoryHandle that this file uses, so that tests can do without a browser. */
export interface FolderLike {
  readonly name: string;
  keys(): AsyncIterable<string>;
  getFileHandle(name: string, o?: { create?: boolean }): Promise<{
    getFile(): Promise<{ readonly size: number; arrayBuffer(): Promise<ArrayBuffer> }>;
    createWritable(): Promise<{ write(d: Uint8Array<ArrayBuffer>): Promise<void>; close(): Promise<void>; abort?(): Promise<void> }>;
  }>;
}
export interface CardFile {
  name: string;
  bytes: Uint8Array;
}
export interface CardRules {
  /** the name the unit takes its firmware from, at the top of the card */
  live: string;
  /** more bytes than any firmware of it */
  largest: number;
  /** names of folders that are on such a card: chosen instead of the card itself */
  inside: RegExp;
  /** names of firmware files: a card with nothing else on it was perhaps just formatted */
  ours: RegExp;
  /** how much must be free, in words */
  room: string;
}
/** `ask`: is it the card? The owner says so, and it is called again with `sure`. */
export type OnCard = { is: "done"; text: string } | { is: "ask"; text: string } | { is: "bad"; text: string; /** the file that the unit takes lies damaged on the card: the page must go on saying so */ damaged?: boolean };

/** what computers leave on every card */
const NOISE = /^\.|^System Volume Information$|^\$RECYCLE\.BIN$/i;
/** what is found only at the top of a card or disk, and mostly not in a copy of one */
const TOP = /^(System Volume Information|\.Spotlight-V100|\.fseventsd|\.Trashes)$/i;

/** A file of the folder: null if there is none, or an empty one (what a write that was cut off leaves), "large" if it is no firmware by its size.
 *  A card that has just gone also says "not found", so that counts only if the folder's list doesn't have the name either. */
async function read(dir: FolderLike, name: string, largest: number): Promise<Uint8Array | "large" | null> {
  let f;
  try {
    f = await (await dir.getFileHandle(name)).getFile();
  } catch (e) {
    if (!(e instanceof Error && e.name === "NotFoundError")) throw e;
    for await (const n of dir.keys()) if (n.toLowerCase() === name.toLowerCase()) throw new Error(`${name} is there but can't be read`);
    return null;
  }
  if (!f.size) return null;
  return f.size > largest ? "large" : new Uint8Array(await f.arrayBuffer());
}
/** What went onto a card wrong, by us: not the owner's, so it isn't kept as if it were. */
const spoiled: Uint8Array[] = [];
class Spoiled extends Error {
  /** `nothing`: the old file is still there, whole */
  constructor(readonly file: string, readonly nothing: boolean) {
    super(`${file} doesn't read back right`);
  }
}
async function write(dir: FolderLike, name: string, bytes: Uint8Array, largest: number, before: Uint8Array | null = null) {
  const w = await (await dir.getFileHandle(name, { create: true })).createWritable();
  try {
    await w.write(new Uint8Array(bytes));
    await w.close();
  } catch (e) {
    await w.abort?.().catch(() => undefined);
    throw e;
  }
  const back = await read(dir, name, largest);
  if (!(back instanceof Uint8Array) || !same(back, bytes)) {
    const nothing = back instanceof Uint8Array && !!before && same(back, before); // the old file again: the card took nothing
    if (back instanceof Uint8Array && !nothing) spoiled.push(back);
    throw new Spoiled(name, nothing);
  }
}
/** `Old.bin`: `Old2.bin`, and so on. */
const nth = (name: string, n: number) => (n > 1 ? name.replace(/(\.[^.]*)?$/, `${n}$1`) : name);

/** Puts these on the card. The first is the one the unit takes (`rules.live`); the others are to be kept beside it. `keep`: the name for a live
 *  file that is there and is none of them. `sure`: the owner has said that this folder is the card. */
export async function putInFolder(dir: FolderLike, files: readonly [CardFile, ...CardFile[]], keep: string, rules: CardRules, sure = false): Promise<OnCard> {
  const { live: LIVE, largest } = rules, done: string[] = [], called = !dir.name || /^[\\/]$/.test(dir.name) ? "what you chose" : dir.name;
  const lives = [keep, ...files.slice(1).map((f) => f.name)].some((n) => n.toLowerCase() === LIVE.toLowerCase());
  if (lives || files[0].name !== LIVE || files.some((f) => !f.bytes.length || f.bytes.length > largest)) return { is: "bad", text: "The page's own data is damaged: load it again. Nothing was written." };
  try {
    const names: string[] = [];
    let top = false;
    for await (const n of dir.keys()) {
      if (TOP.test(n)) top = true;
      if (!NOISE.test(n)) names.push(n);
    }
    if (rules.inside.test(dir.name)) return { is: "bad", text: `${dir.name} is a folder on the card. Choose the card itself. Nothing was written.` };
    // a copy of the card on the computer looks just like the card, and an empty folder like a formatted one
    if (!top && !sure)
      return { is: "ask", text: `Is ${called} the card itself, and not a folder or a copy of it on this computer? ${names.length ? `In it: ${names.slice(0, 3).join(", ")}${names.length > 3 ? ` and ${names.length - 3} more` : ""}` : "It is empty"}. Nothing was written yet.` };

    const [live, ...rest] = files, there = await read(dir, LIVE, largest);
    if (there === "large") return { is: "bad", text: `${LIVE} on the card is too large to be firmware. Rename it, then choose the card again. Nothing was written.` };
    const ours = (b: Uint8Array) => spoiled.some((s) => same(s, b));
    /** Under this name, or the next one that is free or holds the same already. Never over something else. */
    const beside = async (name: string, bytes: Uint8Array) => {
      for (let n = 1; n < 100; n++) {
        const as = nth(name, n), now = await read(dir, as, largest);
        if (now === null || (now !== "large" && ours(now))) await write(dir, as, bytes, largest);
        else if (now === "large" || !same(now, bytes)) continue;
        return as;
      }
      throw new Error(`there are too many files called ${name}`);
    };
    let kept = "";
    if (there && !ours(there) && !files.some((f) => same(f.bytes, there))) {
      kept = await beside(keep, there);
      done.push(kept);
    }
    // On an empty card the live file comes first, to lie as low as it can. Where there is one, it goes last: until then the old one is in place.
    const others: string[] = [];
    const more = async () => {
      for (const f of rest) {
        const as = await beside(f.name, f.bytes);
        others.push(as);
        done.push(as);
      }
    };
    if (there) await more();
    if (!there || !same(there, live.bytes)) {
      const now = await read(dir, LIVE, largest);
      if (there ? !(now instanceof Uint8Array) || !same(now, there) : now !== null) return { is: "bad", text: `The card has changed meanwhile. Its ${LIVE} wasn't touched. Choose the card again.${done.length ? ` On the card so far: ${done.join(", ")}.` : ""}` };
      await write(dir, LIVE, live.bytes, largest, there);
    }
    done.push(LIVE);
    if (!there) await more();
    // Nothing but firmware files: perhaps formatted, and then the card isn't to be ejected yet
    const bare = names.every((n) => rules.ours.test(n));
    return { is: "done", text: `${[LIVE, ...others].join(" and ")} ${others.length ? "are" : "is"} on ${called}, and read${others.length ? "" : "s"} back right.${kept ? ` The ${LIVE} that was there is kept as ${kept}.` : ""}${bare ? ` If you formatted the card, copy your own files back now, all but the ${LIVE} in your copy.` : ""} ${bare ? "Then" : "Now"} eject it before you pull it out: only then is all of it on the card.` };
  } catch (e) {
    const name = e instanceof Error ? e.name : "", why = e instanceof Error ? e.message : String(e);
    const on = done.length ? ` On the card so far: ${done.join(", ")}.` : "";
    if (e instanceof Spoiled && e.nothing) return { is: "bad", text: `The card didn't take ${e.file}: the one from before is still on it, whole. Choose the card again: it is written once more. If it happens again, the card or its reader is failing.${on}` };
    if (e instanceof Spoiled) return { is: "bad", text: `${e.file} went onto the card damaged.${e.file === LIVE ? " Don't put the card in the unit like this." : ""} Choose the card again: it is written once more. If it happens again, the card or its reader is failing.${on}`, ...(e.file === LIVE ? { damaged: true } : {}) };
    if (name === "NotAllowedError" || name === "NoModificationAllowedError") return { is: "bad", text: `Writing there wasn't allowed. Choose the card again and allow it when the browser asks. If the card has a small lock, slide it open. On a Mac, look at System Settings > Privacy & Security > Files and Folders: the browser needs Removable Volumes.${on}` };
    if (name === "QuotaExceededError") return { is: "bad", text: `The card is full: ${rules.room} must be free.${on}` };
    return { is: "bad", text: `It didn't work: ${why}. Is the card still in? Choose it again: it goes on from what is there.${on}` };
  }
}

type Picker = (o: { id?: string; mode?: "read" | "readwrite" }) => Promise<FolderLike>;
const picker = () => (globalThis as unknown as { showDirectoryPicker?: Picker }).showDirectoryPicker;
/** Can this browser do it? */
export const canPickFolder = () => typeof picker() === "function";
/** Asks for the card, straight from a click. Null: the visitor changed their mind. `id`: the browser opens where it was last time for this id. */
export async function pickFolder(id: string): Promise<FolderLike | null> {
  try {
    return await (globalThis as unknown as { showDirectoryPicker: Picker }).showDirectoryPicker({ id, mode: "readwrite" });
  } catch (e) {
    if (e instanceof Error && e.name === "AbortError") return null;
    throw e;
  }
}
