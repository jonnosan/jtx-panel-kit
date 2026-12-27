/** Steps in order, the open one unfolded in its place: done ones can be gone back to, later ones wait. Which step is open, what it still
 *  lacks and whether anything may be clicked is the page's to know.
 *
 *  Ids that it takes, and that the page's own parts must not have: `step-ID` for each step's `<li>`, `step` for the open one's body, and
 *  `back`, `next`, `missing` below it. They stay as they are, since pages and their tests use them. So a step called "send" and a button
 *  with the id "step-send" clash: `getElementById` and a test's `#step-send` find the first, the whole step. */
import type { ComponentChildren } from "preact";

export interface StepInfo {
  id: string;
  name: string;
  /** said at the right of a finished step */
  note?: string;
  /** passed over without having been done: no tick */
  skipped?: boolean;
}
export function Steps({ steps, at, busy, missing = "", go, next, extra, open, headId, foot, children }: {
  steps: readonly StepInfo[]; at: string; busy: boolean;
  /** why Next is shut, or "" */
  missing?: string;
  /** back to an earlier step, or to any that is `open` */
  go(id: string): void;
  next?(): void;
  /** beside Next */
  extra?: ComponentChildren;
  /** "": this step may be gone to from here; else why not. Left out: only those before the open one */
  open?: (id: string) => string;
  headId?: (id: string) => string;
  /** in place of Back and Next */
  foot?: ComponentChildren;
  children: ComponentChildren;
}) {
  const here = steps.findIndex((s) => s.id === at), last = here === steps.length - 1;
  return (
    <ol class="steps">
      {steps.map((s, i) => {
        const done = i < here && !s.skipped;
        return (
          <li key={s.id} id={`step-${s.id}`} tabIndex={-1} class={`${i === here ? "on" : done ? "done" : i < here ? "" : "later"}${i !== here && open?.(s.id) ? " shut" : ""}`} data-step={s.id} {...(i === here ? { "aria-current": "step" as const } : {})}>
            <button class="head" {...(headId ? { id: headId(s.id) } : {})} disabled={open ? !!open(s.id) : i >= here || busy} title={open?.(s.id) || undefined} onClick={() => go(s.id)}><b class="n">{done ? "✓" : i + 1}</b><span>{s.name}</span>{done && <small>{s.note ?? "done"}</small>}</button>
            {i === here && (
              <div class="body" id="step">
                {children}
                {foot ?? <div class="row end">
                  <button id="back" disabled={here === 0 || busy} onClick={() => go(steps[here - 1]?.id ?? at)}>Back</button>
                  {!last && <button class="main" id="next" disabled={busy || !!missing} aria-describedby="missing" onClick={next}>Next</button>}
                  <span class="mute" id="missing">{!last && missing ? `First: ${missing}` : ""}</span>
                  {extra}
                </div>}
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );
}
