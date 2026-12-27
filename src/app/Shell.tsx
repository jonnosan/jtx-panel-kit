/** The frame of every panel: the name and the unit in sight at the top, the tabs, notices, the front panel (whole, or as a slim strip on
 *  the tabs that need the room), one view, and the links every page has (W10, W13, W14). It knows no device: words and views come in.
 *
 *  The tabs are in the address (#log; #log-part for a part of one), so Back goes to the tab before; a skip link jumps past the panel; arrow keys, Home and End move
 *  between tabs, which are one Tab stop. */
import type { ComponentChildren } from "preact";
import { useLayoutEffect, useRef } from "preact/hooks";
import type { Report } from "../core/report.js";
import { Footer, type Sources } from "../view/Links.js";

export interface TabInfo { id: string; name: string }
export type Lamp = "off" | "wait" | "on";
export interface ShellProps {
  /** the page's name, as text or drawn */
  name: ComponentChildren;
  lamp: Lamp;
  /** which unit, which firmware, connected or not */
  status: string;
  /** what holds the unit just now, or null */
  busy?: string | null;
  /** buttons at the top right: connect, notes off, disconnect */
  actions?: ComponentChildren;
  tabs: readonly TabInfo[];
  tab: string;
  /** `byHistory`: Back, Forward or the address the page was opened at asked for it. Returns false if the page can't leave the tab now: then the
   *  address is put right */
  go(tab: string, byHistory?: boolean): boolean | void;
  notices?: ComponentChildren;
  /** the front panel or its strip, above the view; beside it if `beside` */
  panel?: ComponentChildren;
  beside?: boolean;
  about: () => Report;
  sources: Sources;
  /** the last line: version, whose names these are, not endorsed */
  small: ComponentChildren;
  children: ComponentChildren;
}
const slug = (t: string) => `#${t.toLowerCase()}`;
/** The tab an address names, or null. `#help-nothing` is a part of the tab `help`: the page's own to show, and left as it is. */
export const tabOf = (tabs: readonly TabInfo[], hash: string) => {
  const h = hash.toLowerCase();
  return (tabs.find((t) => slug(t.id) === h) ?? tabs.find((t) => h.startsWith(`${slug(t.id)}-`)))?.id ?? null;
};
const focusTab = (id: string) => setTimeout(() => document.getElementById(`tab-${id}`)?.focus(), 0);

export function Shell(p: ShellProps) {
  const { tabs, tab, go } = p, first = tabs[0]?.id ?? "";
  const opened = useRef(false);
  // with the drawing, not a frame later: Back may come straight after a click
  useLayoutEffect(() => {
    const pop = () => {
      if (go(tabOf(tabs, location.hash) ?? first, true) === false) write(tab);
    };
    const write = (t: string) => {
      try {
        history.pushState(null, "", slug(t));
      } catch {
        /* a page opened as a file in a sandbox has no address to change */
      }
    };
    const at = tabOf(tabs, location.hash);
    if (!opened.current && at && at !== tab) {
      if (go(at, true) === false) write(tab); // a page opened at #log starts there, unless it has a reason to be elsewhere
    }
    else if ((at ?? first) !== tab) write(tab);
    opened.current = true;
    addEventListener("popstate", pop);
    return () => removeEventListener("popstate", pop);
  }, [tab, tabs, go]);
  // on a phone the row of tabs scrolls: the open one stays in sight
  useLayoutEffect(() => {
    const e = document.getElementById(`tab-${tab}`), row = e?.parentElement;
    if (e && row && (e.offsetLeft < row.scrollLeft || e.offsetLeft + e.offsetWidth > row.scrollLeft + row.clientWidth)) row.scrollLeft = e.offsetLeft - (row.clientWidth - e.offsetWidth) / 2;
  }, [tab]);
  const keys = (e: KeyboardEvent) => {
    const i = tabs.findIndex((t) => t.id === tab), n = tabs.length;
    const to = ({ ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: n - 1 } as Record<string, number>)[e.key];
    if (to === undefined) return;
    e.preventDefault();
    const t = tabs[(to + n) % n]?.id;
    if (t && go(t) !== false) focusTab(t);
  };
  return (
    <>
      <a href="#view" class="skip" id="skip" onClick={(e) => (e.preventDefault(), document.getElementById("view")?.focus())}>Skip to the tab's contents</a>
      <header>
        <span class="wm">{p.name}</span>
        <span class="status" role="status" id="status"><span class={`dot ${p.lamp}`} />{p.status}</span>
        {p.busy && <span class="busy" id="busy">{p.busy}</span>}
        <span class="grow" />
        {p.actions && <span class="actions">{p.actions}</span>}
      </header>
      <nav role="tablist" aria-label="Parts of the page" onKeyDown={keys}>
        {tabs.map((t) => <button key={t.id} role="tab" id={`tab-${t.id}`} aria-selected={t.id === tab} aria-controls="view" tabIndex={t.id === tab ? 0 : -1} onClick={() => void go(t.id)}>{t.name}</button>)}
      </nav>
      {p.notices}
      <div class={`page ${p.panel && p.beside ? "two" : ""}`}>
        {p.panel && <aside class="face" aria-label="The unit's front panel">{p.panel}</aside>}
        <main><div id="view" role="tabpanel" tabIndex={-1} aria-labelledby={`tab-${tab}`}>{p.children}</div></main>
      </div>
      <Footer about={p.about} sources={p.sources} />
      <p class="colophon">{p.small}</p>
    </>
  );
}
/** One line across the page. `alert`: something the owner must read now. */
export const Notice = ({ id, alert, children }: { id?: string; alert?: boolean; children: ComponentChildren }) => <div class={`notice ${alert ? "alert" : ""}`} {...(id ? { id } : {})} role={alert ? "alert" : "status"}>{children}</div>;
