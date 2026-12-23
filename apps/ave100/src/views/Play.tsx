import { useEffect, useRef } from "preact/hooks";
import type { Switch } from "../../../../src/view/types.js";
import { FULL, NOTES, percent } from "../device.js";
import { type Model, byId, useModel } from "../model.js";
import { Tag } from "../status.js";

function Slide({ m, id, label, off }: { m: Model; id: string; label: string; off?: string | null }) {
  const v = m.value(byId(id));
  return (
    <label class={`slide ${off ? "idle" : ""}`}>
      <span>{label}</span><output>{percent(v)}</output>
      <input id={`s-${id}`} type="range" min={0} max={FULL} step={41} value={v} onInput={(e) => m.act(id, { do: "set", value: Number(e.currentTarget.value) })} />
      {off && <small>{off}</small>}
    </label>
  );
}
export function Choice({ m, id, label, names }: { m: Model; id: string; label: string; names?: Record<number, string> }) {
  const c = byId(id) as Switch;
  const v = m.value(c);
  return (
    <div class="choice" role="group" aria-label={label}>
      <span>{label}</span>
      <div>{c.positions.map((p) => <button key={p.value} aria-pressed={p.value === v} onClick={() => m.act(id, { do: "set", value: p.value })}>{names?.[p.value] ?? p.label}</button>)}</div>
    </div>
  );
}
const Pad = ({ m, id, label }: { m: Model; id: string; label: string }) => (
  <button class="toggle" aria-pressed={m.value(byId(id)) === 1} onClick={() => (m.act(id, { do: "down" }), m.act(id, { do: "up" }))}>{label} {m.value(byId(id)) ? "on" : "off"}</button>
);

/** Two lines over time: what is sung, and what comes out. */
export function PitchTrace({ m }: { m: Model }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let id = 0;
    const draw = () => {
      id = requestAnimationFrame(draw);
      const c = ref.current;
      if (!c) return;
      const w = c.clientWidth, h = c.clientHeight, r = devicePixelRatio || 1;
      if (c.width !== Math.round(w * r)) (c.width = Math.round(w * r)), (c.height = Math.round(h * r));
      const g = c.getContext("2d");
      if (!g) return;
      const css = getComputedStyle(c);
      g.setTransform(r, 0, 0, r, 0, 0);
      g.clearRect(0, 0, w, h);
      const lo = 54.2, hi = 69.8, y = (n: number) => h - ((n - lo) / (hi - lo)) * h;
      g.font = "12px system-ui, sans-serif";
      for (let n = 55; n < 70; n++) {
        const natural = [0, 2, 4, 5, 7, 9, 11].includes(n % 12);
        g.fillStyle = css.getPropertyValue(natural ? "--grid" : "--grid2");
        g.fillRect(28, y(n), w, 1);
        if ([0, 4, 7, 9].includes(n % 12)) {
          g.fillStyle = css.getPropertyValue("--muted");
          g.fillText(`${NOTES[n % 12]}${Math.floor(n / 12) - 1}`, 2, y(n) + 4);
        }
      }
      const line = (k: "sung" | "heard", color: string, width: number) => {
        g.strokeStyle = css.getPropertyValue(color);
        g.lineWidth = width;
        g.lineJoin = "round";
        g.beginPath();
        let up = true;
        m.singer.trace.forEach((p, i) => {
          const v = p[k];
          if (v === null) return void (up = true);
          const x = 32 + ((w - 34) * (i + 330 - m.singer.trace.length)) / 330;
          up ? g.moveTo(x, y(v)) : g.lineTo(x, y(v));
          up = false;
        });
        g.stroke();
      };
      line("sung", "--sung", 2);
      line("heard", "--accent", 3);
    };
    draw();
    return () => cancelAnimationFrame(id);
  }, [m]);
  return (
    <figure class="trace">
      <canvas ref={ref} role="img" aria-label="The pitch sung and the pitch heard, over the last few seconds" />
      <figcaption><i class="sung" /> sung <i class="heard" /> heard</figcaption>
    </figure>
  );
}
export function Singer({ m }: { m: Model }) {
  useModel(m);
  const s = m.singer;
  return (
    <div class="singer">
      <div class="row">
        <button id="sing" class="main" onClick={() => void (s.playing ? Promise.resolve(s.stop()) : s.play()).then(() => m.tell())}>{s.playing ? "Stop the singer" : "Let the demo singer sing"}</button>
        <div class="choice" role="group" aria-label="Listen to"><div>
          <button aria-pressed={!s.plain} onClick={() => ((s.plain = false), m.tell())}>Through the unit</button>
          <button aria-pressed={s.plain} onClick={() => ((s.plain = true), m.tell())}>Plain voice</button>
        </div></div>
      </div>
      <PitchTrace m={m} />
      <p class="muted">The singer is made in this page, a little out of tune on purpose. The effects are our own imitation, not Audota's sound.</p>
    </div>
  );
}

export function Play({ m }: { m: Model }) {
  useModel(m);
  const s = m.state;
  const key = `${NOTES[s.root]} ${s.minor ? "minor" : "major"}`;
  const noPitch = s.pitch ? null : "The PITCH pad is off, so this does nothing now.";
  const noFx = s.effects ? null : "The EFFECTS pad is off, so this does nothing now.";
  return (
    <>
      <Singer m={m} />
      <h2>Pitch <Tag of="sound" /> <Pad m={m} id="pitch" label="PITCH" /></h2>
      <div class="grid">
        <Slide m={m} id="tune" label="Auto-Tune" off={noPitch} />
        <Slide m={m} id="harmony" label="Harmony" off={noPitch} />
      </div>
      <Choice m={m} id="scale" label="Pull to" names={{ 0: "Notes of the key", 1: "Any semitone" }} />
      <Choice m={m} id="doubling" label="Harmony sings" names={{ 0: "a third above", 1: "the same note", 2: "a third below" }} />
      <p class="now">
        {s.guide ? <>The voice follows the guide notes: see <b>Guide</b>.</>
          : s.learned && s.learn !== 10 ? <>KeyLearn: {s.learn === 0 ? "press any key button, then play the song into the unit." : "listening …"}</>
          : s.chromatic ? <>Pulls to the nearest semitone. The key ({key}) sets only the harmony.</>
          : <>Key: <b>{key}</b>. Choose it with the key buttons and the switches under them.</>}
      </p>
      <h2>Echo and reverb <Pad m={m} id="effects" label="EFFECTS" /></h2>
      <div class="grid">
        <Slide m={m} id="echo" label="Echo" off={noFx} />
        <Slide m={m} id="reverb" label="Reverb" off={noFx} />
      </div>
      <h2>Recorder and Anti-Feedback</h2>
      <div class="row">
        <button onClick={() => m.act("recorder", { do: "press" })}>{["Record", "Stop recording and play", "Record another layer", "Finish this layer", "Play"][s.recorder]}</button>
        <button disabled={s.recorder < 2 || s.recorder > 3} onClick={() => m.act("recorder", { do: "double" })}>Stop</button>
        <button disabled={s.recorder < 2} onClick={() => m.act("recorder", { do: "long" })}>Clear</button>
        <span class="muted">{m.say(byId("recorder"))}{s.recorder > 1 ? `, ${s.length.toFixed(1)} s long` : ""}</span>
      </div>
      <div class="row">
        <button onClick={() => m.act("feedback", { do: "press" })}>Next Anti-Feedback level</button>
        <span class="muted">{m.say(byId("feedback"))}</span>
      </div>
      <p class="muted">On the demo unit the recorder's lights and times work, but you don't hear a loop. Anti-Feedback and Vocal Erase have nothing to work on here: no microphone, no AUX input.</p>
      <h2>Somebody at the unit</h2>
      <div class="row">
        <button id="byhand" onClick={() => m.unit?.byHand({ knob: 3, value: Math.round(400 + Math.random() * 3600) })}>Demo: turn Reverb on the unit</button>
        <button onClick={() => m.unit?.byHand({ event: Math.floor(Math.random() * 7) })}>Demo: press a key there</button>
      </div>
      <p class="muted">What is changed on the box shows here by itself. A real knob jumps to where it points as soon as it is turned.</p>
    </>
  );
}
