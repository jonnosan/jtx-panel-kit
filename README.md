# jtx-panel-kit

Shared parts for browser panels of MIDI devices, and their first user, a mock-up of a remote panel for the Audota AVE-100
(`apps/ave100`). Local only so far. The plan is `room/web-panel-kit.md` in jtx-studio; what an editor must contain is its skill `web-editor`.

| ID | Folder | What it is |
|---|---|---|
| K1 | `src/core/` | no device and no UI library: `port` (one message in or out, log tap), `monitor` (ping, peek, poke, call), `session` (one request at a time, newest knob value wins, ping after a missed answer), `poller`, `simulator` (works in loops, drops early commands), `log` |
| K2 | `src/view/` | `Panel.tsx` draws a panel from a data file: knobs, switches, keys, pads, lights |
| K3 | `apps/ave100/` | `panel.json` (controls, lights, events, positions), `device.ts` (messages), `unit.ts` (demo unit), `sound.ts` (its singer), the pages |

    npm ci
    npm run dev          # http://localhost:5173
    npm test && npm run typecheck
    npm run single       # builds dist/ and dist/ave100-mockup.html, one file for sending
    uv run --no-project --with playwright python tests/browser.py    # clicks through it in Chrome; pictures in shots/

Nothing here has been tried on a unit, and there is no real MIDI port yet.

## For the next user of the kit (23 Dec 2026)

Jonno accepted the AVE-100 mock-up "till we have a real unit". That part waits for the unit; the kit goes on with the SR-18 as
its second user. Change the kit freely where the SR-18 needs it, but keep `apps/ave100` and its tests working: it is the check
that the kit didn't bend to one device.

How the parts fit (`apps/ave100/src/model.ts` is the example):

    const log = new Log(describe);                              // describe: this device's messages in words
    const port = tap(realPortOrSimulator, (dir, m) => log.add(dir, m));
    const session = new Session(port, ping, timeoutMs);         // nothing but the ping goes out until it is answered
    new Poller(session, reads, { gapMs, retryMs, paused });
    await session.run(async (x) => x(message, match), { key: "cutoff" });   // same key: only the newest waiting one is sent
    <Panel data={panel} lights={...} value={...} act={...} ... />          // no MIDI in the drawing: values in, actions out

| ID | Missing | Note |
|---|---|---|
| G1 | A Web MIDI port, and choosing ports | the SR-18's `core/port.ts` has the reassembler; its rules since `ce1459c` (never switch ports by itself) belong with it |
| G2 | Timers that keep time in a hidden tab | `Session`, `Poller` and `Simulator` use the page's own timers; the SR-18's `core/timer.ts` is the thing to take over |
| G3 | **Setting "busy"** | `Status.busy` is read by `Poller`, but nothing can set it, and `Session.run` doesn't refuse controls while it is set. Long jobs, "the unit is playing" and the lock between tabs all need it |
| G4 | Buttons that are held | `Panel` sends press, double and long for buttons; only pads send down and up. Chords and latch need both |
| G5 | A data wheel | relative steps that add up while waiting; `key` in `Session.run` replaces, it doesn't add |
| G6 | A text screen | `Panel` draws lights only |
| G7 | Refused controls | `Fixed` draws a control as out of reach with a reason; there is no refuse list for codes |
| G8 | Memory proven free (rule Q10) | not enforced; the AVE-100 app uses one fixed area |
| G9 | Connect screen, template, Pages build, content policy | the AVE-100's start screen is its own code |
| G10 | Shared test messages with `jtx-remote` | the codec is tested against bytes from the AVE-100 patch's own tests only |

| ID | Known traps |
|---|---|
| T1 | The time-out is 300 ms unless given. A DIN cable needs far more: count the bytes both ways |
| T2 | `SVG` in Preact: `tabindex` in lower case, or nothing on the panel can be reached by keyboard |
| T3 | `src/core` must name no device; `tests/core.test.ts` checks it |
| T4 | The simulator drops a command that arrives while one waits, as the AVE-100 does. A device that queues needs its own |

