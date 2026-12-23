/** Draws a front panel from its data and turns hands into actions. It knows no MIDI: values and lights in, actions out. */
import { useRef } from "preact/hooks";
import type { Action, Button, Control, Fixed, Knob, Pad, PanelData, Switch } from "./types.js";

interface Props {
  data: PanelData;
  lights: Uint8Array;
  /** knob 0..max, switch position, pad 0/1 */
  value: (c: Control) => number;
  max: number;
  say: (c: Control) => string;
  linked: boolean;
  act: (id: string, a: Action) => void;
}
/** LED values are linear and look dim on a screen: keep the hue, lift the level. */
function lit(l: Uint8Array, n: number | undefined) {
  if (n === undefined) return null;
  const c = [l[3 * n] ?? 0, l[3 * n + 1] ?? 0, l[3 * n + 2] ?? 0];
  const top = Math.max(...c);
  if (!top) return null;
  const lift = c.map((v) => Math.round(255 * (0.16 + 0.84 * (v / top)))); // a little white, or pure blue is lost on dark
  return { color: `rgb(${lift.join(",")})`, level: 0.2 + 0.8 * (top / 255) ** 0.6 };
}
const enter = (e: KeyboardEvent) => e.key === "Enter" || e.key === " ";

export function Panel(p: Props) {
  const [x, y, w, h] = p.data.view;
  const one = (c: Control) =>
    c.kind === "knob" ? <KnobView key={c.id} c={c} p={p} />
    : c.kind === "switch" ? <SwitchView key={c.id} c={c} p={p} />
    : c.kind === "pad" ? <PadView key={c.id} c={c} p={p} />
    : c.kind === "button" ? <ButtonView key={c.id} c={c} p={p} />
    : <FixedView key={c.id} c={c} p={p} />;
  return (
    <svg class={`panel ${p.linked ? "" : "unlinked"}`} viewBox={`${x} ${y} ${w} ${h}`} role="group" aria-label={`${p.data.device} front panel`}>
      {p.data.shapes.map((s) =>
        s.look === "band"
          ? <path key="band" class="shape band" d={`M${s.x} ${s.y + s.h}V${s.y + s.r}a${s.r} ${s.r} 0 0 1 ${s.r} ${-s.r}h${s.w - 2 * s.r}a${s.r} ${s.r} 0 0 1 ${s.r} ${s.r}V${s.y + s.h}Z`} />
          : <rect key={`${s.x},${s.y}`} class={`shape ${s.look}`} x={s.x} y={s.y} width={s.w} height={s.h} rx={s.r} />,
      )}
      {p.data.texts.map((t) => (
        <text key={t.text + t.x} class={`t ${t.on === "dark" ? "ondark" : ""}`} x={t.x} y={t.y} font-size={t.size ?? 18} text-anchor={t.anchor ?? "middle"}>{t.text}</text>
      ))}
      {p.data.controls.map(one)}
    </svg>
  );
}

function KnobView({ c, p }: { c: Knob; p: Props }) {
  const v = p.value(c);
  const drag = useRef<{ y: number; x: number; v: number } | null>(null);
  const set = (n: number) => p.act(c.id, { do: "set", value: Math.max(0, Math.min(p.max, n)) });
  const l = lit(p.lights, c.lights?.[0]);
  const turn = -138 + (276 * v) / p.max;
  return (
    <g
      class="control knob" role="slider" tabindex={0} aria-label={c.label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((100 * v) / p.max)} aria-valuetext={p.say(c)}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { y: e.clientY, x: e.clientX, v };
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (d) set(d.v + ((d.y - e.clientY + (e.clientX - d.x) * 0.6) * p.max) / (e.shiftKey ? 850 : 170));
      }}
      onPointerUp={() => (drag.current = null)}
      onPointerCancel={() => (drag.current = null)}
      onWheel={(e) => {
        if (document.activeElement !== e.currentTarget) return; // else scrolling past would turn it
        e.preventDefault();
        set(v - Math.sign(e.deltaY) * (p.max / 50));
      }}
      onKeyDown={(e) => {
        const step = p.max / 50;
        const n = { ArrowUp: v + step, ArrowRight: v + step, ArrowDown: v - step, ArrowLeft: v - step, PageUp: v + 5 * step, PageDown: v - 5 * step, Home: 0, End: p.max }[e.key];
        if (n === undefined) return;
        e.preventDefault();
        set(n);
      }}
    >
      <title>{`${c.label}: ${p.say(c)}`}</title>
      {l && <circle cx={c.x} cy={c.y} r={c.r + 4} fill="none" stroke={l.color} stroke-width={20} opacity={0.22 * l.level} />}
      <circle class="ring" cx={c.x} cy={c.y} r={c.r - 7} />
      {l && <circle cx={c.x} cy={c.y} r={c.r - 7} fill="none" stroke={l.color} stroke-width={14} opacity={l.level} />}
      <circle class="cap" cx={c.x} cy={c.y} r={c.r - 15} />
      <rect class="pointer" x={c.x - 5} y={c.y - c.r + 22} width={10} height={32} rx={2} transform={`rotate(${turn} ${c.x} ${c.y})`} />
      <circle class="dot" cx={c.x - 55} cy={c.y + 77} r={3.5} />
      <circle class="dot" cx={c.x + 55} cy={c.y + 77} r={3.5} />
      <text class="t ondark heavy" x={c.x} y={c.y + 114} font-size={23} text-anchor="middle">{c.label}</text>
    </g>
  );
}

function SwitchView({ c, p }: { c: Switch; p: Props }) {
  const v = p.value(c);
  const at = Math.max(0, c.positions.findIndex((q) => q.value === v));
  const last = c.positions.length - 1;
  const go = (i: number) => {
    const q = c.positions[Math.max(0, Math.min(last, i))];
    if (q && q.value !== v) p.act(c.id, { do: "set", value: q.value });
  };
  const L = c.positions[0]?.label ?? "", R = c.positions[last]?.label ?? "";
  const big = L.length === 1;
  return (
    <g
      class="control switch" role="slider" tabindex={0} aria-label={c.label || c.id} aria-valuemin={0} aria-valuemax={last} aria-valuenow={at} aria-valuetext={p.say(c)}
      onClick={(e) => {
        const b = (e.currentTarget.querySelector(".slot") as SVGGraphicsElement).getBoundingClientRect();
        const f = (e.clientX - b.left) / b.width;
        go(last === 1 ? 1 - at : f < 0.36 ? 0 : f > 0.64 ? 2 : 1);
      }}
      onKeyDown={(e) => {
        const d = { ArrowLeft: at - 1, ArrowDown: at - 1, ArrowRight: at + 1, ArrowUp: at + 1, " ": at === last ? 0 : at + 1, Enter: at === last ? 0 : at + 1 }[e.key];
        if (d === undefined) return;
        e.preventDefault();
        go(d);
      }}
    >
      <title>{`${c.label || c.id}: ${p.say(c)}`}</title>
      <rect class="hit" x={c.x - 60} y={c.y - 40} width={120} height={80} />
      <rect class="slot" x={c.x - 42.5} y={c.y - 28.5} width={85} height={57} rx={28.5} />
      <circle class="thumb" cx={c.x - 14 + (28 * at) / last} cy={c.y} r={27} />
      {c.label && <text class="t" x={c.x} y={c.y - 37} font-size={18} text-anchor="middle">{c.label}</text>}
      <circle class="mark" cx={c.x - 51} cy={c.y} r={2.6} />
      <circle class="mark" cx={c.x + 51} cy={c.y} r={2.6} />
      {last === 2 && <circle class="mark" cx={c.x} cy={c.y + 38} r={2.6} />}
      <text class={`t ${at === 0 ? "now" : ""}`} x={c.x - 59} y={c.y + (big ? 9 : 5)} font-size={big ? 27 : 14.5} text-anchor="end">{L}</text>
      <text class={`t ${at === last ? "now" : ""}`} x={c.x + 59} y={c.y + (big ? 9 : 5)} font-size={big ? 27 : 14.5}>{R}</text>
    </g>
  );
}

function ButtonView({ c, p }: { c: Button; p: Props }) {
  const l = lit(p.lights, c.lights?.[0]);
  const hold = useRef<{ timer: ReturnType<typeof setTimeout> | null; fired: boolean; last: number }>({ timer: null, fired: false, last: -1e9 });
  const press = () => {
    const now = performance.now();
    const twice = c.double !== undefined && now - hold.current.last < 380;
    hold.current.last = twice ? -1e9 : now;
    p.act(c.id, { do: twice ? "double" : "press" });
  };
  const start = () => {
    hold.current.fired = false;
    if (c.long !== undefined)
      hold.current.timer = setTimeout(() => {
        hold.current.fired = true;
        p.act(c.id, { do: "long" });
      }, 800);
  };
  const stop = () => {
    if (hold.current.timer) clearTimeout(hold.current.timer);
  };
  const key = c.shape === "key";
  return (
    <g
      class={`control button ${c.shape}`} role="button" tabindex={0} aria-label={key ? `Key ${c.label}` : `${c.label}: ${p.say(c)}`}
      onPointerDown={start} onPointerUp={stop} onPointerLeave={stop}
      onClick={() => {
        if (!hold.current.fired) press();
        hold.current.fired = false;
      }}
      onKeyDown={(e) => {
        if (!enter(e)) return;
        e.preventDefault();
        if (!e.repeat) start();
      }}
      onKeyUp={(e) => {
        if (!enter(e)) return;
        stop();
        if (!hold.current.fired) press();
        hold.current.fired = false;
      }}
    >
      <title>{key ? `Key ${c.label}` : `${c.label}: ${p.say(c)}`}</title>
      {key ? (
        <>
          <rect class="hit" x={c.x - 47} y={c.y - 30} width={94} height={60} />
          {l && <rect x={c.x - 32} y={c.y - 25} width={64} height={50} rx={17} fill={l.color} opacity={0.3 * l.level} />}
          <rect class="cap" x={c.x - 26.5} y={c.y - 20} width={53} height={40} rx={12} />
          {l && <rect x={c.x - 26.5} y={c.y - 20} width={53} height={40} rx={12} fill={l.color} opacity={l.level} />}
          <text class="t keyname" x={c.x} y={c.y + 11} font-size={31} text-anchor="middle">{c.label}</text>
        </>
      ) : (
        <>
          <circle class="hit" cx={c.x} cy={c.y} r={42} />
          {l && <circle cx={c.x} cy={c.y} r={30} fill={l.color} opacity={0.3 * l.level} />}
          <circle class="cap" cx={c.x} cy={c.y} r={24} />
          {l && <circle cx={c.x} cy={c.y} r={24} fill={l.color} opacity={l.level} />}
          <circle class="hole" cx={c.x} cy={c.y} r={9} />
          <text class="t" x={c.x} y={c.y + 53} font-size={18} text-anchor="middle">{c.label}</text>
        </>
      )}
    </g>
  );
}

function PadView({ c, p }: { c: Pad; p: Props }) {
  const l = lit(p.lights, c.lights?.[0]);
  const down = useRef(false);
  const press = (on: boolean) => {
    if (down.current === on) return;
    down.current = on;
    p.act(c.id, { do: on ? "down" : "up" });
  };
  const mid = c.x + c.size / 2, under = c.y + c.size + 32, half = c.label.length * 8.2;
  return (
    <g
      class="control pad" role="button" tabindex={0} aria-label={`${c.label} pad: ${p.say(c)}`} aria-pressed={p.value(c) === 1}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        press(true);
      }}
      onPointerUp={() => press(false)} onPointerCancel={() => press(false)} onBlur={() => press(false)}
      onKeyDown={(e) => {
        if (enter(e)) (e.preventDefault(), press(true));
      }}
      onKeyUp={(e) => enter(e) && press(false)}
    >
      <title>{`${c.label} pad: ${p.say(c)}`}</title>
      {l && <rect x={c.x - 7} y={c.y - 7} width={c.size + 14} height={c.size + 14} rx={16} fill={l.color} opacity={0.35 * l.level} />}
      <rect class="cap" x={c.x} y={c.y} width={c.size} height={c.size} rx={10} />
      {l && <rect x={c.x + 5} y={c.y + 5} width={c.size - 10} height={c.size - 10} rx={8} fill={l.color} fill-opacity={0.16 * l.level} stroke={l.color} stroke-opacity={l.level} stroke-width={8} />}
      <path class="rule" d={`M${c.x + 4} ${under - 7}H${mid - half - 12}M${mid + half + 12} ${under - 7}H${c.x + c.size - 4}`} />
      <text class="t heavy" x={mid} y={under} font-size={22} text-anchor="middle">{c.label}</text>
    </g>
  );
}

function FixedView({ c, p }: { c: Fixed; p: Props }) {
  const l = lit(p.lights, c.lights?.[0]);
  return (
    <g class="fixed" role="img" aria-label={`${c.label}: ${c.why}`}>
      <title>{c.why}</title>
      <path class="arc" d={`M${c.x - 40} ${c.y - 24}A46 46 0 1 1 ${c.x + 41} ${c.y + 20}`} />
      {l && <path d={`M${c.x - 40} ${c.y - 24}A46 46 0 1 1 ${c.x + 41} ${c.y + 20}`} fill="none" stroke={l.color} stroke-width={8} stroke-linecap="round" opacity={l.level} />}
      <circle class="cap" cx={c.x} cy={c.y} r={c.r - 3} />
      <rect class="pointer" x={c.x - 2.5} y={c.y - 22} width={5} height={12} />
      <text class="t" x={c.x - 60} y={c.y + 7} font-size={20} text-anchor="end">{c.label}</text>
      <text class="t small" x={c.x} y={c.y + 56} font-size={14} text-anchor="middle">by hand only</text>
    </g>
  );
}
