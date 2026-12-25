/** The MIDI log as a view: both directions, time, meaning in words and hex, newest first. Regular polling is counted and listed
 *  only when asked; a group (a transfer) is one counting line. Clear, and Copy as text for a bug report, headed by `about()`
 *  (the page's version, the unit's firmware, the browser). Nothing is downloaded. */
import { useEffect, useReducer, useState } from "preact/hooks";
import { hex, type Log } from "../core/log.js";
import type { Report } from "../core/report.js";
import { BugReport } from "./Links.js";

const clock = (t: number) => new Date(t).toTimeString().slice(0, 8) + "." + String(t % 1000).padStart(3, "0");
const line = (e: Log["entries"][number]) => `${clock(e.time)} ${e.dir === "out" ? "to unit  " : "from unit"} ${hex(e)}  ${e.text}`;

export function LogView({ log, about, report, what = "the unit's screen and lights" }: { log: Log; about: () => string; report?: () => Report; what?: string }) {
  const [, again] = useReducer((n: number) => n + 1, 0);
  const [polls, setPolls] = useState(log.all);
  const [copied, setCopied] = useState("");
  useEffect(() => {
    const off = log.subscribe(() => again(0));
    const t = setInterval(() => again(0), 500);
    return () => (off(), clearInterval(t));
  }, [log]);
  const all = log.entries.filter((e) => polls || !e.poll);
  const copy = async () => {
    const text = `${about()}\n${navigator.userAgent}\n${log.pollCount} regular reads${polls ? "" : " not listed"}\n\n${all.map(line).join("\n")}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(`Copied ${all.length} lines`);
    } catch {
      setCopied("The browser did not allow copying");
    }
    setTimeout(() => setCopied(""), 2500);
  };
  return (
    <>
      <h2>What goes over the cable</h2>
      <p class="muted">What this page sends and what the unit answers. The page doesn't hear what other devices send to the unit.</p>
      <div class="row">
        <label class="check"><input id="polls" type="checkbox" checked={polls} onChange={(e) => setPolls((log.all = e.currentTarget.checked))} /> Show the regular reading too</label>
        <button id="log-clear" onClick={() => log.clear()}>Clear</button>
        <button id="log-copy" onClick={() => void copy()}>Copy</button>
        {report && <BugReport about={report} />}
        <span class="muted" role="status">{copied}</span>
      </div>
      <p class="muted" id="poll-count">Regular reading of {what}: <b>{log.pollCount.toLocaleString("en")}</b> messages{polls ? ", listed from now on" : ", counted but not listed"}. Kept: {log.size.toLocaleString("en")} of {log.maxBytes.toLocaleString("en")} bytes.</p>
      {all.length === 0 ? <p>Nothing yet. Start the demo unit, press a key, and look here again.</p> : (
        <ol class="log">
          {[...all].reverse().slice(0, 300).map((e) => (
            <li key={e.n} class={e.dir}>
              <time>{clock(e.time)}</time><b>{e.dir === "out" ? "→" : "←"}</b><span>{e.text}</span><code>{hex(e, 26)}</code>
            </li>
          ))}
        </ol>
      )}
      <p class="muted">→ to the unit, ← from the unit, newest first. Of a long message the start and the size are kept, and of file or firmware blocks only their header. The oldest lines go when the log is full.</p>
    </>
  );
}
