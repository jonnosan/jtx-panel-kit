// The recipe that makes our firmware from the maker's, for install/recipe.ts: only our own bytes are in it, and the sums of both.
//
//     node node_modules/jtx-panel-kit/src/build/recipe.mjs MAKERS.BIN OURS.BIN 1.0 src/recipe.json [--makers-bytes 8%]
//
// Both files stay on this computer. Where ours is longer than the maker's, what is added is taken as ours. It stops if a piece of "ours" is
// really the maker's from another place (code that was moved): that must not go into a public repo. Then write the recipe with a piece that is
// copied (`append` with { from, length, was }) instead.
//
// Moved code seldom stays the same to the last byte: every address in it changes. So it also counts how many of our bytes stand in the maker's file
// somewhere, in pieces of 8 or more, prints the share, and stops above a small one. Code of our own for the same processor has a few such pieces by
// accident. Look at what it names. It looks at every stretch of 512 of our bytes too, and at the plain number: in a big recipe a whole moved routine is a
// small share. If it is truly ours, `--makers-bytes 8%` says so: "I have looked, and up to 8% of what goes public here may be
// the maker's own bytes". It lifts the limit on the number too. It never lets through 24 of them in a row, nor a stretch that is mostly the maker's.
// What it can't see: code in which no 8 bytes in a row are as they were.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const sha256 = (b) => createHash("sha256").update(b).digest("hex"), hex = (b) => Buffer.from(b).toString("hex");
/** equal bytes between two changes, up to this many, are carried along: fewer and shorter edits. They are the maker's, so it is few */
const GAP = 2;
/** so many of the maker's bytes in a row, from anywhere, are no accident */
const RUN = 24;
/** pieces this long count as the maker's, if they aren't mere filling */
const PIECE = 8, KINDS = 4;
/** more of the maker's than this, in bytes and as a share of ours, stops it */
/* a finished firmware of ours, reviewed by hand, had 3.2% */
const FEW = 24, SHARE = 0.05;
/** in any stretch of ours this long, and as a plain number, whatever the share: samples or tables of our own must not hide what was moved */
const STRETCH = 512, MOSTLY = 0.5, MOST = 2048;

/** Our bytes in a recipe: [where they go, the bytes] */
function piecesOf(recipe) {
  const out = recipe.edits.map((e) => [e.at, Buffer.from(e.now, "hex")]);
  let at = recipe.append?.padTo ?? 0;
  for (const p of recipe.append?.pieces ?? []) {
    if (typeof p === "string") out.push([at, Buffer.from(p, "hex")]);
    at += typeof p === "string" ? p.length / 2 : p.length;
  }
  return out;
}
/** How many of the bytes in a recipe stand in the maker's file too, anywhere, in pieces of 8 or more: { bytes, of, share, most: the piece with the most
 *  of them, { at, bytes }, worst: the 512 of our bytes, one after the other in the recipe, with the most of them, { at, bytes } }. Pieces that a recipe copies from the owner's file (`from`) aren't in it, and don't count. */
export function makersShare(maker, recipe) {
  const pieces = piecesOf(recipe), all = Buffer.from(maker), wanted = new Set(), there = new Set();
  const windows = (b, see) => { for (let i = 0; i + PIECE <= b.length; i++) see(b.toString("latin1", i, i + PIECE), i); };
  for (const [, b] of pieces) windows(b, (w) => new Set(w).size >= KINDS && wanted.add(w));
  if (wanted.size) windows(all, (w) => wanted.has(w) && there.add(w));
  let bytes = 0, of = 0, most = { at: 0, bytes: 0 };
  const theirs = Buffer.alloc(pieces.reduce((n, [, b]) => n + b.length, 0)); // one for every byte of ours that is the maker's
  for (const [at, b] of pieces) {
    let end = 0, n = 0;
    windows(b, (w, i) => { if (there.has(w)) (n += i + PIECE - Math.max(end, i)), (end = i + PIECE), theirs.fill(1, of + i, of + end); });
    bytes += n, of += b.length;
    if (n > most.bytes) most = { at, bytes: n };
  }
  let now = 0, top = 0, last = 0;
  for (let i = 0; i < theirs.length; i++) {
    now += theirs[i] - (i >= STRETCH ? theirs[i - STRETCH] : 0);
    if (now > top) (top = now), (last = i);
  }
  // where that is in our file: the piece that the stretch's first byte lies in
  let at = Math.max(0, last + 1 - STRETCH), i = 0;
  while (i < pieces.length - 1 && at >= pieces[i][1].length) at -= pieces[i++][1].length;
  return { bytes, of, share: of ? bytes / of : 0, most, worst: { at: (pieces[i]?.[0] ?? 0) + at, bytes: top } };
}
export const percent = (share) => `${(share * 100).toFixed(1)}%`;

/** `makersBytes`: a share (0.08) of the maker's bytes that is knowingly let into the recipe, and so made public. Left out: next to none. */
export function makeRecipe(maker, ours, version, { makersBytes } = {}) {
  if (makersBytes !== undefined && !(makersBytes > 0 && makersBytes < 1)) throw new Error("makersBytes is a share between 0 and 1, like 0.08");
  if (ours.length < maker.length) throw new Error("ours is shorter than the maker's: write that recipe by hand");
  const edits = [];
  for (let i = 0; i < maker.length; i++) {
    if (maker[i] === ours[i]) continue;
    let end = i + 1;
    for (let j = end; j < maker.length && j - end <= GAP; j++) if (maker[j] !== ours[j]) end = j + 1;
    edits.push({ at: i, was: { at: i, length: end - i, sha256: sha256(maker.subarray(i, end)) }, now: hex(ours.subarray(i, end)) });
    i = end;
  }
  const more = ours.subarray(maker.length);
  const recipe = { version, stock: sha256(maker), result: sha256(ours), ...(more.length ? { length: ours.length } : {}), edits, ...(more.length ? { append: { padTo: maker.length, pieces: [hex(more)] } } : {}) };
  const all = Buffer.from(maker);
  for (const [at, now] of [...edits.map((e) => [e.at, Buffer.from(e.now, "hex")]), [maker.length, Buffer.from(more)]])
    for (let i = 0; i + RUN <= now.length; i++) {
      const run = now.subarray(i, i + RUN);
      if (new Set(run).size > 4 && all.includes(run)) throw new Error(`the piece at ${at} holds ${RUN} bytes in a row that are the maker's own (at ${all.indexOf(run)} in the maker's file): nothing was written`);
    }
  const { bytes, of, share, most, worst } = makersShare(maker, recipe);
  if (bytes > FEW && share > (makersBytes ?? SHARE))
    throw new Error(`${bytes} of the ${of} bytes in this recipe (${percent(share)}) stand in the maker's file too, ${most.bytes} of them in the piece at ${most.at}: that looks like the maker's code, moved. Nothing was written. Copy it from the owner's file (append with { from, length, was }), or, if you have looked and it is ours, allow a share (--makers-bytes)`);
  if (worst.bytes > STRETCH * Math.max(MOSTLY, makersBytes ?? 0))
    throw new Error(`${worst.bytes} of the ${STRETCH} bytes of ours from ${worst.at} on stand in the maker's file too: that is the maker's code, moved, however small a share of the recipe it is (${percent(share)}). Nothing was written. Copy it from the owner's file (append with { from, length, was })`);
  if (makersBytes === undefined && bytes > MOST && share <= SHARE)
    throw new Error(`${bytes} bytes in this recipe stand in the maker's file too: only ${percent(share)} of it, but more than ${MOST} in all, most of them in the piece at ${most.at}. Nothing was written. Copy them from the owner's file (append with { from, length, was }), or, if you have looked and it is ours, allow a share (--makers-bytes)`);
  return recipe;
}
/** "--makers-bytes 8%" taken out of a script's arguments, as `makeRecipe` wants it. */
export function allowedIn(args) {
  const i = args.indexOf("--makers-bytes");
  if (i < 0) return {};
  const [, v] = args.splice(i, 2), n = /^(\d+(?:\.\d+)?)%$/.exec(v ?? "")?.[1];
  if (!n) throw new Error("--makers-bytes wants a share, like 8%");
  return { makersBytes: Number(n) / 100 };
}
/** What was let through, in words, for a script to print. */
export function shareWords(maker, recipe, { makersBytes } = {}) {
  const { bytes, of, share, most } = makersShare(maker, recipe);
  return `${bytes} of its ${of} bytes (${percent(share)}) stand in the maker's file too${bytes ? `, most of them in the piece at ${most.at}` : ""}.${makersBytes === undefined ? "" : `\nYou allowed up to ${percent(makersBytes)}: whatever of that is the maker's own code goes public with this recipe.`}`;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2), allowed = allowedIn(args), [maker, ours, version, to] = args;
  if (!to) throw new Error("recipe.mjs MAKERS OURS VERSION TO.json [--makers-bytes 8%]");
  const r = makeRecipe(readFileSync(maker), readFileSync(ours), version, allowed);
  writeFileSync(to, JSON.stringify(r, null, 1) + "\n");
  console.log(`${to}: ${r.edits.length} edits${r.append ? `, ${r.append.pieces[0].length / 2} bytes added` : ""}. ${shareWords(readFileSync(maker), r, allowed)}`);
}
