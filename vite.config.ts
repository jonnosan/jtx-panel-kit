import { defineConfig, type Plugin } from "vitest/config";

// One app at a time: APP=sr18 vite build makes dist/sr18/. The default is ave100.
const APP = process.env.APP ?? "ave100";

// The policy goes into the built page only (the dev server needs a websocket for reloads). connect-src 'none': the page never
// fetches anything once loaded. worker-src 'self': the timer worker (src/core/timer.ts); without it the browser refuses the
// worker and the page falls back to its own timers, which a hidden tab slows down.
const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; worker-src 'self'; connect-src 'none'; base-uri 'none'; form-action 'none'; object-src 'none'";
const csp = (): Plugin => ({
  name: "csp-meta",
  apply: "build",
  transformIndexHtml: (html) => html.replace('<meta charset="utf-8" />', `<meta charset="utf-8" />\n    <meta http-equiv="Content-Security-Policy" content="${CSP}" />`),
});

export default defineConfig({
  root: process.env.VITEST ? "." : `apps/${APP}`,
  base: "./",
  plugins: [csp()],
  oxc: { jsx: { runtime: "automatic", importSource: "preact" } },
  worker: { format: "es" },
  build: { target: "es2022", outDir: `../../dist/${APP}`, emptyOutDir: true, sourcemap: false, assetsInlineLimit: 0, modulePreload: { polyfill: false } },
  test: { include: ["tests/**/*.test.{ts,tsx}"], environment: "node" },
});
