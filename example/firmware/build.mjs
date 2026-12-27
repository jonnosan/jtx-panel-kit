// Makes our firmware from the maker's file, and the recipe that the page makes it with:
//
//     node firmware/build.mjs EXAMPLE.BIN OURS.BIN src/recipe.json
//
// Here "our firmware" is an invention: two changes and 1024 bytes of our own behind the maker's end (patch.json). For a real device this script
// compiles or assembles the source beside it and lays the result into the maker's image. The recipe holds only our bytes; the maker's file and the
// finished image never go into the repo.
import { readFileSync, writeFileSync } from "node:fs";
import { makeRecipe } from "jtx-panel-kit/build/recipe.mjs";

const [from, to, recipe] = process.argv.slice(2);
if (!recipe) throw new Error("build.mjs MAKERS.BIN OURS.BIN RECIPE.json");
const patch = JSON.parse(readFileSync(new URL("./patch.json", import.meta.url), "utf8")), maker = readFileSync(from);
const ours = Buffer.concat([maker, Buffer.from(Array.from({ length: patch.added }, (_, i) => (i * 73 + patch.build) & 255))]);
for (const { at, hex } of patch.changes) Buffer.from(hex, "hex").copy(ours, at);
writeFileSync(to, ours);
writeFileSync(recipe, JSON.stringify(makeRecipe(maker, ours, patch.version), null, 1) + "\n");
