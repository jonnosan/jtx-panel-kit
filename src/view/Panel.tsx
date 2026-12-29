/** Draws a front panel from its data and turns hands into actions. It knows no MIDI: values and lights in, actions out.
 *  For screen readers "lit" and "pressed" are kept apart: a light is said in the label; `aria-pressed` is used only for a key
 *  that can be held (latched), never for a momentary key or pad. Codes the data file refuses are drawn out of reach, with why. */
import { useEffect, useRef, useState } from "preact/hooks";
import { BAND, pathOf, type Pixels } from "../core/pixels.js";
import type { Action, Button, Control, Encoder, Fixed, Key, Knob, Light, Pad, PanelData, PixelScreen, Screen, Shape, Switch, Touch, Wheel } from "./types.js";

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
  /** the same for an endless knob's press */
  pressed?: (c: Encoder) => "down" | "latched" | null;
  /** a text screen's text: rows split at "\n", or cut every `cols` characters */
  text?: (c: Screen) => string;
  /** a pixel screen's picture; it draws itself again when the picture changes */
  pixels?: (c: PixelScreen) => Pixels | null;
  /** the brightness, 0 to 1, of a light named by a control's `lamp` */
  lamps?: (name: string) => number;
  /** how a latchable key is held, for its tooltip; "" for none */
  latchHint?: string;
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
/** A control's light: by name with a brightness, or a colour from the unit's light list. Low brightnesses are lifted, as the eye
 *  sees a lamp switched on for a tenth of the time as much more than a tenth as bright. */
export function lightOf(c: Light, p: Pick<Props, "lights" | "lamps">) {
  if (c.lamp === undefined) return lit(p.lights, c.lights?.[0]);
  const b = Math.max(0, Math.min(1, p.lamps?.(c.lamp) ?? 0));
  return b > 0 ? { color: c.lampColor ?? "#ffe88a", level: 0.12 + 0.88 * b ** 0.5 } : null;
}
/** What a screen reader says of it. */
const litWord = (c: Light, l: { level: number } | null) => (l ? (c.lamp !== undefined && l.level < 0.8 ? ", dimly lit" : ", lit") : "");
const enter = (e: KeyboardEvent) => e.key === "Enter" || e.key === " ";
/** What is under a hand is let go of when the drawing goes (the tab changes by Back, say): the hand's own "up" is never heard then. */
function useGone(letGo: () => void) {
  const now = useRef(letGo);
  now.current = letGo;
  useEffect(() => () => now.current(), []);
}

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
    : c.kind === "encoder" ? <EncoderView key={c.id} c={c} p={p} />
    : c.kind === "pixels" ? <PixelView key={c.id} c={c} p={p} />
    : c.kind === "touch" ? <TouchView key={c.id} c={c} p={p} />
    : <FixedView key={c.id} c={c} p={p} />;
  return (
    <svg class={`panel ${p.linked ? "" : "unlinked"}`} viewBox={`${x} ${y} ${w} ${h}`} role="group" aria-label={`${p.data.device} front panel`}>
      {p.data.shapes.map((s) =>
        s.look === "lamp"
          ? <LampView key={`${s.x},${s.y}`} s={s} p={p} />
          : s.look === "band"
          ? <path key="band" class="shape band" d={`M${s.x} ${s.y + s.h}V${s.y + s.r}a${s.r} ${s.r} 0 0 1 ${s.r} ${-s.r}h${s.w - 2 * s.r}a${s.r} ${s.r} 0 0 1 ${s.r} ${s.r}V${s.y + s.h}Z`} />
          : <rect key={`${s.x},${s.y}`} class={`shape ${s.look}`} x={s.x} y={s.y} width={s.w} height={s.h} rx={s.r} {...(s.fill ? { fill: s.fill } : {})} />,
      )}
      {p.data.texts.map((t) => (
        <text key={t.text + t.x} class={`t ${t.on === "dark" ? "ondark" : ""}${t.fill ? " own" : ""}`} x={t.x} y={t.y} font-size={t.size ?? 18} text-anchor={t.anchor ?? "middle"} {...(t.fill ? { fill: t.fill } : {})}>{t.text}</text>
      ))}
      {p.data.controls.map(one)}
    </svg>
  );
}

/** A light that belongs to no control. */
function LampView({ s, p }: { s: Shape; p: Props }) {
  const l = lightOf(s, p), at = { cx: s.x + s.w / 2, cy: s.y + s.h / 2 };
  return (
    <>
      <circle class="shape lamp" {...at} r={s.w / 2} {...(s.label ? { role: "img", "aria-label": `${s.label}${litWord(s, l) || ", dark"}` } : {})} />
      {l && <><circle {...at} r={s.w * 0.75} fill={l.color} opacity={0.3 * l.level} pointer-events="none" /><circle class="glow" {...at} r={s.w / 2} fill={l.color} opacity={l.level} pointer-events="none" /></>}
    </>
  );
}

function KnobView({ c, p }: { c: Knob; p: Props }) {
  const v = p.value(c);
  const drag = useRef<{ y: number; x: number; v: number } | null>(null);
  const set = (n: number) => p.act(c.id, { do: "set", value: Math.max(0, Math.min(p.max, n)) });
  const l = lightOf(c, p);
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
  const l = lightOf(c, p);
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
  useGone(stop);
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
  const l = lightOf(c, p);
  const down = useRef(false);
  const press = (on: boolean) => {
    if (down.current === on) return;
    down.current = on;
    p.act(c.id, { do: on ? "down" : "up" });
  };
  useGone(() => press(false));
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
  const l = lightOf(c, p);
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
  const l = lightOf(c, p);
  const why = refusedOf(p.data, c.code);
  const latchable = p.data.rules?.latchable?.includes(c.code) ?? false;
  const state = p.held?.(c) ?? null;
  const down = useRef(false);
  const set = (on: boolean, shift = false) => {
    if (why || down.current === on) return;
    down.current = on;
    p.act(c.id, on ? { do: "down", latch: shift } : { do: "up" });
  };
  useGone(() => set(false));
  const name = c.name ?? c.label.replace("/\n", "/").replace("\n", " ");
  const said = `${name}${c.look === "pad" ? " pad" : ""}${why ? ` (not sent: ${why})` : ""}${litWord(c, l)}${c.untested ? ", untested on a unit" : ""}`;
  const lines = c.label.split("\n");
  const most = Math.max(...lines.map((t) => t.length), 1);
  const pad = c.look === "pad";
  const fs = c.labelSize ?? (pad ? Math.min(c.h * 0.2, (c.w * 1.5) / most, 24) : Math.min(c.h * (lines.length > 1 ? 0.3 : 0.4), (c.w * 1.55) / most, 22));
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
      <title>{[said, c.hint, latchable && !why ? (p.latchHint ?? "Shift+click holds it down") : ""].filter(Boolean).join(". ")}</title>
      {l && <rect x={x0 - 6} y={y0 - 6} width={c.w + 12} height={c.h + 12} rx={pad ? 14 : 10} fill={l.color} opacity={0.3 * l.level} />}
      <rect class="cap" x={x0} y={y0} width={c.w} height={c.h} rx={pad ? 10 : 6} />
      {l && c.lamp !== undefined && <rect class="glow" x={x0} y={y0} width={c.w} height={c.h} rx={pad ? 10 : 6} fill={l.color} opacity={l.level} />}
      {state === "latched" && <rect class="latch" x={x0 + 3} y={y0 + 3} width={c.w - 6} height={c.h - 6} rx={pad ? 8 : 4} />}
      {c.arrow && <path class="arrow" d={c.arrow === "up" ? `M${c.x - fs * 0.4} ${top - fs * 1.05}h${fs * 0.8}l${-fs * 0.4} ${-fs * 0.6}Z` : `M${c.x - fs * 0.4} ${top - fs * 1.65}h${fs * 0.8}l${-fs * 0.4} ${fs * 0.6}Z`} />}
      {lines.map((t, i) => (
        <text key={i} class="t keytext" x={c.x} y={top + i * fs * 1.08} font-size={fs} text-anchor="middle">{t}</text>
      ))}
      {c.sub && <text class="t keysub" x={c.x} y={top + (lines.length - 1) * fs * 1.08 + fs * 0.95} font-size={fs * 0.62} text-anchor="middle">{c.sub}</text>}
      {c.corner && <text class="t keycorner" x={c.cornerLeft ? x0 + 6 : x0 + c.w - 9} y={y0 + (c.cornerSize ?? 17) + 5} font-size={c.cornerSize ?? 17} text-anchor={c.cornerLeft ? "start" : "end"}>{c.corner}</text>}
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

/** how far a hand may move on an endless knob and still have clicked it, pixels in any direction */
const KNOB_SLOP = 4;
/** the mouse wheel stopped for this long: what comes next is a new roll, ms */
const ROLL_PAUSE_MS = 250;
/** Where the present roll of the mouse wheel began: a page that is scrolled past a knob doesn't turn it, a roll that begins on it does. */
const rolling: { from: Element | null; at: number } = { from: null, at: -Infinity };
if (typeof window !== "undefined") window.addEventListener("wheel", (e) => {
  if (e.timeStamp - rolling.at > ROLL_PAUSE_MS) rolling.from = e.target instanceof Element ? e.target.closest(".encoder") : null;
  rolling.at = e.timeStamp;
}, { capture: true, passive: true });

/** A finger on it is for it: the page doesn't scroll. (`touch-action` in CSS isn't enough inside an SVG: Chrome scrolled.) */
const noScroll = (e: TouchEvent) => e.preventDefault();

/** Turned by dragging up or right, the mouse wheel over it or the arrow keys; pressed by a click, Enter or Space. A drag is never a
 *  click, whichever way it goes and however long the hand waited first. Enter or Space holds it down until let go, and dragging
 *  or the arrow keys then turn it while pressed. */
function EncoderView({ c, p }: { c: Encoder; p: Props }) {
  const [angle, setAngle] = useState(0);
  const drag = useRef<{ x: number; y: number; x0: number; y0: number; acc: number; moved: boolean } | null>(null);
  const down = useRef(false);
  const roll = useRef(0);
  const clicks = c.click !== undefined;
  const l = lightOf(c, p);
  const press = (on: boolean) => {
    if (!clicks || down.current === on) return;
    down.current = on;
    p.act(c.id, { do: on ? "down" : "up" });
  };
  const turn = (n: number) => {
    if (!n) return;
    setAngle((a) => a + n * c.stepDeg);
    p.act(c.id, { do: "turn", steps: n });
  };
  const end = (click: boolean) => {
    const d = drag.current;
    drag.current = null;
    if (down.current) press(false);
    else if (click && d && !d.moved && clicks) p.act(c.id, { do: "press" });
  };
  useGone(() => end(false));
  const name = c.name ?? c.label;
  const state = p.pressed?.(c) ?? null;
  return (
    <g
      class={`control encoder ${state ?? ""}`} role="spinbutton" aria-roledescription="endless knob" tabindex={0} aria-label={`${name}${c.untested ? ", untested on a unit" : ""}`}
      aria-valuetext={p.say(c) || `turn with the arrow keys${clicks ? ", press with Enter" : ""}`} data-code={c.click} onTouchStart={noScroll}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, acc: 0, moved: false };
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d) return;
        d.acc += e.clientX - d.x - (e.clientY - d.y);
        d.x = e.clientX;
        d.y = e.clientY;
        if (!d.moved && Math.hypot(e.clientX - d.x0, e.clientY - d.y0) < KNOB_SLOP) return;
        d.moved = true;
        const n = Math.trunc(d.acc / c.stepPx);
        d.acc -= n * c.stepPx;
        turn(n);
      }}
      onPointerUp={() => end(true)} onPointerCancel={() => end(false)} onBlur={() => end(false)}
      onWheel={(e) => {
        if (document.activeElement !== e.currentTarget && rolling.from !== e.currentTarget) return; // else scrolling past would turn it
        e.preventDefault();
        roll.current -= e.deltaY;
        const n = Math.trunc(roll.current / (4 * c.stepPx));
        roll.current -= n * 4 * c.stepPx;
        turn(n);
      }}
      onKeyDown={(e) => {
        if (enter(e)) {
          e.preventDefault();
          if (!e.repeat) press(true);
          return;
        }
        const n = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 5, PageDown: -5 }[e.key];
        if (n === undefined) return;
        e.preventDefault();
        turn(n);
      }}
      onKeyUp={(e) => enter(e) && press(false)}
    >
      <title>{`${name}: drag it up or right, roll the mouse wheel over it, or use the arrow keys${clicks ? "; click presses it, Enter holds it down" : ""}${c.untested ? " (untested on a unit)" : ""}`}</title>
      {l && <circle cx={c.x} cy={c.y} r={c.r + 4} fill="none" stroke={l.color} stroke-width={8} opacity={l.level} />}
      <circle class="ring" cx={c.x} cy={c.y} r={c.r} />
      <circle class="cap" cx={c.x} cy={c.y} r={c.r * 0.78} />
      <rect class="pointer" x={c.x - c.r * 0.045} y={c.y - c.r * 0.7} width={c.r * 0.09} height={c.r * 0.34} transform={`rotate(${angle} ${c.x} ${c.y})`} />
      {c.label && <text class="t" x={c.x} y={c.y + c.r + 20} font-size={12} text-anchor="middle">{c.label}</text>}
    </g>
  );
}

/** Only the bands of rows that changed get a new path; everything is sharp at any size. */
function PixelView({ c, p }: { c: PixelScreen; p: Props }) {
  const px = p.pixels?.(c) ?? null;
  const [, again] = useState(0);
  useEffect(() => {
    again((n) => n + 1); // what changed between the first drawing and now
    return px?.subscribe(() => again((n) => n + 1));
  }, [px]);
  const drawn = useRef<{ px: Pixels | null; bands: { stamp: number; paths: [number, string][] }[] }>({ px: null, bands: [] });
  if (drawn.current.px !== px) drawn.current = { px, bands: [] };
  const bands = px ? Array.from({ length: px.bands }, (_, b) => {
    const old = drawn.current.bands[b];
    if (old && old.stamp === px.stamp(b)) return old;
    return (drawn.current.bands[b] = { stamp: px.stamp(b), paths: [...px.runs(b)].map(([v, r]): [number, string] => [v, pathOf(r)]) });
  }) : [];
  return (
    <g class="screen pixels" role="img" aria-label={`${c.label}: ${p.say(c) || (px ? "a picture" : "not read yet")}`}>
      <title>{[c.label, c.hint].filter(Boolean).join(". ")}</title>
      <rect class="glass" x={c.x} y={c.y} width={c.w} height={c.h} rx={4} fill={c.palette[0]} />
      <g transform={`translate(${c.x} ${c.y}) scale(${c.w / c.width} ${c.h / c.height})`} shape-rendering="crispEdges">
        {bands.map((b, i) => (
          <g key={i} data-rows={`${i * BAND}`}>
            {b.paths.map(([v, d]) => <path key={v} d={d} fill={c.palette[v] ?? c.palette[c.palette.length - 1]} />)}
          </g>
        ))}
      </g>
    </g>
  );
}

function TouchView({ c, p }: { c: Touch; p: Props }) {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const on = useRef(false);
  const slide = (e: PointerEvent, el: Element) => {
    const b = (el.querySelector(".cap") as SVGGraphicsElement).getBoundingClientRect();
    const f = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * c.max);
    go(f((e.clientX - b.left) / b.width), f(1 - (e.clientY - b.top) / b.height));
  };
  const go = (x: number, y: number) => {
    if (at && at.x === x && at.y === y && on.current) return;
    on.current = true;
    setAt({ x, y });
    p.act(c.id, { do: "slide", x, y });
  };
  const lift = () => {
    if (!on.current) return;
    on.current = false;
    p.act(c.id, { do: "lift" });
  };
  useGone(lift);
  const said = at ? `X ${at.x}, Y ${at.y}` : (c.hint ?? "");
  return (
    <g
      class="control touch" role="application" aria-roledescription="touchpad" tabindex={0} aria-label={`${c.label}: ${said}${c.untested ? ", untested on a unit" : ""}`} onTouchStart={noScroll}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        slide(e, e.currentTarget);
      }}
      onPointerMove={(e) => on.current && slide(e, e.currentTarget)}
      onPointerUp={lift} onPointerCancel={lift} onBlur={lift}
      onKeyDown={(e) => {
        const d = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
        if (!d) return;
        e.preventDefault();
        const step = e.shiftKey ? 10 : 1, mid = Math.round(c.max / 2), near = (v: number) => Math.max(0, Math.min(c.max, v));
        go(near((at?.x ?? mid) + (d[0] ?? 0) * step), near((at?.y ?? mid) + (d[1] ?? 0) * step));
      }}
      onKeyUp={(e) => e.key.startsWith("Arrow") && lift()}
    >
      <title>{`${c.label}: slide a finger or the mouse, or use the arrow keys${c.untested ? " (untested on a unit)" : ""}`}</title>
      <defs>
        <pattern id={`dots-${c.id}`} width={16} height={16} patternUnits="userSpaceOnUse"><circle cx={8} cy={8} r={1.1} fill="currentColor" /></pattern>
      </defs>
      <rect class="cap" x={c.x} y={c.y} width={c.w} height={c.h} rx={8} />
      <rect class="dots" x={c.x} y={c.y} width={c.w} height={c.h - 32} fill={`url(#dots-${c.id})`} />
      {at && <circle class="spot" cx={c.x + (at.x / c.max) * c.w} cy={c.y + (1 - at.y / c.max) * c.h} r={10} />}
      <text class="t small" x={c.x + c.w / 2} y={c.y + c.h - 14} font-size={13} text-anchor="middle">{said || c.label}</text>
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
