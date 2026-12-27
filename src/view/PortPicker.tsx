/** Choosing the MIDI ports: input and output apart, nothing chosen for the owner, and the link in words. `locked`: why the
 *  ports can't be changed just now (a job is sending), or "": the choice is shown, not offered. A choice that was refused all the
 *  same (`MidiPorts.guard`) is put back in the list, and `onChoose` doesn't hear of it. */
import { useEffect, useReducer } from "preact/hooks";
import type { MidiPorts, Side } from "../core/midi.js";

const WORDS = { none: "Choose the unit's input and output.", open: "Open.", unplugged: "Unplugged: the page waits for the same port to come back, and sends nothing meanwhile.", failed: "" } as const;

export function PortPicker({ ports, onChoose, locked = "" }: { ports: MidiPorts; onChoose?: (side: Side, name: string | null) => void; locked?: string }) {
  const [, again] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    const a = ports.watch(() => again(0)), b = ports.watchList(() => again(0));
    return () => (a(), b());
  }, [ports]);
  const one = (side: Side, label: string) => {
    const list = ports.ports(side);
    const now = ports.chosen[side];
    return (
      <label class="pick">
        {label}
        <select id={`port-${side}`} value={now?.id ?? ""} disabled={!!locked} title={locked || undefined} onChange={(e) => {
          const id = e.currentTarget.value || null;
          void ports.choose(side, id).then(() => (ports.refused || onChoose?.(side, ports.chosen[side]?.name ?? null), again(0)));
        }}>
          <option value="">{ports.waitingFor(side) ? `(waiting for ${ports.waitingFor(side)})` : "(choose)"}</option>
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
      {locked && <p class="muted" id="ports-locked">{locked}</p>}
    </div>
  );
}
