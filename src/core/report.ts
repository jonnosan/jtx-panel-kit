/** Report a bug: a new issue on GitHub in a new tab, with what we always ask for filled in. The owner sees all of it there
 *  before anything is sent. Give no port names and no serial numbers. Issues must be switched on in the repo. */
export interface Report {
  /** the public repo, "owner/name" */
  repo: string;
  /** the page and its version */
  page: string;
  /** the firmware that answered, in words, or "no unit connected" */
  firmware: string;
  browser?: string;
}
export function reportUrl({ repo, page, firmware, browser = globalThis.navigator?.userAgent ?? "unknown" }: Report): string {
  const body = [
    "**What happened:**", "", "",
    "**What I expected:**", "", "",
    "**What I did, step by step:**", "", "",
    "**MIDI log** (on the page: the MIDI log tab, copy it there, paste it here):", "", "",
    "---", `Page: ${page}`, `Firmware: ${firmware}`, `Browser: ${browser}`,
  ].join("\n");
  return `https://github.com/${repo}/issues/new?body=${encodeURIComponent(body)}`;
}
