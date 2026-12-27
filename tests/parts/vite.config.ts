import { defineConfig } from "vitest/config";
import { panel } from "../../src/build/vite.mjs";

const base = panel(import.meta.url, { files: { "files/": "./dsp/*.txt" } });
export default defineConfig({ ...base, build: { ...base.build, outDir: "../../dist/parts" } });
