/** The "Sound code" tab: programs of ours for the sound chip, one of the owner's own from a file with what the checks found, the running one's controls, the way
 *  back, and whatever this device has besides. `code` is soundcode/code's `SoundCode`; the page draws again when it tells. The look: `import "jtx-panel-kit/style/soundcode.css"`.
 *
 *      <SoundCodeView code={m.code} title="Sound code" mark={(p) => <Untested of={CLAIMS[p.id]} />} within={(p) => p.id === "speech" && <Speech m={m} />}>
 *        <Waves m={m} />
 *      </SoundCodeView> */
import type { ComponentChildren } from "preact";
import { saveFile } from "../files/save.js";
import { type Entry, runsWords, type SoundCode } from "../soundcode/code.js";
import { type Control, controlPosition, controlValue, type Finding, type Kinds, sayValue } from "../soundcode/program.js";
import { FilePick } from "./FilePick.js";

export interface SoundCodeProps<P extends Entry, X> {
  code: SoundCode<P, X>;
  title?: string;
  /** under the title: what this is, and where to read how a program is written */
  intro?: ComponentChildren;
  /** beside a program's name: `<Untested>` */
  mark?(p: P): ComponentChildren;
  /** the device's own, inside a program's card */
  within?(p: P): ComponentChildren;
  /** under the button that takes a file: what may be in it */
  aboutFiles?: ComponentChildren;
  /** the device's own cards, at the end */
  children?: ComponentChildren;
}
export function SoundCodeView<P extends Entry, X>({ code, title = "Sound code", intro, mark, within, aboutFiles, children }: SoundCodeProps<P, X>) {
  const { device: d, now, running, said, file } = code, noLoad = code.why("load"), noBack = code.why("back"), r = code.runs;
  const card = (p: P, more?: ComponentChildren) => {
    const f = d.save?.(p) ?? null, noStore = code.why("store");
    return (
      <section class="card" key={p.id} data-program={p.id}>
        <h2>{p.name} {mark?.(p)}</h2>
        {p.about && <p>{p.about}</p>}
        {more}
        <div class="row">
          <button class="main" data-do="load" disabled={!!noLoad} title={noLoad || undefined} onClick={() => void code.load(p)}>{running?.id === p.id ? "Load it again" : "Load"}</button>
          {d.store && <button data-do="store" disabled={!!noStore} title={noStore || undefined} onClick={() => void code.store(p)}>{d.store.label}</button>}
          {f && <button data-do="save" onClick={() => saveFile(f.name, f.bytes)}>Save as a file</button>}
        </div>
        {within?.(p)}
      </section>
    );
  };
  return (
    <>
      <h1>{title}</h1>
      {intro}
      <section class="card" id="sc-now">
        <p>Runs now: <b id="sc-runs">{r ? runsWords(r, d.stock) : "no unit is connected"}</b></p>
        {now ? (
          <div id="sc-job">
            <progress max={1} value={now.share} aria-label={now.why} />
            <p id="sc-step">{now.back ? "Something went wrong, or it was stopped. " : ""}{now.words || now.why}{now.of ? `: ${now.done} of ${now.of}` : ""}. Leave this page open and the unit on.</p>
            {now.canStop && <button id="sc-stop" onClick={() => code.stop()}>Stop</button>}
          </div>
        ) : (
          <div class="row"><button id="sc-back" disabled={!!noBack} onClick={() => void code.back()}>Back to {d.stock}</button></div>
        )}
        <div role="status" id="sc-said">{said && <p class={said.bad ? "bad" : "good"}>{said.text}</p>}</div>
        {!now && noLoad && <p id="sc-why">{noLoad}</p>}
        <p class="mute">{d.lost}</p>
        {running && !!running.controls?.length && d.set && (
          <>
            <h3>{running.name}: its controls</h3>
            <div class="sc-controls">{running.controls.map((c) => <OneControl key={c.id} c={c} kinds={d.kinds ?? {}} value={code.value(running, c)} off={!!now} set={(v) => code.set(running, c, v)} />)}</div>
            <button class="small" id="sc-reset" disabled={!!now} onClick={() => code.reset(running)}>Back to the starting values</button>
          </>
        )}
      </section>
      {d.programs.map((p) => card(p))}
      {d.files && (
        <section class="card" id="sc-own">
          <h2>A program of your own</h2>
          <div class="row"><FilePick id="sc-file" accept={d.files.accept} take={(f) => void code.open(f)}>Choose a file</FilePick></div>
          {aboutFiles}
          {file && <p id="sc-file-said" role="status">{file.name}: {file.program ? file.warnings.length ? "it can be loaded, but look at these:" : "checked, nothing wrong was found." : "it can't be used:"}</p>}
          {file && <Findings errors={file.errors} warnings={file.warnings} />}
          {d.store && <p class="mute">{d.store.about}</p>}
        </section>
      )}
      {file?.program && card(file.program)}
      {children}
    </>
  );
}

/** What the checks found, in words. `go`: shows that line of the source text, where a page has an editor. */
export const Findings = ({ errors, warnings, go }: { errors: readonly Finding[]; warnings: readonly Finding[]; go?(line: number): void }) => (
  <ul class="sc-findings">{([["error", errors], ["warning", warnings]] as const).flatMap(([kind, list]) => list.map((f, i) => (
    <li key={kind + i} class={kind}><b>{kind === "error" ? "Error" : "Warning"}</b>{" "}
      {f.line ? <>{go ? <button class="link" onClick={() => go(f.line as number)}>line {f.line}</button> : `line ${f.line}`}: </> : ""}{f.message}</li>
  )))}</ul>
);
/** A control moves over this many places, whatever its range; whole numbers move by one. */
const PLACES = 500;
function OneControl({ c, kinds, value, off, set }: { c: Control; kinds: Kinds; value: number; off: boolean; set(v: number): void }) {
  const help = c.help || undefined;
  if (c.ends) return <label class="sc-control" title={help}><span>{c.label}</span><input type="checkbox" data-control={c.id} checked={!!value} disabled={off} onChange={(e) => set(e.currentTarget.checked ? 1 : 0)} /></label>;
  const whole = kinds[c.curve]?.whole, said = sayValue(kinds, c.curve, value);
  return (
    <label class="sc-control" title={help}>
      <span>{c.label}: <output>{said}</output></span>
      {whole
        ? <input type="range" data-control={c.id} min={c.min} max={c.max} step={1} value={value} aria-valuetext={said} disabled={off} onInput={(e) => set(Number(e.currentTarget.value))} />
        : <input type="range" data-control={c.id} min={0} max={PLACES} step={1} value={Math.round(PLACES * controlPosition(kinds, c, value))} aria-valuetext={said} disabled={off} onInput={(e) => set(controlValue(kinds, c, Number(e.currentTarget.value) / PLACES))} />}
    </label>
  );
}
