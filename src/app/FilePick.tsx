/** A button that takes one file. The same file may be chosen twice in a row (after it was changed). The input is there for the keyboard and
 *  for tests, by its id; only its button is seen. */
import type { ComponentChildren } from "preact";

export const FilePick = ({ id, accept, take, off, main, children }: { id: string; accept?: string; take(f: File): void; off?: boolean; /** the step's main button */ main?: boolean; children: ComponentChildren }) => (
  <label class={`btn${main ? " main" : ""}${off ? " off" : ""}`}>
    {children}
    <input id={id} class="hide" type="file" accept={accept} disabled={off} onChange={(e) => {
      const t = e.currentTarget, f = t.files?.[0];
      if (f) take(f);
      t.value = "";
    }} />
  </label>
);
