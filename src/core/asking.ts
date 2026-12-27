/** A question to the owner before something that can't be undone, asked in the page (app/Question.tsx draws it) and awaited:
 *
 *      if (!(await asking.ask({ lines: ["Send all programs?", "What is stored in the unit is overwritten."], yes: "Send", no: "Leave them" }))) return;
 *      // time has passed: look again whether it is still the same unit, and still free
 *
 *  One at a time: a second question answers the first with no. If what it was about goes away, answer it with `answer(false)`. */
export interface Question {
  /** the question itself first, then what the owner should know */
  lines: readonly string[];
  /** what the button does, not "OK" */
  yes: string;
  no: string;
  /** something else that may be done first, as often as the owner likes (saving a copy) */
  extra?: { label: string; act(): void };
}
export class Asking {
  now: Question | null = null;
  private reply: ((yes: boolean) => void) | null = null;
  /** @param tell draw the page again */
  constructor(private readonly tell: () => void) {}
  ask(q: Question): Promise<boolean> {
    this.reply?.(false);
    this.now = q;
    return new Promise((r) => {
      this.reply = r;
      this.tell();
    });
  }
  answer(yes: boolean) {
    const r = this.reply;
    if (!r) return;
    this.now = this.reply = null;
    this.tell();
    r(yes);
  }
}
