/** Choosing the MIDI ports: input and output apart, nothing chosen for the owner, and the link in words. */
import { useEffect, useReducer } from "preact/hooks";
import type { MidiPorts, Side } from "../core/midi.js";

const WORDS = { none: "Choose the unit's input and output.", open: "Open.", unplugged: "Unplugged: the page waits for the same port to come back, and sends nothing meanwhile.", failed: "" } as const;

export function PortPicker({ ports, onChoose }: { ports: MidiPorts; onChoose?: (side: Side, name: string | null) => void }) {
  const [, again] = useReducer((n: number) => n + 1, 0);
  useEffect(() => ports.watch(() => again(0)), [ports]);
  const one = (side: Side, label: string) => {
    const list = ports.ports(side);
    const now = ports.chosen[side];
    return (
      <label class="pick">
        {label}
        <select id={`port-${side}`} value={now?.id ?? ""} onChange={(e) => {
          const id = e.currentTarget.value || null;
          void ports.choose(side, id).then(() => (onChoose?.(side, ports.chosen[side]?.name ?? null), again(0)));
        }}>
          <option value="">(choose)</option>
          {now && !list.some((p) => p.id === now.id) && <option value={now.id}>{now.name} (unplugged)</option>}
          {list.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </label>
    );
  };
  return (
    <div class="ports">
      {one("output", "To the unit (output)")}
      {one("input", "From the unit (input)")}
      <p class={ports.link === "failed" ? "bad" : "muted"} role="status">{ports.link === "failed" ? ports.problem : WORDS[ports.link]}</p>
    </div>
  );
}
