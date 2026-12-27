/** Steps in order, the open one unfolded in its place: done ones can be gone back to, later ones wait. Which step is open, what it still
 *  lacks and whether anything may be clicked is the page's to know. */
import type { ComponentChildren } from "preact";

export interface StepInfo {
  id: string;
  name: string;
  /** said at the right of a finished step */
  note?: string;
  /** passed over without having been done: no tick */
  skipped?: boolean;
}
export function Steps({ steps, at, busy, missing, go, next, extra, children }: {
  steps: readonly StepInfo[]; at: string; busy: boolean;
  /** why Next is shut, or "" */
  missing: string;
  /** back to an earlier step */
  go(id: string): void;
  next(): void;
  /** beside Next */
  extra?: ComponentChildren;
  children: ComponentChildren;
}) {
  const here = steps.findIndex((s) => s.id === at), last = here === steps.length - 1;
  return (
    <ol class="steps">
      {steps.map((s, i) => {
        const done = i < here && !s.skipped;
        return (
          <li key={s.id} class={i === here ? "on" : done ? "done" : i < here ? "" : "later"} {...(i === here ? { "aria-current": "step" as const } : {})}>
            <button class="head" disabled={i >= here || busy} onClick={() => go(s.id)}><b class="n">{done ? "✓" : i + 1}</b><span>{s.name}</span>{done && <small>{s.note ?? "done"}</small>}</button>
            {i === here && (
              <div class="body" id="step">
                {children}
                <div class="row end">
                  <button id="back" disabled={here === 0 || busy} onClick={() => go(steps[here - 1]?.id ?? at)}>Back</button>
                  {!last && <button class="main" id="next" disabled={busy || !!missing} aria-describedby="missing" onClick={next}>Next</button>}
                  <span class="mute" id="missing">{!last && missing ? `First: ${missing}` : ""}</span>
                  {extra}
                </div>
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );
}
