// The build every panel shares: the content policy, the licences beside the page, the version with its commit, and what Preact and the kit
// need. In a panel's vite.config.ts:
//
//     import { defineConfig } from "vitest/config";
//     import { panel } from "jtx-panel-kit/build/vite.mjs";
//     export default defineConfig(panel(import.meta.url));
//
// Plain JavaScript, since Node loads it from node_modules as it is.
import { execSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

// Once loaded, the page fetches nothing. worker-src: the kit's timer worker, which keeps time in a hidden tab. blob: pictures and sounds the
// page itself makes.
export const POLICY = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; worker-src 'self'; connect-src 'none'; base-uri 'none'; form-action 'none'; object-src 'none'";

/** @param {string} here the config's own import.meta.url @param {{ policy?: string, notices?: string, demoOnly?: boolean }} [o]
 *  `demoOnly`: for the single file (single.mjs), which has the demo unit and no way to a real one: the page sees `__DEMO_ONLY__` */
export function panel(here, { policy = POLICY, notices = "./THIRD-PARTY.md", demoOnly = false } = {}) {
  const file = (f) => new URL(f, here), read = (f) => readFileSync(file(f), "utf8");
  const version = JSON.parse(read("./package.json")).version;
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
        name: "panel-licences",
        apply: "build",
        generateBundle() {
          if (!existsSync(file(notices))) throw new Error(`${notices}: the licences of what is in the page must go with it`);
          const kit = readFileSync(new URL("../../LICENSE", import.meta.url), "utf8").replace(/^(?=.)/gm, "    ");
          this.emitFile({ type: "asset", fileName: "THIRD-PARTY.txt", source: `${read(notices).trimEnd()}\n\n## jtx-panel-kit's licence, and this page's\n\n${kit}` });
        },
      },
    ],
    oxc: { jsx: { runtime: "automatic", importSource: "preact" } },
    worker: { format: "es" },
    build: { target: "es2022", outDir: demoOnly ? "dist/demo-parts" : "dist", emptyOutDir: true, sourcemap: false, assetsInlineLimit: 0, modulePreload: { polyfill: false } },
    test: { include: ["tests/**/*.test.{ts,tsx}"], environment: "node" },
  };
}
