// A new panel, from the kit's example: a repo of its own that passes its typecheck, its tests, its build and the walk in Chrome before anything is
// written by hand, all but one row: C25 fails until the last of the example (EXAMPLE.BIN, example.com, a USB vendor of 0) has given way to the device's own.
//
//     node tools/new-panel.mjs NAME "Device name" [--dir PATH] [--accent "#8ab4ff"] [--maker "Maker"] [--wiki FOLDER] [--link]
//
//   NAME      small letters and digits: the folder, the repo jonnosan/NAME, and the address NAME.jamtronix.com
//   --dir     the new folder; left out: NAME, beside the kit
//   --accent  the page's one colour of its own
//   --wiki    the device's folder on wiki.jamtronix.com; left out: C25 fails until it stands in src/main.tsx
//   --link    install at once, with this clone of the kit linked in: for work on both, or while the kit's commit isn't pushed yet
//
// It writes into a new folder only, and never touches GitHub.
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { commitOf, git, HOME, json, KIT, link, lockEntry, pushed, write } from "./lib.mjs";

const args = process.argv.slice(2), stop = (why) => (console.error(`new-panel: ${why}`), process.exit(2));
const flag = (n) => args.includes(n) && args.splice(args.indexOf(n), 1).length > 0;
const take = (n, or) => {
  if (!args.includes(n)) return or;
  const [, v] = args.splice(args.indexOf(n), 2);
  return !v || v.startsWith("--") ? stop(`${n} needs a value`) : v;
};
const linked = flag("--link"), accent = take("--accent", "#8ab4ff").toLowerCase(), maker = take("--maker", "Example Instruments"), where = take("--dir", null), wiki = take("--wiki", "example-box");
const [name, device, ...more] = args;
if (!name || !device || more.length) stop('usage: new-panel.mjs NAME "Device name" [--dir PATH] [--accent "#hex"] [--maker "Maker"] [--wiki FOLDER] [--link]');
if (!/^[a-z][a-z0-9-]{0,40}[a-z0-9]$/.test(name)) stop(`"${name}" can't be a name: small letters, digits and hyphens, a letter first`);
// they go into code, HTML and Markdown as they are
for (const [what, x] of [["device name", device], ["maker", maker]]) if (!/^[\p{L}\p{N}][\p{L}\p{N} .+/-]{0,40}$/u.test(x)) stop(`the ${what} "${x}" has a sign in it that would break the files: letters, digits, spaces and . + - / only`);
if (!/^[a-z0-9-]+$/.test(wiki)) stop(`--wiki "${wiki}": the folder only, like a-station`);
if (!/^#[0-9a-f]{6}$/.test(accent)) stop(`--accent "${accent}": six hex digits, like #8ab4ff`);
const dir = resolve(where ?? join(dirname(KIT), name));
if (existsSync(dir)) stop(`${dir} is there already: nothing was written`);

const commit = commitOf("HEAD"), dirty = git(KIT, "status", "--porcelain") !== "";
/** letters that can be read on the accent colour */
const ink = (() => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(accent.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.18 ? "#0b0f16" : "#ffffff";
})();
/** "an Example Box", "a KP3+", "an MPC" */
const article = /^([aeiou]|[AEFHILMNORSX](?=[A-Z0-9]))/i.test(device) && !/^[fhlmnrsx](?=[a-z])/i.test(device) ? "an" : "a";
// one pass, the longest first, so that nothing is replaced twice
const WORDS = {
  "example-panel": name, "an Example Box": `${article} ${device}`, "Example Box": device, "EXAMPLE BOX": device.toUpperCase(), "Example Instruments": maker, "example-box": wiki,
  "%238ab4ff": `%23${accent.slice(1)}`, "#8ab4ff": accent, "#0c1a33": ink, KIT_COMMIT: commit,
};
const find = new RegExp(Object.keys(WORDS).join("|"), "g"), TEXT = /\.(tsx?|mjs|json|css|html|md|yml)$|CNAME$|\.gitignore$/;

const from = join(KIT, "example"), LEAVE = new Set(["dist", "node_modules", "shots"]);
mkdirSync(dirname(dir), { recursive: true });
cpSync(from, dir, { recursive: true, filter: (f) => !LEAVE.has(f.slice(from.length + 1)) && !f.endsWith(".DS_Store") });
const each = (d) => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? each(join(d, f)) : [join(d, f)]));
for (const f of each(dir)) if (TEXT.test(f)) writeFileSync(f, readFileSync(f, "utf8").replace(find, (x) => WORDS[x]));
// the example may stay an example; a panel may not
const list = join(dir, "checklist.json"), all = readFileSync(list, "utf8"), own = all.replace(/"C25": "[^"]*"/, "").replace(/\{\s*\}/, "{}");
if (own === all || Object.keys(JSON.parse(own).excused).length) throw new Error("example/checklist.json excuses another row than C25, or none");
writeFileSync(list, own);
writeFileSync(join(dir, "LICENSE"), readFileSync(join(KIT, "LICENSE"), "utf8"));

// the kit's own versions of everything, so that a panel is built with what the kit was tested with
const kit = json(join(KIT, "package.json")), lock = json(join(KIT, "package-lock.json"));
const head = { name, version: "0.1.0" }, deps = { "jtx-panel-kit": `${HOME}#${commit}`, preact: kit.dependencies.preact };
write(join(dir, "package.json"), {
  ...head, private: true, description: `Firmware and browser panel for the ${device}.`, license: "MIT", author: "Jonno Downes", type: "module",
  scripts: { dev: "vite", build: "npm run typecheck && vite build", test: "vitest run", typecheck: "tsc --noEmit -p .", recipe: "node firmware/build.mjs", walk: "npm run build && node node_modules/jtx-panel-kit/src/testing/checklist.mjs" },
  dependencies: deps, devDependencies: kit.devDependencies,
});
const packages = { ...lock.packages, "": { ...head, license: "MIT", dependencies: deps, devDependencies: kit.devDependencies }, "node_modules/jtx-panel-kit": lockEntry(commit) };
write(join(dir, "package-lock.json"), { ...head, lockfileVersion: lock.lockfileVersion, requires: true, packages: Object.fromEntries(Object.entries(packages).sort(([a], [b]) => (a < b ? -1 : 1))) });

git(dir, "init", "--quiet", "--initial-branch=main");
if (linked) link(dir);

console.log(`${dir}: a panel for the ${device}, on the kit at ${commit.slice(0, 7)}${linked ? ", with this clone of it linked in" : ""}. Nothing is committed yet.`);
if (dirty) console.log("The kit has changes that aren't committed: the panel's files have them, the pinned commit doesn't.");
if (!pushed(commit)) console.log(`The kit's commit isn't pushed, as far as this clone knows. Until it is, \`npm ci\` can't install it${linked ? "" : " (--link takes this clone)"}.`);
console.log(`
  cd ${dir}
${linked ? "" : "  npm ci\n"}  npm run typecheck && npm test && npm run walk

Then, in this order: src/device.ts and src/demo.ts (the messages, and a pretend unit that behaves as the real one does, with sound if it makes any),
src/panel.json (drawn from photos), firmware/ and src/pretend.ts and src/install.ts, src/words.tsx, INSTALL.md, README.md, src/claims.ts, and \`THIS\` at the
top of tests/page.test.ts. The README of the kit lists them (D1 to D9).

One row of the walk fails until the page is this device's own: C25, which names every place where ${maker === "Example Instruments" ? '"Example Instruments", ' : ""}EXAMPLE.BIN, example.com${wiki === "example-box" ? ", the wiki folder example-box" : ""} and the
USB vendor 0 still stand. It can't know the rest: the display's texts, the SysEx header, the CC table, the keys of the update mode.`);
