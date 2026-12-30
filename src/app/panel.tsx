/** A whole page from what is special to its device: its model, its words, what was tried, how its panel is drawn, and its own views. The rest is here,
 *  the same for every panel: the header, the three ways in, the panel or its strip on every tab, notices, no answer and another tab, the log, the
 *  firmware steps, Help, and letting go when the page is left.
 *
 *  An own view takes the place of any of the kit's (`Firmware`, `Help`). A page that needs a frame of its own uses app/Shell and the rest directly. */
import { type ComponentChildren, type ComponentType, render } from "preact";
import { useLayoutEffect, useState } from "preact/hooks";
import { Firmware as Steps, unproved } from "./Firmware.js";
import { causesOf, Help as Manual } from "./Help.js";
import { useLive } from "./live.js";
import { Question } from "./Question.js";
import { Notice, Shell } from "./Shell.js";
import { Start } from "./Start.js";
import { Strip } from "./Strip.js";
import { PowerOn, Trouble } from "./Trouble.js";
import { Untested } from "./Untested.js";
import type { InstallClaims, InstallWords, PanelClaims, PanelWords } from "./words.js";
import type { Asking } from "../core/asking.js";
import { noMidi } from "../core/link.js";
import type { Report } from "../core/report.js";
import type { UnitModel } from "../core/unit.js";
import type { Installer } from "../install/installer.js";
import { type Sources, wikiPage } from "../view/Links.js";
import { LogView } from "../view/LogView.js";

export interface ViewProps<M> { m: M; go(tab: string): void }
export type View<M> = ComponentType<ViewProps<M>>;
export interface PanelSpec<M extends UnitModel> {
  model: M;
  words: PanelWords;
  claims: PanelClaims;
  /** the public repo, "owner/name" */
  repo: string;
  /** where the source of our firmware is in it */
  source?: string;
  /** the device's folder on wiki.jamtronix.com, "a-station": every tab and Help link to its page there */
  wiki: string;
  /** the page's version (`__BUILD__`) */
  build: string;
  /** the drawn panel. It must follow the model by itself (`useLive`): the page round it isn't drawn again for every light */
  Front: View<M>;
  /** right under it: the main reading in words, big; what a dimmed control waits for */
  Under?: View<M>;
  /** the few words beside the small panel on the other tabs */
  brief(m: M): ComponentChildren;
  /** the Play tab, below or beside the panel; only drawn while the unit answers */
  Play: View<M>;
  /** on the demo unit: what somebody standing at it could do */
  AtTheUnit?: View<M>;
  /** more tabs, between Play and Firmware. They are drawn whether or not a unit is there */
  tabs?: readonly { id: string; name: string; View: View<M> }[];
  /** the Firmware tab: the kit's steps, */
  install?: { installer: Installer<any>; words: InstallWords; claims: InstallClaims; more?: Parameters<typeof Steps>[0]["more"] };
  /** or a view of the page's own (a chip changed by hand). What it does over a cable must end up in a notice on the other tabs: `notices` */
  Firmware?: View<M>;
  /** While `m.link.powerOn` is set a unit is being written to, or must stay on: an own Help then keeps back whatever would have it switched off or
   *  unplugged, and shows `<PowerOn>` (app/Trouble) in its place, as the kit's does */
  Help?: View<M>;
  notices?: View<M>;
  asking?: Asking;
}

export function PanelPage<M extends UnitModel>(p: PanelSpec<M>) {
  const { model: m, words: w, claims } = p, { link } = m, f = p.install?.installer;
  f?.tie(link); // before anything can be clicked; once
  useLive((again) => m.on("state", again), [m]);
  useLive((again) => f?.on(again) ?? (() => undefined), [f]);
  const playName = w.play ?? "Play", either = !!w.originalAnswers;
  const [tab, setTab] = useState("start"), [tabs] = useState(() => [["start", "Start"], ["play", playName], ...(p.tabs ?? []).map((t) => [t.id, t.name]), ["firmware", "Firmware"], ["log", "MIDI log"], ["help", "Help"]].map(([id, name]) => ({ id: id as string, name: name as string })));
  useLayoutEffect(() => scrollTo(0, 0), [tab]);
  // where the device says so (`answersWhenWhole`): a unit that answers has been put right
  // and one that said nothing while it was written to has now been asked. Only the firmware that was sent proves it, where the other one answers too
  const old = m.ours === true && m.newest !== true; // a build of ours, but not the one that this page installs, or not known yet to be it
  const whole = !!f && ((!!f.route.answersWhenWhole && !f.route.stayOn) || f.job.unasked) && m.mode === "unit" && m.linked && !f.practice && (either || f.route.stayOn || (f.job.unasked && old) ? f.proof(m.ours, m.newest) === "yes" : m.ours === true);
  const runs = m.mode === "unit" && m.linked ? m.ours : null;
  useLayoutEffect(() => f?.hears(runs, runs && m.newest));
  useLayoutEffect(() => { if (whole) void f?.runs(); }, [whole]);
  const go = (t: string) => setTab(t), firmware = () => go("firmware");
  const demo = () => { if (m.demo()) go("play"); }, mine = () => void m.connect().then((ok) => ok && go("play"));
  const gh = `https://github.com/${p.repo}`, sources: Sources = { firmware: `${gh}/tree/main/${p.source ?? "firmware"}`, page: gh, wiki: wikiPage(p.wiki) };
  const page = `${w.name} ${p.build}`, now = m.mode === "none" ? "no unit connected" : `${m.firmware ?? (either ? "no answer" : "no answer (original firmware?)")}${m.mode === "demo" ? ", demo unit" : ""}`;
  const report = (): Report => ({ repo: p.repo, page, firmware: now });
  const on = m.mode !== "none", cant = noMidi(), job = f?.job, away = link.elsewhere || link.silent;
  const why = link.holds ?? "", shut = !!cant || !!why; // connecting would change the unit under a job, or lead to words that don't fit one
  // over the page's own connection the unit hears nothing but the firmware
  const quiet = () => link.powerOn ? <PowerOn why={link.powerOn} /> : <section id="quiet"><h1>The unit is kept quiet</h1><p>Nothing is sent to it: {link.hushed}.</p><div class="row"><button class="main" id="quiet-show" onClick={firmware}>Show the Firmware tab</button>{f?.canSayOff && <button id="quiet-off" onClick={() => f.wasOff()}>It is off, or has been since</button>}{f && !f.busy && !f.needsOff && <button id="quiet-end" onClick={() => { f.ask(); f.begin(); }}>It is in normal use: ask it again</button>}</div></section>;
  const inUse = <button class="main" id="in-use" onClick={() => go("play")}>In use now: show it</button>;
  const props = { m, go }, own = p.tabs?.find((t) => t.id === tab);
  const play = () =>
    !on ? <><h1>{playName}</h1><p>This part needs a unit, or the demo unit.</p><div class="row"><button class="main" id="play-demo" disabled={!!why} title={why || undefined} onClick={demo}>Start the demo unit</button><button id="play-mine" disabled={shut} title={why || undefined} onClick={mine}>Connect my {w.device}</button></div></>
    : m.strange ? <section id="strange"><h1>Firmware this page does not know</h1><p>The unit answers as {m.firmware}. The page won't guess what that can do, and reads nothing from it. Load the page again to get the newest one.</p></section>
    : link.hushed && !away ? quiet()
    : away ? <Trouble link={link} causes={<ul>{causesOf(w).map((c, i) => <li key={i}>{c}</li>)}</ul>} title={m.mode === "demo" ? "The demo unit does not answer" : undefined} />
    : !m.linked ? <p>Asking the unit…</p>
    : <p.Play {...props} />;
  return (
    <>
      <Shell name={w.name} lamp={m.linked ? "on" : on ? "wait" : "off"} busy={link.elsewhere ? null : m.session?.status.busy ?? null}
        status={`${link.words}${link.linked ? ` · ${m.firmware}${m.strange ? ", which this page does not know" : ""}` : m.mode === "demo" && m.stock ? " · original firmware" : ""}`}
        actions={on
          ? <><button id="let-go" disabled={!m.linked} title="Ends every note and key that this page holds" onClick={() => m.letGo()}>{w.letGo ?? "Let go"}</button><button id="disconnect" onClick={() => void m.disconnect().then((ok) => ok && go("start"))}>Disconnect</button></>
          : <><button id="hdr-demo" disabled={!!why} title={why || undefined} onClick={demo}>Demo unit</button><button id="hdr-mine" disabled={shut} title={why || undefined} onClick={mine}>Connect…</button></>}
        tabs={tabs} tab={tab} go={go} beside={tab === "play"}
        notices={<>
          {link.message && <Notice id="message">{link.message}</Notice>}
          {job?.elsewhere && <Notice alert id="other-tab"><b>Another tab of this page is writing to a {w.device}.</b> Don't touch its power or its cable, and go on in that tab.</Notice>}
          {job?.warns && <Notice alert id="warned"><b>Leave the {w.device}'s power on.</b> The page was closed in the last part of an install. <button class="small" onClick={() => { f?.begin(f.way, false); firmware(); }}>Show what to do</button></Notice>}
          {job?.unsure && !job.elsewhere && !job.warns && !job.running && !job.held && tab !== "firmware" && <Notice alert id="maybe-tab"><b>Leave the {w.device}'s power on.</b> The browser couldn't tell whether another tab of this page is writing to it. <button class="small" onClick={firmware}>Show what to do</button></Notice>}
          {(job?.running || job?.held) && tab !== "firmware" && <Notice id="busy-flash">{job.held ? "Leave the unit's power on." : "Installing. Don't touch the unit's power or cable, and leave this tab open."} <button class="small" onClick={firmware}>Show it</button></Notice>}
          {f?.mustStay && tab !== "firmware" && <Notice alert id="hurt"><b>Leave the {w.device}'s power on.</b> An install on it broke off on this computer. It may still run, but it may not start again until the file has been sent once more. <button class="small" id="mend" onClick={() => { f.finish(); firmware(); }}>Send it again</button> <button class="small" id="mended" onClick={() => void f.runs(true)}>It was finished since, some other way</button></Notice>}
          {f && !f.practice && !f.route.stayOn && job?.broke && tab !== "firmware" && <Notice alert id="hurt">An install on a {w.device} broke off on this computer, and hasn't been finished since: the unit may not start until it is. <button class="small" id="mend" onClick={() => { f.finish(); firmware(); }}>Finish it</button> <button class="small" id="mended" onClick={() => void f.runs()}>It was finished since, some other way</button></Notice>}
          {f && !f.practice && job?.unasked && job.state.is === "none" && !link.powerOn && tab !== "firmware" && <Notice id="unasked">{unproved(m, f, either) ?? <>Our last install on a {w.device} was sent to the end, but the unit hasn't answered this page since. <button class="small" onClick={() => { f.ask(); if (on) go("play"); else mine(); }}>Ask it now</button></>} <button class="small" id="unasked-starts" onClick={() => { f.ask(); void f.runs(); }}>It starts as it should</button></Notice>}
          {on && away && !link.powerOn && tab !== "play" && tab !== "start" && <Notice id="trouble-away">{link.words}. <button class="small" onClick={() => go("play")}>What to do</button></Notice>}
          {p.notices && <p.notices {...props} />}
        </>}
        panel={!on || tab === "start" ? null : tab === "play"
          ? <><p.Front {...props} />{p.Under && <p.Under {...props} />}<p class="caption">{m.linked ? <>Drag a knob, press a key. <Untested of={claims.panel} /></> : "The panel wakes up when the unit answers."}</p>
              {m.mode === "demo" && <div class="card demo row" id="at-the-unit" role="group" aria-label="The demo unit"><b>Demo unit</b>{(!m.stock || either) && p.AtTheUnit && <p.AtTheUnit {...props} />}<button class="small" id="demo-stock" onClick={() => void m.demo(!m.stock)}>{m.stock ? "Put our firmware on it" : "Give it its original firmware"}</button></div>}</>
          : <Strip words={m.linked ? p.brief(m) : "The panel wakes up when the unit answers"} more={m.mode === "demo" ? "demo unit" : m.linked ? "connected" : ""} show={() => go("play")}><p.Front {...props} /></Strip>}
        about={report} sources={sources} small={<>{page}. An independent project, not made or endorsed by {w.maker.replace(/\.$/, "")}. {w.help.marks}</>}>
        {tab === "start" ? <Start name={w.name} lead={w.start.lead} text={w.start.text} picture={w.start.picture ?? (on ? undefined : <div class="picture" inert aria-hidden="true"><p.Front {...props} /></div>)} cant={cant}
            demo={{ id: "demo", title: "Demo unit", text: w.start.demo, children: m.mode === "demo" ? inUse : <button class={on ? "" : "main"} id="demo" disabled={!!why} title={why || undefined} onClick={demo}>{on ? "Start the demo unit instead" : "Start the demo unit"}</button> }}
            cards={[{ id: "mine", title: either ? `My ${w.device}, with either firmware` : `My ${w.device} has this firmware`, text: <>{w.start.mine} <Untested of={claims.connect} /></>, children: m.mode === "unit" ? inUse : <button class={on ? "" : "main"} id="mine" disabled={shut} title={why || undefined} onClick={mine}>{on ? "Connect it instead of the demo" : `Connect my ${w.device}`}</button> },
              { id: "stock", title: either ? "Our firmware, on and off again" : "My unit still has its original firmware", text: w.start.stock ?? "What you need, what can go wrong, every step, and how to go back.", children: <button id="stock" onClick={firmware}>Show me</button> }]} />
          : tab === "firmware" ? (p.Firmware ? <p.Firmware {...props} /> : p.install ? <Steps m={m} f={p.install.installer} w={p.install.words} claims={p.install.claims} device={w.device} originalAnswers={either} play={playName} report={report} source={sources.firmware as string} {...(p.install.more ? { more: p.install.more } : {})} /> : null)
          : tab === "log" ? <LogView log={m.log} what={w.reads} about={() => `${page}; ${now}`} report={report} />
          : tab === "help" ? (p.Help ? <p.Help {...props} /> : <Manual w={w} claims={claims} page={page} report={report} sources={sources} powerOn={link.powerOn} />)
          : own ? <own.View {...props} /> : play()}
      </Shell>
      {p.asking && <Question asking={p.asking} />}
    </>
  );
}

/** Draws it into #app, and lets go of the unit when the page is left. */
export function startPanel<M extends UnitModel>(spec: PanelSpec<M>) {
  const { model, install } = spec, title = document.title;
  install?.installer.tie(model.link);
  addEventListener("pagehide", () => model.stop());
  // a hidden tab says in its title that something still runs
  const named = () => { document.title = document.hidden && (model.link.holds || install?.installer.job.running) ? "Still running: keep this tab open" : title; };
  document.addEventListener("visibilitychange", named);
  model.on("state", named);
  install?.installer.on(named);
  render(<PanelPage {...spec} />, document.getElementById("app") as HTMLElement);
}
