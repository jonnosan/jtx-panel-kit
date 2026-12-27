/** The question of core/asking.ts, over everything else: `<Question asking={asking} />` once in the page, drawn again by the page's `tell`. The safe
 *  answer comes first and has the focus, so Enter means no; so does Escape. */
import { useLayoutEffect, useRef } from "preact/hooks";
import type { Asking, Question as Asked } from "../core/asking.js";

export const Question = ({ asking }: { asking: Asking }) => (asking.now ? <Ask asking={asking} now={asking.now} /> : null);

function Ask({ asking, now }: { asking: Asking; now: Asked }) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const d = ref.current;
    d?.showModal();
    return () => d?.close();
  }, [now]);
  return (
    <dialog
      ref={ref} id="question" class="ask" aria-labelledby="question-text"
      onCancel={(e) => (e.preventDefault(), asking.answer(false))}
      // a browser may close it without asking (Chrome, at a second Escape). Not our own closing, which is told late: then it is open again or gone
      onClose={(e) => void (closedByBrowser(e.currentTarget, asking.now === now) && asking.answer(false))}
    >
      <div id="question-text">{now.lines.map((l, i) => <p key={i}>{i ? l : <b>{l}</b>}</p>)}</div>
      <div class="row">
        <button id="answer-no" autofocus onClick={() => asking.answer(false)}>{now.no}</button>
        <button id="answer-yes" class="main" onClick={() => asking.answer(true)}>{now.yes}</button>
        {now.extra && <button id="answer-extra" class="small" onClick={now.extra.act}>{now.extra.label}</button>}
      </div>
    </dialog>
  );
}
export const closedByBrowser = (d: Pick<HTMLDialogElement, "open" | "isConnected">, stillAsked: boolean) => stillAsked && !d.open && d.isConnected;
