/** What was tried on a real unit, and how: one table for the whole page. The labels beside the controls, Help's list and the README
 *  all come from it. A row becomes `unit: true` only after that part was done on a real unit THROUGH THE PAGE; a demo unit or an
 *  emulator doesn't count. Where new code sends the very same bytes as the code that was tried, it may stay (say so in `how`). */
export interface Claim {
  part: string;
  unit: boolean;
  /** on what, when, by which way; or what was done instead */
  how: string;
}
export type Claims = Readonly<Record<string, Claim>>;
/** As README rows. A test holds the README to them: `expect(claimRowsIn(readme)).toEqual(claimRows(CLAIMS))`. */
export const claimRows = (c: Claims) => Object.values(c).map((x) => `| ${x.part} | ${x.unit ? "yes" : "no"} | ${x.how} |`);
/** The rows of the table of claims in a README, all of them and no other table's: so that a row that the page doesn't make is found too. Throws if there
 *  is no such table, or more than one. */
export function claimRowsIn(readme: string): string[] {
  const lines = readme.split(/\r?\n/), heads = lines.flatMap((l, i) => (/^\|\s*Part\s*\|\s*On a real unit\s*\|\s*How\s*\|/.test(l) ? [i] : []));
  if (heads.length !== 1) throw new Error(`${heads.length} tables begin "| Part | On a real unit | How |": there must be one`);
  const rows = lines.slice((heads[0] ?? 0) + 2), end = rows.findIndex((l) => !l.startsWith("|"));
  return end < 0 ? rows : rows.slice(0, end);
}
