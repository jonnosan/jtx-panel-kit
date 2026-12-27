// Makes our firmware from the maker's file, and the recipe that the page makes it with:
//
//     npm run recipe                                 from the pretend file (src/pretend.ts): only src/recipe.json is written. For the first days, and the tests
//     npm run recipe -- MAKERS.BIN OURS.BIN          from the maker's own file: ours is written too, to try it with. Both stay out of the repo (.gitignore)
//     node firmware/build.mjs MAKERS.BIN OURS.BIN OTHER.json      the recipe goes elsewhere
//
// It says how many of the recipe's bytes stand in the maker's file too, and stops if they are more than a few: the recipe is public. `--makers-bytes 8%`
// lets that many through, for code that you have looked at and know to be ours (the kit's src/build/recipe.mjs).
//
// What is changed is in patch.json: bytes in place, and `added` bytes of ours behind the maker's end. 0 there, for firmware that is changed in place and
// keeps its size: nothing else has to know. Once there is C or assembler source beside this script, it compiles that and lays the result into the
// maker's image. The recipe holds only our bytes.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { allowedIn, makeRecipe, shareWords } from "jtx-panel-kit/build/recipe.mjs";
import { pretendFile } from "../src/pretend.ts";

const args = process.argv.slice(2), allowed = allowedIn(args), [from, to, recipe = fileURLToPath(new URL("../src/recipe.json", import.meta.url))] = args;
if (from && !to) throw new Error("npm run recipe -- MAKERS.BIN OURS.BIN, or nothing for the pretend file");
const patch = JSON.parse(readFileSync(new URL("./patch.json", import.meta.url), "utf8")), maker = from ? readFileSync(from) : Buffer.from(pretendFile());
const ours = Buffer.concat([maker, Buffer.from(Array.from({ length: patch.added ?? 0 }, (_, i) => (i * 73 + patch.build) & 255))]);
for (const { at, hex } of patch.changes) {
  const now = Buffer.from(hex, "hex");
  if (!now.length || at + now.length > maker.length) throw new Error(`patch.json: the change at ${at} doesn't lie in the maker's ${maker.length} bytes`);
  now.copy(ours, at);
}
const made = makeRecipe(maker, ours, patch.version, allowed);
if (to) writeFileSync(to, ours);
writeFileSync(recipe, JSON.stringify(made, null, 1) + "\n");
console.log(`${recipe}: made from ${from ?? "the pretend file"}, ${maker.length} bytes; ours has ${ours.length}. ${shareWords(maker, made, allowed)}`);
