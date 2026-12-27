import { defineConfig } from "vitest/config";
import { panel } from "jtx-panel-kit/build/vite.mjs";

export default defineConfig(panel(import.meta.url));
