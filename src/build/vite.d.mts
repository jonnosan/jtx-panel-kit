import type { UserConfig } from "vitest/config";
export declare const POLICY: string;
export declare function panel(here: string, o?: { policy?: string; notices?: string; demoOnly?: boolean; files?: Readonly<Record<string, string>> }): UserConfig;
