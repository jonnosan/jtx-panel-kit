/** The step that sends: the button, how far it is, stopping (asked twice), and how it ended. The words about the unit are the device's. */
import type { ComponentChildren } from "preact";
import type { SendJob, SendState } from "../install/job.js";

/** The browser can't say whether another tab is sending (`SendJob.unsure`). In place of everything else that a view would say of the unit: it may be written to
 *  just now, and must not be switched off. It never says when it may be: what still stands is said once this is closed. */
export const Unsure = ({ sure, children }: { sure(): void; children?: ComponentChildren }) => <div class="warn" role="alert" id="unsure"><p><b>Leave the unit's power on.</b> The browser couldn't tell whether another tab of this page is sending a firmware, so nothing was sent from here.</p><p>Look at your other tabs and windows. If one is sending, go on there. If none is, say so here: the page then goes on.</p><p>Does this come back each time? Then this browser can't do it: once no tab is sending, close them all and open the page in another browser.</p>{children}<button id="unsure-ok" onClick={sure}>No other tab is sending</button></div>;

type Failed = Extract<SendState, { is: "failed" }>;
export function Sending({ job, of, ready, label, send, stopMeans, none, running, done, stuck, held, failed }: {
  job: SendJob;
  of: number;
  /** it can be sent now */
  ready: boolean;
  label: string;
  send(): void;
  /** what stopping now would leave, in words. Left out: it can't be stopped */
  stopMeans?: (confirmed: number) => string;
  /** before it begins: how long it takes, what the unit will show */
  none: ComponentChildren;
  running: (confirmed: number, of: number) => string;
  done: ComponentChildren;
  /** what to do when nothing has moved for two minutes */
  stuck?: ComponentChildren;
  /** for units whose power must stay on after some failures: how long to wait and what to look for */
  held?: { why: ComponentChildren; well: string; else: string };
  failed: (s: Failed) => ComponentChildren;
}) {
  // whatever this tab showed before: a unit is being written to, and nothing here may say that its power can be cut
  if (job.elsewhere && job.state.is !== "running" && !job.held)
    return <div role="status" id="send-state"><div class="warn" id="elsewhere"><p><b>Another tab of this page is sending a firmware. Leave the unit's power on</b>, and go on in that tab.</p></div></div>;
  if (job.unsure && job.state.is !== "running" && !job.held) return <Unsure sure={() => job.sure()} />;
  // where a check at the end failed everything went in, whatever a sender of the page's own calls confirmed
  const s = job.state, at = s.is === "done" || (s.is === "failed" && s.unsound) ? of : s.is === "running" || s.is === "failed" ? s.confirmed : 0;
  return (
    <>
      <div class="row">
        {(s.is === "none" || s.is === "running") && <button class="main" id="send" disabled={!ready || s.is === "running"} onClick={send}>{s.is === "running" ? "Sending…" : label}</button>}
        {s.is === "running" && stopMeans && !job.stopping && <button id="stop" onClick={() => job.stop(null)}>Stop…</button>}
      </div>
      {s.is === "running" && stopMeans && job.stopping && (
        <div class="warn" id="sure"><p>{stopMeans(s.confirmed)}</p>
          <div class="row"><button class="main" id="keep" onClick={() => job.stop(false)}>Keep going</button><button id="stop-sure" onClick={() => job.stop(true)}>Stop it</button></div></div>
      )}
      {/* a page that was loaded again can't know how far it got */}
      {!(s.is === "failed" && s.cutOff) && <progress max={of} value={at} aria-label="Confirmed" />}
      <div role="status" id="send-state">
        {s.is === "none" && <p class="mute">{none}</p>}
        {s.is === "running" && <p>{running(s.confirmed, s.of)}</p>}
        {s.is === "running" && job.stalled && stuck && <div class="warn" id="stuck"><p><b>Nothing has moved for two minutes.</b></p>{stuck}</div>}
        {s.is === "done" && <p class="good">✓ {done}</p>}
        {s.is === "failed" && job.held && (
          <div class="warn" id="keep-on"><p class="bad">{s.why}</p>{held?.why ?? <p><b>Leave the unit's power on.</b> It may still be writing. Wait five minutes, then say what it did.</p>}
            <div class="row"><button class="main" id="held-end" onClick={() => job.release(true)}>{held?.well ?? "It finished"}</button><button id="held-else" onClick={() => job.release(false)}>{held?.else ?? "Five minutes have passed, and it hasn't"}</button>{s.cutOff && <button id="held-starts" onClick={() => job.release("starts")}>It starts normally</button>}</div></div>
        )}
        {s.is === "failed" && !job.held && (s.refused
          ? <div id="elsewhere"><p class="bad">{s.why}</p><p>That tab isn't sending any more. Look there how it ended.</p><button id="elsewhere-ok" onClick={() => job.reset()}>Close this</button></div>
          : failed(s))}
      </div>
    </>
  );
}
