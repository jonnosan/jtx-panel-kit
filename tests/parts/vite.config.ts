import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
import { panel } from "../../src/build/vite.mjs";

const base = panel(import.meta.url, { files: { "files/": "./dsp/*.txt" } });
export default defineConfig({ ...base, build: { ...base.build, outDir: "../../dist/parts", rolldownOptions: { input: ["index.html", "routes.html", "soundcode.html"].map((f) => fileURLToPath(new URL(f, import.meta.url))) } } });
