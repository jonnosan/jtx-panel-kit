/** DEVICE FILE: what was tried on a real unit, through this page, and how. The labels on the page, Help's table and the README's come from here (a test
 *  holds the README to it). A row becomes `unit: true` only after that part was done on a real unit through this page from its public address:
 *  "On our Example Box through this page from its public address, 27 Dec 2026: ...". The demo unit doesn't count. */
import type { InstallClaims, PanelClaims } from "jtx-panel-kit/app/words";

const NOT = "On the demo unit only";
export const CLAIMS = {
  connect: { part: "Connecting, a second tab, the cable pulled", unit: false, how: NOT },
  panel: { part: "The panel: keys and knobs from the page, display and lamps back", unit: false, how: NOT },
  notes: { part: "Notes from the page's keyboard", unit: false, how: NOT },
  install: { part: "Putting our firmware on", unit: false, how: NOT },
  back: { part: "Going back to the original firmware", unit: false, how: NOT },
  recovery: { part: "Installing again after one that was cut off", unit: false, how: NOT },
  firefox: { part: "Firefox", unit: false, how: "Not tried" },
} as const satisfies PanelClaims & InstallClaims;
