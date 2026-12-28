// Walks a panel's built page in Chrome and holds it to the list of what every page must have (checklist.py has the rows). From a panel's folder, after
// `npm run build`:
//
//     node node_modules/jtx-panel-kit/src/testing/checklist.mjs [FOLDER] [--shots FOLDER] [--only C8,C22]
//
// It needs Chrome, and uv (or a python3 that has playwright). No MIDI, USB or HID device is ever reached: the browser's ways to them are replaced in
// every page it opens. The page's own demo unit is put behind a pretend MIDI port, so that connecting, a second tab, a pulled cable and letting go are
// tried the way a real unit has them. The panel's `checklist.json` says:
//
//     "unit": "src/demo.ts#DemoUnit"    its demo unit: a class whose `new` without arguments has our firmware (send, listen, start)
//     "port": "Example Box"             what the unit's MIDI port is called
//     "originalAnswers": true            as in the page's words: the causes of no answer then needn't name the original firmware
//     "hold": [{ "key": "KeyD" or "press": ".panel [data-code='2']", "shift": true, "tab": "play", "down": "^90", "up": "^80" }]
//                                       what the page can hold down, and the messages (hex, a regular expression) that begin and end it. `shift`: with
//                                       Shift it stays down when the hand goes, until Disconnect or the page's end
//     "firmware": { "practise": "#fw-demo", "pull": "#fw-accident", "back": "#way-off", "steps": { "find": ["#fw-find"] },
//                   "shut": ["backup"], "open": { "own": "why this step asks for nothing" } }
//                                       only what differs from this. `steps`: what to click in a step that doesn't open by its boxes and buttons alone.
//                                       The steps risk, own, file, find and send must begin with Next shut. `shut`: these too; `open`: this one needn't
//     "excused": { "C18": "why this row can't be on this page" }
//                                       anything else that is missing fails
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite";

const args = process.argv.slice(2), take = (name) => (args.includes(name) ? args.splice(args.indexOf(name), 2)[1] : "");
const shots = take("--shots"), only = take("--only"), dir = resolve(args[0] ?? "."), here = dirname(fileURLToPath(import.meta.url));
const stop = (why) => (console.error(`checklist: ${why}`), process.exit(2));
if (!existsSync(join(dir, "dist/index.html"))) stop(`no built page in ${dir}/dist: npm run build first`);
if (!existsSync(join(dir, "checklist.json"))) stop(`no checklist.json in ${dir}. What goes in it is at the top of ${fileURLToPath(import.meta.url)}`);
const config = JSON.parse(readFileSync(join(dir, "checklist.json"), "utf8"));
const [file, name] = (config.unit ?? "").split("#");
if (!file || !name || !existsSync(join(dir, file))) stop('checklist.json: "unit" must name the demo unit, as "src/demo.ts#DemoUnit"');

const ENTRY = "\0unit";
const made = await build({
  root: dir, configFile: false, logLevel: "error", resolve: { dedupe: ["preact"] }, oxc: { jsx: { runtime: "automatic", importSource: "preact" } },
  define: { __BUILD__: '"checklist"', __VERSION__: '"0"', __DEMO_ONLY__: "false" },
  plugins: [{ name: "unit", enforce: "pre", resolveId: (id) => (id === ENTRY || id.endsWith("checklist-unit.js") ? ENTRY : null), load: (id) => (id === ENTRY ? `import { ${name} } from ${JSON.stringify(join(dir, file))}; globalThis.__demoUnit = () => new ${name}();` : null) }],
  build: { write: false, target: "es2022", minify: false, lib: { entry: "checklist-unit.js", formats: ["iife"], name: "__unit" } },
});
const code = (Array.isArray(made) ? made : [made]).flatMap((m) => m.output).filter((o) => o.type === "chunk").map((o) => o.code).join("\n");
let pack = dir;
while (!existsSync(join(pack, "package.json"))) pack = dirname(pack);
// no worker: the page's policy would refuse one that isn't the page's, and say so in the console
const input = JSON.stringify({ dir, config, only: only.split(",").filter(Boolean), shots: shots && resolve(shots), version: JSON.parse(readFileSync(join(pack, "package.json"), "utf8")).version, unit: `((Worker) => {\n${code}\n})(undefined);` });
const script = join(here, "checklist.py"), has = (cmd, ...a) => spawnSync(cmd, a, { stdio: "ignore" }).status === 0;
const run = has("python3", "-c", "import playwright") ? ["python3", script] : has("uv", "--version") ? ["uv", "run", "--no-project", "--with", "playwright==1.66.1", "python", script] : stop("it needs uv (https://docs.astral.sh/uv/), or a python3 with playwright");
process.exit(spawnSync(run[0], run.slice(1), { input, stdio: ["pipe", "inherit", "inherit"] }).status ?? 1);
