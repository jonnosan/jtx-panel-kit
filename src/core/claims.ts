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
/** As README rows, so that a test can hold the README to the table. */
export const claimRows = (c: Claims) => Object.values(c).map((x) => `| ${x.part} | ${x.unit ? "yes" : "no"} | ${x.how} |`);
