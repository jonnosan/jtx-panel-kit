/** What has been tried on a real AVE-100 through this page. Nothing yet. The demo unit doesn't count. */
export const TRIED: Record<string, boolean> = { connect: false, panel: false, sound: false, guide: false, install: false, back: false, recovery: false };
export function Tag({ of }: { of: string }) {
  if (!(of in TRIED)) throw new RangeError(of);
  return TRIED[of] ? null : <span class="tag" title="Works on the demo unit. Nobody has tried it on a real AVE-100 through this page.">untested</span>;
}
export const Unknown = ({ children }: { children: preact.ComponentChildren }) => <p class="unknown"><b>Not known yet.</b> {children}</p>;
