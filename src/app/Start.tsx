/** The start screen (W1): what this makes of the device, and the ways in. The demo comes first where the browser can't reach a unit. */
import type { ComponentChildren } from "preact";

export interface Card { id: string; title: string; text: ComponentChildren; /** the card's buttons */ children: ComponentChildren }
export function Start({ name, lead, text, picture, cant, demo, cards, small }: {
  name: ComponentChildren; lead: ComponentChildren; text: ComponentChildren; picture?: ComponentChildren;
  /** why this browser can't reach a unit, or null */
  cant: ComponentChildren | null;
  demo: Card; cards: readonly Card[]; small?: ComponentChildren;
}) {
  const one = (c: Card) => <section class="card" key={c.id} id={`card-${c.id}`}><h2>{c.title}</h2><p class="mute">{c.text}</p><div class="row">{c.children}</div></section>;
  return (
    <>
      <div class={picture ? "hero" : ""}><div><h1 class="name">{name}</h1><p class="lead">{lead}</p><p class="mute">{text}</p></div>{picture}</div>
      {cant && <p id="cant">{cant}</p>}
      <div class="three">{(cant ? [demo, ...cards] : [...cards, demo]).map(one)}</div>
      {small && <p class="mute">{small}</p>}
    </>
  );
}
