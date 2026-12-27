// The recipe that makes our firmware from the maker's, for install/recipe.ts: only our own bytes are in it, and the sums of both.
//
//     node node_modules/jtx-panel-kit/src/build/recipe.mjs MAKERS.BIN OURS.BIN 1.0 src/recipe.json
//
// Both files stay on this computer. Where ours is longer than the maker's, what is added is taken as ours. It stops if a piece of "ours" is
// really the maker's from another place (code that was moved): that must not go into a public repo. Then write the recipe with a piece that is
// copied (`append` with { from, length, was }) instead.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const sha256 = (b) => createHash("sha256").update(b).digest("hex"), hex = (b) => Buffer.from(b).toString("hex");
/** equal bytes between two changes, up to this many, are carried along: fewer and shorter edits. They are the maker's, so it is few */
const GAP = 2;
/** so many of the maker's bytes in a row, from anywhere, are no accident */
const RUN = 24;

export function makeRecipe(maker, ours, version) {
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
  return recipe;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [maker, ours, version, to] = process.argv.slice(2);
  if (!to) throw new Error("recipe.mjs MAKERS OURS VERSION TO.json");
  const r = makeRecipe(readFileSync(maker), readFileSync(ours), version);
  writeFileSync(to, JSON.stringify(r, null, 1) + "\n");
  console.log(`${to}: ${r.edits.length} edits${r.append ? `, ${r.append.pieces[0].length / 2} bytes added` : ""}`);
}
