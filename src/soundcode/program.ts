/** One file for a DSP program of one's own: its name, its words, its starting values and its controls in real units, for one device and one chip. JSON, and it
 *  carries its version. What the chip knows (how a word looks, what a value means, which places can be set, the checks) comes in as a `Chip`; chips/ has them.
 *
 *      {
 *        "format": "jtx/dsp-program", "version": 1, "device": "example", "chip": "tms57002",
 *        "name": "Quiet sawtooth", "author": "", "notes": "What it does.",
 *        "source": ["st0 ...", "..."],                    the text, where the chip has an assembler in the page
 *        "words": ["0288a2", "..."],                      this or `source`, or both if they agree
 *        "data": { "y:200": ["400000", "..."] },          tables that go beside the program, for a chip that has them
 *        "coefs": { "0x45": 1, "0x14": { "hz": 800 } },   starting values: place -> value
 *        "controls": [{ "id": "tone", "label": "Tone", "slot": "0x14", "curve": "hz", "min": 40, "max": 8000, "default": 800, "help": "Low-pass" }]
 *      }
 *
 *  A device may have had this format before the kit, under a name of its own (`Format.own`): then its files have no `device` and no `chip`, and are read
 *  and written as they always were. `Format.more` names fields that the device reads itself.
 *
 *  A file comes from anybody. Nothing here throws at one but `parseFile`: what is wrong is in `errors` and `warnings`, in words. All its texts are only
 *  ever text: a page must never put them in as HTML. */
export interface Finding {
  code: string;
  message: string;
  /** in the source text, from 1 */
  line?: number;
  /** the word it is about, counted as the chip counts them */
  index?: number;
}
/** A kind of value: what a number in real units becomes in the chip. */
export interface Kind {
  unit: string;
  /** how a control moves over its range: by equal steps or by equal ratios */
  travel: "linear" | "exponential";
  help: string;
  /** its values are whole numbers: a control moves by one */
  whole?: boolean;
  /** 0 has a meaning of its own ("at once"), so that a control that moves by ratios may begin there */
  zero?: boolean;
  /** Throws, in words, when it doesn't fit */
  word(value: number, scale: number): number;
  /** the value for the owner, where a number and the unit won't do */
  say?(value: number): string;
}
export type Kinds = Readonly<Record<string, Kind>>;
export interface Check {
  /** it must not be sent */
  errors: Finding[];
  /** it may be sent, but look at these */
  warnings: Finding[];
  /** the places that can be set, where the check can tell: a value anywhere else does nothing */
  reads?: readonly number[];
  /** those of them that the program changes by itself */
  states?: readonly number[];
  /** those of them that it reads and does nothing with */
  dummies?: readonly number[];
}
export interface Places {
  /** Throws, in words, when it is no place */
  read(place: unknown): number;
  say(place: number): string;
}
export interface Chip<C extends Check = Check> {
  /** as it stands in a file */
  id: string;
  /** hex digits of a program word */
  digits: number;
  /** the most words of a program */
  most: number;
  kinds: Kinds;
  /** the kind of a plain number */
  plain: string;
  place: Places;
  /** tables beside the program. `check` returns what is wrong, or null */
  data?: Places & { digits: number; most: number; check(at: number, words: readonly number[]): string | null };
  /** never throws: what is wrong is in `findings` */
  assemble?(source: string): { words: number[]; /** the source line of each word */ lines: number[]; findings: Finding[] };
  /** may throw at a word that is no instruction */
  disassemble?(words: readonly number[]): string;
  check(words: readonly number[], lines?: readonly number[]): C;
}
export interface Format<C extends Check = Check> {
  chip: Chip<C>;
  /** as it stands in a file */
  device: string;
  own?: { format: string; version: number };
  more?: readonly string[];
}
/** A knob or a switch. */
export interface Control {
  id: string;
  label: string;
  /** where its value goes: a coefficient, a data word, a controller */
  slot: number;
  /** one of the chip's kinds, or "switch" */
  curve: string;
  min: number;
  max: number;
  default: number;
  scale: number;
  help: string;
  /** a switch: the words for off and on */
  ends?: readonly [number, number];
}
export interface Table {
  at: number;
  words: readonly number[];
}
export interface Compiled<C extends Check = Check> {
  name: string;
  author: string;
  notes: string;
  /** made from the words if the file has none and the chip can */
  source: string;
  words: number[];
  lines: number[];
  data: Table[];
  check: C;
  /** place -> starting word. Where the check says what the program reads, all of that is here, 0 where the file says nothing */
  start: Map<number, number>;
  controls: Control[];
  /** the file as it was read, for `Format.more` */
  file: Readonly<Record<string, unknown>>;
  /** there is a program to look at: `errors` may still say that it can't be sent */
  assembled: boolean;
  /** not empty: don't send it */
  errors: Finding[];
  warnings: Finding[];
}
/** A program file as an object, as `JSON.parse` gives it. */
export type ProgramFile = Record<string, unknown>;

export const FORMAT = "jtx/dsp-program", VERSION = 1;
export const LIMITS = { name: 60, author: 60, notes: 4000, label: 24, help: 200, source: 65536, controls: 64, tables: 64 };
const FIELDS = ["format", "version", "name", "author", "notes", "source", "words", "coefs", "controls"];
const json = JSON.stringify;
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const lines = (v: unknown) => (Array.isArray(v) ? v.join("\n") : v);

/** A value in real units as the chip's word. */
export function toWord(kinds: Kinds, kind: string, value: unknown, scale = 1): number {
  const k = Object.hasOwn(kinds, kind) ? kinds[kind] : undefined;
  if (!k) throw new Error(`unknown kind of value "${kind}" (known: ${Object.keys(kinds).join(", ")})`);
  if (typeof value !== "number" || !Number.isFinite(value)) throw new Error(`${kind}: ${json(value)} is not a number`);
  return k.word(value, scale);
}
/** A value for the owner, with its unit: 1.50 kHz, 30.0 ms. */
export function sayValue(kinds: Kinds, kind: string, v: number): string {
  if (kind === "switch") return v ? "on" : "off";
  const k = Object.hasOwn(kinds, kind) ? kinds[kind] : undefined, round = (x: number) => (Math.abs(x) >= 100 ? x.toFixed(0) : Math.abs(x) >= 10 ? x.toFixed(1) : x.toFixed(2));
  if (k?.say) return k.say(v);
  if (k?.unit === "Hz" && v >= 1000) return `${round(v / 1000)} kHz`;
  if (k?.unit === "ms" && v >= 1000) return `${round(v / 1000)} s`;
  return k?.unit ? `${round(v)} ${k.unit}` : round(v);
}

/** A starting value: a number of the plain kind, or { kind: number, "scale": number }. */
export function parseValue(chip: Pick<Chip, "kinds" | "plain">, v: unknown): number {
  if (typeof v === "number") return toWord(chip.kinds, chip.plain, v);
  if (!isObject(v)) throw new Error(`${json(v)} is no value: write 0.5 or {"hz": 800}`);
  const { scale, ...rest } = v, kind = Object.keys(rest)[0];
  if (kind === undefined || Object.keys(rest).length !== 1) throw new Error(`${json(v)}: one kind of value, plus "scale" if needed`);
  let x = rest[kind];
  if (kind === "raw" && typeof x === "string") {
    if (!/^0x[0-9a-f]{1,8}$/i.test(x)) throw new Error(`raw: "${x}" is not like "0x7fffffff"`);
    x = parseInt(x, 16);
  }
  if (typeof (scale ?? 1) !== "number") throw new Error("scale must be a number");
  return toWord(chip.kinds, kind, x, (scale ?? 1) as number);
}
function text(v: unknown, max: number, what: string, needed = false): string {
  if (v === undefined && !needed) return "";
  if (typeof v !== "string") throw new Error(`${what} must be a text`);
  if (needed && !v.trim()) throw new Error(`${what} is missing`);
  if (v.length > max) throw new Error(`${what} is longer than ${max} characters`);
  return v;
}
/** An exponential control that begins at 0: the bottom of the knob is 0, the rest starts here. */
const FLOOR = 0.1;
const low = (c: Control) => (c.min > 0 ? c.min : Math.min(FLOOR, c.max / 10));
const travelOf = (kinds: Kinds, c: Control) => kinds[c.curve]?.travel ?? "linear";

function parseControl(chip: Pick<Chip, "kinds" | "plain" | "place">, c: unknown): Control {
  if (!isObject(c)) throw new Error("not an object");
  const { kinds } = chip, id = text(c.id, 40, "id", true), slot = chip.place.read(c.slot), curve = text(c.curve ?? chip.plain, 20, "curve");
  const base = { id, label: text(c.label ?? id, LIMITS.label, "label"), slot, curve, help: text(c.help, LIMITS.help, "help") };
  if (curve === "switch") {
    const on = c.default === true || c.default === 1;
    if (!on && ![undefined, false, 0].includes(c.default as undefined)) throw new Error("a switch starts at false or true");
    return { ...base, min: 0, max: 1, default: on ? 1 : 0, scale: 1, ends: [parseValue(chip, c.off ?? 0), parseValue(chip, c.on ?? 1)] };
  }
  const kind = Object.hasOwn(kinds, curve) ? kinds[curve] : undefined;
  if (!kind) throw new Error(`no curve "${curve}" (known: switch, ${Object.keys(kinds).join(", ")})`);
  const usual = curve === "linear", min = c.min ?? (usual ? 0 : undefined), max = c.max ?? (usual ? 1 : undefined), def = c.default ?? min, scale = c.scale ?? 1;
  if (!Number.isFinite(min) || !Number.isFinite(max) || !Number.isFinite(def)) throw new Error("min, max and default must be numbers");
  const [a, b, d] = [min as number, max as number, def as number];
  if (!(a < b)) throw new Error("min must be below max");
  if (d < a || d > b) throw new Error(`the default ${d} is outside ${a} to ${b}`);
  if (kind.travel === "exponential" && a <= 0 && !(a === 0 && kind.zero)) throw new Error(`min must be above 0 for ${curve}`);
  if (typeof scale !== "number" || !Number.isFinite(scale)) throw new Error("scale must be a number");
  for (const v of [a, b]) toWord(kinds, curve, v, scale); // throws when it doesn't fit
  return { ...base, min: a, max: b, default: d, scale };
}

/** The chip's word for a control at a value in the control's unit. */
export const controlWord = (kinds: Kinds, c: Control, value: number) => (c.ends ? c.ends[value ? 1 : 0] : toWord(kinds, c.curve, Math.min(c.max, Math.max(c.min, value)), c.scale));
/** The value of a control with its knob at `position`, 0 to 1. */
export function controlValue(kinds: Kinds, c: Control, position: number): number {
  const p = Math.min(1, Math.max(0, position));
  if (c.ends) return p >= 0.5 ? 1 : 0;
  if (travelOf(kinds, c) === "linear") return c.min + p * (c.max - c.min);
  return p === 0 ? c.min : p === 1 ? c.max : low(c) * (c.max / low(c)) ** p;
}
/** Where the knob stands, 0 to 1, for a value: `controlValue` the other way round. */
export function controlPosition(kinds: Kinds, c: Control, value: number): number {
  if (c.ends) return value ? 1 : 0;
  const v = Math.min(c.max, Math.max(c.min, value));
  if (travelOf(kinds, c) === "linear") return (v - c.min) / (c.max - c.min);
  return v <= low(c) ? 0 : Math.log(v / low(c)) / Math.log(c.max / low(c));
}
/** A value for a place that the program never reads. */
export const unread = (chip: Pick<Chip, "place">, what: string, place: number): Finding => ({ code: "unread", message: `${what}: the program never reads ${chip.place.say(place)}, so a value there does nothing` });

function wordsOf(v: unknown, digits: number, most: number): number[] {
  if (!Array.isArray(v) || v.length > most) throw new Error(`a list of at most ${most} words`);
  const hex = new RegExp(`^(0x)?[0-9a-f]{${digits}}$`, "i");
  return v.map((w: unknown, i) => {
    const n = typeof w === "string" && hex.test(w) ? parseInt(w, 16) : w;
    if (typeof n !== "number" || !Number.isInteger(n) || n < 0 || n >= 16 ** digits) throw new Error(`word ${i} is not like "${"0288a2".padStart(digits, "0").slice(-digits)}"`);
    return n;
  });
}

/** Checks a program file and makes it ready to send. */
export function compile<C extends Check>(file: unknown, f: Format<C>): Compiled<C> {
  const errors: Finding[] = [], warnings: Finding[] = [], { chip } = f, p: ProgramFile = isObject(file) ? file : {};
  const attempt = <T>(code: string, where: string, fn: () => T, other: T): T => {
    try {
      return fn();
    } catch (e) {
      errors.push({ code, message: `${where}: ${(e as Error).message}` });
      return other;
    }
  };
  const { format, version } = f.own ?? { format: FORMAT, version: VERSION };
  if (p.format !== format) errors.push({ code: "format", message: `this is no program package: "format" must be "${format}"` });
  else if (p.version !== version) errors.push({ code: "version", message: `package version ${json(p.version)}: this page knows version ${version}` });
  else if (!f.own && p.device !== f.device) errors.push({ code: "device", message: `this program is for ${json(p.device)}: here only programs for "${f.device}" can be used` });
  else if (!f.own && p.chip !== chip.id) errors.push({ code: "chip", message: `this program is for the chip ${json(p.chip)}: this device has the chip "${chip.id}"` });
  const known = new Set([...FIELDS, ...(f.own ? [] : ["device", "chip"]), ...(chip.data ? ["data"] : []), ...(f.more ?? [])]);
  for (const k of Object.keys(p)) if (!known.has(k)) warnings.push({ code: "field", message: `the field ${json(k)} is not used` });

  const name = attempt("name", "name", () => text(p.name, LIMITS.name, "the name", true), "untitled");
  const author = attempt("author", "author", () => text(p.author, LIMITS.author, "the author"), "");
  const notes = attempt("notes", "notes", () => text(lines(p.notes), LIMITS.notes, "the text"), "");

  // the program
  let source = attempt("source", "source", () => text(lines(p.source), LIMITS.source, "the source"), ""), words: number[] = [], at: number[] = [], assembled = false;
  const given = p.words === undefined ? null : attempt("words", "words", () => wordsOf(p.words, chip.digits, chip.most), null);
  const unreadable = errors.some((e) => e.code === "source" || e.code === "words");
  if (source.trim() && chip.assemble) {
    const a = chip.assemble(source);
    if (!a.findings.some((x) => x.code === "syntax")) ({ words, lines: at } = a), (assembled = true);
    errors.push(...a.findings);
    const trim = (w: readonly number[]) => w.join().replace(/(^|,)(0,)*0$/, ""); // zero words at the end say nothing
    if (assembled && given && trim(given) !== trim(words)) errors.push({ code: "mismatch", message: "the words are not what the source text assembles to: remove one of them" });
  } else if (given) {
    words = given;
    assembled = true;
    try {
      if (!source.trim()) source = chip.disassemble?.(words) ?? "";
    } catch {
      // the check names the bad word
    }
  } else if (!unreadable) {
    errors.push({ code: "source", message: chip.assemble ? "the package has neither a source text nor words" : "the package has no words, and this page can't make them from a source text" });
  }
  const check = chip.check(assembled ? words : [], at);
  if (assembled) errors.push(...check.errors), warnings.push(...check.warnings);

  // tables beside it
  const data: Table[] = [], beside = chip.data;
  if (beside && p.data !== undefined) {
    if (!isObject(p.data) || Object.keys(p.data).length > LIMITS.tables) errors.push({ code: "data", message: `data must be an object: place -> words, at most ${LIMITS.tables} of them` });
    else for (const [k, v] of Object.entries(p.data)) {
      attempt("data", `data ${k}`, () => {
        const place = beside.read(k), w = wordsOf(v, beside.digits, beside.most), no = beside.check(place, w);
        if (no) throw new Error(no);
        data.push({ at: place, words: w });
      }, undefined);
    }
  }

  // starting values: 0 for every place the program uses, then the file's, then the controls' own
  const reads = check.reads ? new Set(check.reads) : null, start = new Map((check.reads ?? []).filter((k) => !check.dummies?.includes(k)).map((k) => [k, 0]));
  const lost = (what: string, place: number) => {
    const there = !reads || reads.has(place);
    if (assembled && !there) warnings.push(unread(chip, what, place));
    return there;
  };
  const coefs = p.coefs ?? {};
  if (!isObject(coefs)) errors.push({ code: "coefs", message: "coefs must be an object: slot -> value" });
  else {
    const seen = new Set<number>();
    for (const [k, v] of Object.entries(coefs)) {
      attempt("coefs", `coefs ${k}`, () => {
        const place = chip.place.read(k), word = parseValue(chip, v);
        if (seen.has(place)) throw new Error("this slot is given twice");
        seen.add(place);
        if (lost(`coefs ${k}`, place)) start.set(place, word);
      }, undefined);
    }
  }
  const controls: Control[] = [], list = p.controls ?? [];
  if (!Array.isArray(list) || list.length > LIMITS.controls) errors.push({ code: "controls", message: `controls must be a list of at most ${LIMITS.controls}` });
  else list.forEach((c: unknown, i) => {
    const id = isObject(c) && typeof c.id === "string" ? c.id.slice(0, 40) : "?";
    attempt("controls", `control ${i + 1} (${id})`, () => {
      const x = parseControl(chip, c);
      if (controls.some((y) => y.id === x.id)) throw new Error("another control has the same id");
      if (controls.some((y) => y.slot === x.slot)) throw new Error(`another control has the same slot, ${chip.place.say(x.slot)}`);
      controls.push(x);
      if (lost(`control ${x.id}`, x.slot)) start.set(x.slot, controlWord(chip.kinds, x, x.default));
      if (check.states?.includes(x.slot)) warnings.push({ code: "state", message: `control ${x.id}: the program itself writes ${chip.place.say(x.slot)}, so the setting does not last` });
    }, undefined);
  });
  return { name, author, notes, source, words, lines: at, data, check, start, controls, file: p, assembled, errors, warnings };
}

/** The file's text as an object, for `compile`. Throws, in words. */
export function parseFile(t: string): unknown {
  try {
    return JSON.parse(t);
  } catch (e) {
    throw new Error(`this file is no JSON: ${(e as Error).message}`);
  }
}
/** A program file as text. Long texts become lists of lines, so that a change is easy to see. */
export function fileText(file: ProgramFile): string {
  const split = (t: unknown) => (typeof t === "string" && t.includes("\n") ? t.replace(/\r\n?/g, "\n").replace(/\n+$/, "").split("\n") : t);
  return `${json({ ...file, notes: split(file.notes), source: split(file.source) }, null, 2)}\n`;
}
/** A new, empty program file around a source text. */
export const newFile = (f: Pick<Format, "own" | "device"> & { chip: Pick<Chip, "id"> }, name: string, source: string): ProgramFile => ({
  ...(f.own ? { format: f.own.format, version: f.own.version } : { format: FORMAT, version: VERSION, device: f.device, chip: f.chip.id }), name, author: "", notes: "", source, coefs: {}, controls: [],
});
