/** Draws a front panel from its data and turns hands into actions. It knows no MIDI: values and lights in, actions out.
 *  For screen readers "lit" and "pressed" are kept apart: a light is said in the label; `aria-pressed` is used only for a key
 *  that can be held (latched), never for a momentary key or pad. Codes the data file refuses are drawn out of reach, with why. */
import { useRef, useState } from "preact/hooks";
import type { Action, Button, Control, Fixed, Key, Knob, Pad, PanelData, Screen, Switch, Wheel } from "./types.js";

interface Props {
  data: PanelData;
  lights: Uint8Array;
  /** knob 0..max, switch position, pad 0/1 */
  value: (c: Control) => number;
  max: number;
  say: (c: Control) => string;
  linked: boolean;
  act: (id: string, a: Action) => void;
  /** a key's state: "down" while its down has gone out, "latched" while held by its latch */
  held?: (c: Key) => "down" | "latched" | null;
  /** a text screen's text: rows split at "\n", or cut every `cols` characters */
  text?: (c: Screen) => string;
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
    : c.kind === "key" ? <KeyView key={c.id} c={c} p={p} />
    : c.kind === "wheel" ? <WheelView key={c.id} c={c} p={p} />
    : c.kind === "screen" ? <ScreenView key={c.id} c={c} p={p} />
    : <FixedView key={c.id} c={c} p={p} />;
  return (
    <svg class={`panel ${p.linked ? "" : "unlinked"}`} viewBox={`${x} ${y} ${w} ${h}`} role="group" aria-label={`${p.data.device} front panel`}>
      {p.data.shapes.map((s) =>
        s.look === "lamp"
          ? <circle key={`${s.x},${s.y}`} class="shape lamp" cx={s.x + s.w / 2} cy={s.y + s.h / 2} r={s.w / 2} />
          : s.look === "band"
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
      class="control pad" role="button" tabindex={0} aria-label={`${c.label} pad: ${p.say(c)}${l ? ", lit" : ""}`}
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

/** Why the data file refuses `code`, or undefined. */
export const refusedOf = (data: PanelData, code: number) => data.rules?.refused?.[String(code)];

function KeyView({ c, p }: { c: Key; p: Props }) {
  const l = lit(p.lights, c.lights?.[0]);
  const why = refusedOf(p.data, c.code);
  const latchable = p.data.rules?.latchable?.includes(c.code) ?? false;
  const state = p.held?.(c) ?? null;
  const down = useRef(false);
  const set = (on: boolean, shift = false) => {
    if (why || down.current === on) return;
    down.current = on;
    p.act(c.id, on ? { do: "down", latch: shift } : { do: "up" });
  };
  const name = c.name ?? c.label.replace("/\n", "/").replace("\n", " ");
  const said = `${name}${c.look === "pad" ? " pad" : ""}${why ? ` (not sent: ${why})` : ""}${l ? ", lit" : ""}${c.untested ? ", untested on a unit" : ""}`;
  const lines = c.label.split("\n");
  const most = Math.max(...lines.map((t) => t.length), 1);
  const pad = c.look === "pad";
  const fs = pad ? Math.min(c.h * 0.2, (c.w * 1.5) / most, 24) : Math.min(c.h * (lines.length > 1 ? 0.3 : 0.4), (c.w * 1.55) / most, 22);
  const x0 = c.x - c.w / 2, y0 = c.y - c.h / 2;
  const top = pad ? c.y + c.h / 2 - 12 - fs * (lines.length - 1) * 1.1 : c.y - ((lines.length - 1) * fs * 1.05) / 2 + fs * 0.35 - (c.sub ? fs * 0.45 : 0) + (c.arrow ? fs * 0.45 : 0);
  return (
    <g
      class={`control key ${pad ? "pad" : "plain"} ${state ?? ""} ${why ? "refused" : ""}`} role="button" tabindex={0} aria-label={said}
      aria-disabled={why ? "true" : undefined} aria-pressed={latchable ? (state === "latched" ? "true" : "false") : undefined} data-code={c.code}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        set(true, e.shiftKey);
      }}
      onPointerUp={() => set(false)} onPointerCancel={() => set(false)} onBlur={() => set(false)}
      onKeyDown={(e) => {
        if (!enter(e)) return;
        e.preventDefault();
        if (!e.repeat) set(true, e.shiftKey);
      }}
      onKeyUp={(e) => enter(e) && set(false)}
    >
      <title>{[said, c.hint, latchable && !why ? "Shift+click holds it down" : ""].filter(Boolean).join(". ")}</title>
      {l && <rect x={x0 - 6} y={y0 - 6} width={c.w + 12} height={c.h + 12} rx={pad ? 14 : 10} fill={l.color} opacity={0.3 * l.level} />}
      <rect class="cap" x={x0} y={y0} width={c.w} height={c.h} rx={pad ? 10 : 6} />
      {state === "latched" && <rect class="latch" x={x0 + 3} y={y0 + 3} width={c.w - 6} height={c.h - 6} rx={pad ? 8 : 4} />}
      {c.arrow && <path class="arrow" d={c.arrow === "up" ? `M${c.x - fs * 0.4} ${top - fs * 1.05}h${fs * 0.8}l${-fs * 0.4} ${-fs * 0.6}Z` : `M${c.x - fs * 0.4} ${top - fs * 1.65}h${fs * 0.8}l${-fs * 0.4} ${fs * 0.6}Z`} />}
      {lines.map((t, i) => (
        <text key={i} class="t keytext" x={c.x} y={top + i * fs * 1.08} font-size={fs} text-anchor="middle">{t}</text>
      ))}
      {c.sub && <text class="t keysub" x={c.x} y={top + (lines.length - 1) * fs * 1.08 + fs * 0.95} font-size={fs * 0.62} text-anchor="middle">{c.sub}</text>}
      {c.corner && <text class="t keycorner" x={x0 + c.w - 9} y={y0 + 22} font-size={17} text-anchor="end">{c.corner}</text>}
      {why && <path class="bar" d={`M${x0 + 6} ${y0 + c.h - 6}L${x0 + c.w - 6} ${y0 + 6}`} />}
    </g>
  );
}

function WheelView({ c, p }: { c: Wheel; p: Props }) {
  const [angle, setAngle] = useState(0);
  const drag = useRef<{ a: number; acc: number } | null>(null);
  const roll = useRef(0);
  const turn = (n: number) => {
    if (!n) return;
    setAngle((a) => a + n * c.stepDeg);
    p.act(c.id, { do: "turn", steps: n });
  };
  const at = (e: PointerEvent, el: Element) => {
    const b = el.getBoundingClientRect();
    return (Math.atan2(e.clientY - (b.top + b.height / 2), e.clientX - (b.left + b.width / 2)) * 180) / Math.PI;
  };
  const steps = (acc: number, per: number) => Math.trunc(acc / per);
  return (
    <g
      class="control wheel" role="spinbutton" aria-roledescription="dial" tabindex={0} aria-label={c.label} aria-valuetext={p.say(c) || "turn with the arrow keys"}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { a: at(e, e.currentTarget), acc: 0 };
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d) return;
        const a = at(e, e.currentTarget);
        d.acc += ((a - d.a + 540) % 360) - 180;
        d.a = a;
        const n = steps(d.acc, c.stepDeg);
        d.acc -= n * c.stepDeg;
        turn(n);
      }}
      onPointerUp={() => (drag.current = null)}
      onPointerCancel={() => (drag.current = null)}
      onWheel={(e) => {
        if (document.activeElement !== e.currentTarget) return; // else scrolling past would turn it
        e.preventDefault();
        roll.current -= e.deltaY;
        const n = steps(roll.current, c.stepPx);
        roll.current -= n * c.stepPx;
        turn(n);
      }}
      onKeyDown={(e) => {
        const n = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 5, PageDown: -5 }[e.key];
        if (n === undefined) return;
        e.preventDefault();
        turn(n);
      }}
    >
      <title>{`${c.label}: drag round, roll the mouse wheel over it once it has focus, or use the arrow keys${c.untested ? " (untested on a unit)" : ""}`}</title>
      <circle class="ring" cx={c.x} cy={c.y} r={c.r} />
      <circle class="cap" cx={c.x} cy={c.y} r={c.r - 12} />
      <g transform={`rotate(${angle} ${c.x} ${c.y})`}>
        {Array.from({ length: 24 }, (_, i) => (
          <rect key={i} class="grip" x={c.x - 2} y={c.y - c.r + 16} width={4} height={14} rx={2} transform={`rotate(${i * 15} ${c.x} ${c.y})`} />
        ))}
        <circle class="dimple" cx={c.x} cy={c.y - c.r * 0.55} r={c.r * 0.09} />
      </g>
    </g>
  );
}

function ScreenView({ c, p }: { c: Screen; p: Props }) {
  const t = p.text?.(c) ?? "";
  const split = t.includes("\n") ? t.split("\n") : Array.from({ length: c.rows }, (_, i) => t.slice(i * c.cols, (i + 1) * c.cols));
  const rows = Array.from({ length: c.rows }, (_, i) => (split[i] ?? "").slice(0, c.cols).padEnd(c.cols, " "));
  const fs = Math.min((c.w * 0.92) / c.cols / 0.6, (c.h * 0.8) / c.rows / 1.3);
  const y0 = c.y + c.h / 2 - ((c.rows - 1) * fs * 1.3) / 2 + fs * 0.36;
  return (
    <g class="screen" role="img" aria-label={`${c.label}: ${t.trim() || "blank"}`}>
      <title>{[c.label, c.hint].filter(Boolean).join(". ")}</title>
      <rect class="lcd" x={c.x} y={c.y} width={c.w} height={c.h} rx={8} />
      {rows.map((r, i) => (
        <text key={i} class="lcdtext" x={c.x + c.w / 2} y={y0 + i * fs * 1.3} font-size={fs} text-anchor="middle">{r.replace(/ /g, "\u00a0")}</text>
      ))}
    </g>
  );
}
