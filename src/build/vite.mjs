// The build every panel shares: the content policy, the licences beside the page, the version with its commit, and what Preact and the kit
// need. In a panel's vite.config.ts:
//
//     import { defineConfig } from "vitest/config";
//     import { panel } from "jtx-panel-kit/build/vite.mjs";
//     export default defineConfig(panel(import.meta.url));
//
// Plain JavaScript, since Node loads it from node_modules as it is.
import { execSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// Once loaded, the page fetches nothing. worker-src: the kit's timer worker, which keeps time in a hidden tab. blob: pictures and sounds the
// page itself makes.
export const POLICY = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; worker-src 'self'; connect-src 'none'; base-uri 'none'; form-action 'none'; object-src 'none'";

/** @param {string} here the config's own import.meta.url @param {{ policy?: string, notices?: string, demoOnly?: boolean, files?: Record<string, string> }} [o]
 *  `demoOnly`: for the single file (single.mjs), which has the demo unit and no way to a real one: the page sees `__DEMO_ONLY__`.
 *  `files`: files of the repo that have an address of their own, without a copy in public/: `{ "dsp/": "./dsp/*.syx", "patch.syx": "./out/a.syx" }`.
 *  An address that ends in "/" is a folder, and its files keep their names; the `*` stands for any part of a file's name. Nothing there: the
 *  build fails. They are not in the single file */
export function panel(here, { policy = POLICY, notices = "./THIRD-PARTY.md", demoOnly = false, files = {} } = {}) {
  const file = (f) => new URL(f, here), read = (f) => readFileSync(file(f), "utf8");
  // its own, or that of a folder above it: a page that is part of a bigger repo has none
  let pack = file("./package.json");
  while (!existsSync(pack) && new URL("../package.json", pack).href !== pack.href) pack = new URL("../package.json", pack);
  const version = JSON.parse(readFileSync(pack, "utf8")).version;
  const statics = () => demoOnly ? new Map() : new Map(Object.entries(files).flatMap(([to, from]) => found(file, to, from)));
  let commit = "";
  try {
    commit = ` (${execSync("git rev-parse --short HEAD", { cwd: file("."), stdio: ["ignore", "pipe", "ignore"] }).toString().trim()})`;
  } catch {
    // not a clone: the version alone
  }
  return {
    base: "./", // the same build works at the address, under /next/ and from a disk
    define: { __VERSION__: JSON.stringify(version), __BUILD__: JSON.stringify(version + commit), __DEMO_ONLY__: JSON.stringify(demoOnly) },
    resolve: { dedupe: ["preact"] },
    // while a page is worked on together with the kit, node_modules/jtx-panel-kit may be a link to a folder outside the page's
    server: { fs: { allow: [fileURLToPath(file(".")), fileURLToPath(new URL("../..", import.meta.url))] } },
    plugins: [
      {
        name: "panel-policy",
        apply: "build", // the dev server needs a websocket
        transformIndexHtml(html) {
          const out = html.replace('<meta charset="utf-8" />', `<meta charset="utf-8" />\n    <meta http-equiv="Content-Security-Policy" content="${policy}" />`);
          if (out === html) throw new Error("index.html: no place for the content policy");
          return out;
        },
      },
      {
        name: "panel-files",
        generateBundle() {
          for (const [fileName, from] of statics()) this.emitFile({ type: "asset", fileName, source: readFileSync(from) });
        },
        // the dev server has them at the same addresses
        configureServer(server) {
          server.middlewares.use((q, answer, next) => {
            const from = statics().get(decodeURIComponent((q.url ?? "").split("?")[0]).slice(1));
            if (!from) return next();
            answer.setHeader("Content-Type", "application/octet-stream");
            answer.end(readFileSync(from));
          });
        },
      },
      {
        name: "panel-licences",
        apply: "build",
        generateBundle(_, bundle) {
          if (!existsSync(file(notices))) throw new Error(`${notices}: the licences of what is in the page must go with it`);
          const kit = readFileSync(new URL("../../LICENSE", import.meta.url), "utf8").replace(/^(?=.)/gm, "    ");
          // what the kit itself has from others goes along where a page uses it (chips/): nobody has to think of it
          const ids = Object.values(bundle).flatMap((c) => (c.type === "chunk" ? c.moduleIds : [])), chips = new Set(ids.flatMap((id) => /\/src\/chips\/([\w-]+)\//.exec(id.replaceAll("\\", "/"))?.[1] ?? []));
          const others = [...chips].map((c) => new URL(`../chips/${c}/THIRD-PARTY.md`, import.meta.url)).filter((f) => existsSync(f)).map((f) => `\n\n${readFileSync(f, "utf8").trimEnd()}`).join("");
          this.emitFile({ type: "asset", fileName: "THIRD-PARTY.txt", source: `${read(notices).trimEnd()}${others}\n\n## jtx-panel-kit's licence, and this page's\n\n${kit}` });
        },
      },
    ],
    oxc: { jsx: { runtime: "automatic", importSource: "preact" } },
    worker: { format: "es" },
    build: { target: "es2022", outDir: demoOnly ? "dist/demo-parts" : "dist", emptyOutDir: true, sourcemap: false, assetsInlineLimit: 0, modulePreload: { polyfill: false } },
    // the machine that publishes a page is slower than its owner's: a test at its time limit there would keep the page from going out
    test: { include: ["tests/**/*.test.{ts,tsx}"], environment: "node", testTimeout: 120_000 },
  };
}

/** One line of `files`: [address, URL of the file] for each. */
function found(file, to, from) {
  const cut = from.lastIndexOf("/") + 1, folder = from.slice(0, cut) || "./", [head, tail, more] = from.slice(cut).split("*");
  if (/^\/|\.\./.test(to) || more !== undefined || from.slice(0, cut).includes("*")) throw new Error(`files: "${to}": "${from}" can't be read`);
  if (tail === undefined) {
    if (!existsSync(file(from))) throw new Error(`files: ${from} isn't there`);
    return [[to.endsWith("/") ? to + head : to, file(from)]];
  }
  if (!to.endsWith("/")) throw new Error(`files: "${to}" must end in "/" to hold ${from}`);
  const names = readdirSync(file(folder)).filter((n) => !n.startsWith(".") && n.length >= head.length + tail.length && n.startsWith(head) && n.endsWith(tail)).sort();
  if (!names.length) throw new Error(`files: ${from} finds nothing`);
  return names.map((n) => [to + n, new URL(encodeURIComponent(n), file(folder))]);
}
