/** The links every page has on every tab: report a bug, the source of our firmware, the source of the page. */
import type { ComponentChildren } from "preact";
import { type Report, reportUrl } from "../core/report.js";

const Out = ({ href, children }: { href: string; children: ComponentChildren }) => <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>;

/** Also put one beside Copy in the MIDI log, and in Help under "Nothing happens?". The firmware is read at the click. */
export function BugReport({ about, children = "Report a bug" }: { about: () => Report; children?: ComponentChildren }) {
  return <a href={reportUrl(about())} target="_blank" rel="noopener noreferrer" onClick={(e) => void (e.currentTarget.href = reportUrl(about()))}>{children}</a>;
}
export interface Sources {
  /** the source of our firmware, its build script and README, in the public repo; null: the page puts no firmware on a unit */
  firmware: string | null;
  page: string;
  notes?: string;
}
export function Footer({ about, sources }: { about: () => Report; sources: Sources }) {
  return (
    <footer class="links">
      <b><BugReport about={about} /></b> · Source code: {sources.firmware && <><Out href={sources.firmware}>the firmware</Out> · </>}<Out href={sources.page}>this page</Out>
      {sources.notes && <> · <Out href={sources.notes}>technical notes</Out></>}
    </footer>
  );
}
