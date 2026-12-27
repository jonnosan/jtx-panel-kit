# jtx-panel-kit

Shared parts for browser panels of MIDI devices, and two users of them: a mock-up of a remote panel for the Audota AVE-100
(`apps/ave100`) and the SR-18 remote panel (`apps/sr18`). A panel names a fixed commit of this repo in its build.

| ID | Folder | What it is |
|---|---|---|
| K1 | `src/core/` | no device and no UI library: `port` (one message in or out, reassembler, `Inbox` with recv and drain, log tap), `midi` (Web MIDI and the choice of ports), `timer` (worker timers, `yieldNow`), `monitor` (ping, peek, poke, call), `memory` (memory proven free), `session` (one request at a time, busy, refused codes, ping after a missed answer, `ownOnly`, `idle`), `busy`, `keys` (held keys, latch, taps, data wheel and endless knobs, `forget`), `pixels` (a pixel screen's picture), `pace` (values for a unit that drops messages sent back to back: a gap between them, the newest of each control), `asking` (a question to the owner that is awaited), `guards` (Web Lock, wake lock, beforeunload), `poller`, `simulator`, `log`, `report` (a GitHub issue, filled in) |
| K2 | `src/view/` | `Panel.tsx` draws a panel from a data file: knobs, switches, buttons, pads, keys that go down and up, a data wheel, endless knobs that click, a text screen, a pixel screen, a touchpad, lights by colour or by brightness; `LogView.tsx` the MIDI log tab; `PortPicker.tsx` the choice of ports; `hands.tsx` for controls a page draws itself: dragging until the pointer is lost, arrow keys as steps; `Links.tsx` the footer for every tab (report a bug, the firmware's source, the page's source) and a bug link for the log and Help |
| K5 | `src/install/` | putting a firmware on (27 Dec 2026): `wire` (WebUSB, one transfer at a time), `dfu` (an STM32's own update mode), `cardfolder` (the unit's memory card in this computer), `recipe` (ours made from the owner's file, every step checked by SHA-256), `send` (`sendBlocks` for a unit that answers every block, `sendTimed` for one that says nothing), `job` (progress, stop, what a broken attempt left, one tab at a time, a power warning that survives a reload), `walk` (steps an owner does by hand, with ticks, kept over a reload) |
| K6 | `src/files/` | `bytes` (SHA-256, CRC-32, hex), `zip` (reads zip files), `save` (a file that matters: saved, given, no or failed) |
| K7 | `src/app/`, `src/style/` | the page: `Shell` (header, tabs with Back, notices, footer), `Start`, `Steps`, `Sending`, `Trouble` (ports, causes, take over), `Strip` (the small panel), `Untested`, `Question` (draws `core/asking`), `FilePick` (a button that takes a file), `useLive`, and the look all panels share (`base.css`: set `--accent` and `--onaccent`). `core/claims` holds what was tried on a unit |
| K8 | `src/core/link.ts` | the unit a page works with: connecting, following the ports, one tab at a time with taking over, letting go, also of the unit that is left when the owner chooses another port. `view/act` turns hands on the drawn panel into keys |
| K9 | `src/build/`, `src/testing/` | `vite.mjs` (the whole build config of a panel: `panel(import.meta.url)`, with `files` for files of the repo at fixed addresses), `single.mjs` (a page as one file); fakes for tests and demo units: MIDI ports, a chip in update mode, a card |
| K3 | `apps/ave100/` | `panel.json` (controls, lights, events, positions), `device.ts` (messages), `unit.ts` (demo unit), `sound.ts` (its singer), the pages |
| K4 | `apps/sr18/` | `panel.json` (48 keys, pads, screen, dial, rules, memory proven free), `device.ts` (monitor ops, the key writer), `meaning.ts` (the log's words), `unit.ts` (demo unit), `model.ts`, the pages |

    npm ci
    npm run dev          # the AVE-100 at http://localhost:5173; npm run dev:sr18 for the SR-18
    npm test && npm run typecheck
    npm run build        # dist/ave100/ and dist/sr18/
    npm run single       # dist/ave100-mockup.html, one file for sending
    uv run --no-project --with playwright python tests/browser.py    # clicks through both in Chrome; pictures in shots/
                                                                      # ONLY=sr18 for the SR-18 alone
    npm run build:parts && uv run --no-project --with playwright python tests/parts.py    # the question, dragging, the file button

A panel names a fixed commit (`git+https://github.com/jonnosan/jtx-panel-kit.git#COMMIT`), imports `jtx-panel-kit/core/session` and so on, and
has `defineConfig(panel(import.meta.url))` as its Vite config. The tests use fakes only: no test opens a real port or USB device. What was
tried on a real unit, and when, is in each page's own table of claims.

## How the parts fit

`apps/sr18/src/model.ts` is the fuller example:

    const log = new Log(describe, 2048);                        // describe: this device's messages in words (poll, group, hidden)
    const ports = new MidiPorts(await requestMidi()); // remembers the owner's ports by itself; only on the owner's click; or a Simulator for the demo unit
    const session = new Session(tap(ports.port, log.add), ping, timeoutMs, undefined, { refused, heard: (build) => ... });   // the ping's answer
    ports.watch((link, back) => { if (link !== "open") session.unplugged(); if (back) session.recheck(); });
    const keys = new Keys(session, { down, up, upAtOnce }, keyRules(panel.rules));   // held keys, latch, wheel
    new Poller(session, reads, { gapMs, retryMs, paused });
    holdUnit("device-unit", session.busy);  guardJobs(session);  // one tab at a time; long jobs keep the screen awake
    await session.run(job, { key: "cutoff", control: true });   // a knob: replaces a waiting value, goes to the back
    await session.job("backing up", async (x) => ...);          // a long job: controls refused, polling waits. { goesOn: true }: see S3
    <Panel data={panel} held={...} text={...} act={...} ... />  // no MIDI in the drawing: values in, actions out

## What was missing, and where it is now

| ID | Part | State |
|---|---|---|
| G1 | A Web MIDI port, and choosing ports | **done** (`midi.ts`, `port.ts`, `PortPicker.tsx`): reassembler (real-time bytes out, also inside a SysEx; pieces joined), in and out chosen apart, no first-port default, names remembered by itself in the browser, one key per page address (one match only; `null` turns it off), never switches port: unplugged sends nothing, the same port back (same id, or the one port with its name) is taken again and the session pings first; a port that won't open says another program may have it; `send(m, at)` timestamped. Tested against a fake Web MIDI only |
| G2 | Timers that keep time in a hidden tab | **done** (`timer.ts`, `timer-worker.ts`): Session, Poller and Simulator use them; page timers where there is no worker, on `file:`, or when it dies. The build's policy has `worker-src 'self'`; the single file has no worker and uses page timers |
| G3 | Setting "busy" | **done** (`busy.ts`, `Session`, `guards.ts`): a counter of reasons, each holding back controls, polling, both or neither; `Session.job` for long jobs (refused while any reason is open); another tab's Web Lock says busy after 500 ms; wake lock and beforeunload while a job runs. The SR-18 page says "the unit is playing" without holding STOP back |
| G4 | Buttons that are held | **done** (`keys.ts`, `Panel` kind `key`): down and up for any key, latch from the data file's `latchable`, release all; let go on the stop key, busy, unplug, silence (the ups go when it answers again), unload (`releaseAtOnce`) and a hold past `holdMs` |
| G5 | A data wheel | **done** (`keys.ts`, `Panel` kind `wheel`): steps add up while waiting, at most `most`, one at a time, each behind what was asked meanwhile; dropped on stop, busy and unplug. Drag round, mouse wheel (once focused), arrow keys |
| G6 | A text screen | **done** (`Panel` kind `screen`): monospace rows from a value the page polls |
| G7 | Refused controls | **done**: `rules.refused` in the data file; drawn crossed out with the reason; refused by `Keys` and again by `Session.run({ code })` in every path |
| G8 | Memory proven free (rule Q10) | **done** (`memory.ts`): the device app's list, checked; `Monitor.encode` refuses a poke outside it, and every poke when there is none |
| G9 | Connect screen, template, Pages build, content policy | partly: per-app builds and the policy (with `worker-src`) are here; the port picker and the start screen are kit parts; no template, no Pages build |
| G10 | Shared test messages with `jtx-remote` | left: the SR-18's frames are checked by hand against sr18-librarian's, not replayed from `jtx-remote`'s vectors |

| ID | Part added for pages with a pixel screen and endless knobs (25 Dec 2026) | How |
|---|---|---|
| N1 | A pixel screen | `Pixels(width, height)`, `put(area, shades)`: whole or in pieces, any size, up to 256 shades. `Panel` kind `pixels` with `palette`, prop `pixels`; only the bands of 8 rows that changed are drawn again. Tested at 128 x 64 and 320 x 240 |
| N2 | Knobs that turn without end and click | `Panel` kind `encoder` (`inc`, `dec`, `click`): drag, mouse wheel, arrow keys; a click is `press`, held still 0.3 s is `down` until let go, and it turns while down. `rules.wheels[id]`, `keys.turn(n, id)`; `KeySender.step` where a step is one message; steps that wait go before a click that came after them |
| N3 | Light brightness | a control's `lamp` (a name) and `lampColor`, prop `lamps(name)` 0 to 1. The app's CSS may style `.glow`. `lights` with colours work as before |
| N4 | A key's down and up as one job | `rules.tap { afterMs, forMs }`: let go sooner than `afterMs` it is one job, held longer it goes down by itself; another key or knob used meanwhile makes it the held one. Without `tap` keys behave as before |
| N5 | LICENSE | MIT |
| N6 | Beside them: a touchpad (`Panel` kind `touch`, actions `slide`, `lift`); a *soft* miss (`x(message, match, ms, true)`: the caller pings itself, the session stays up); strips and texts with their own `fill`; `labelSize`; `latchHint` | knobs and touchpad keep a finger's drag for themselves (CSS `touch-action` inside an SVG didn't: Chrome scrolled the page) |

| ID | Part added for a unit that must hear nothing but the job (27 Dec 2026, from the A-Station DSP page) | How |
|---|---|---|
| U1 | Only a long job's own messages while a reason holds polls | `new Session(port, ping, ms, now, { ownOnly: true })`: while a reason holds polls nothing runs but `Session.job`'s own work, key ups included (they go when it ends). Without it, as before: only polling and `held` jobs wait |
| U2 | A job that waits as polling does | `run(fn, { held: true })`: waits while a reason holds polls, otherwise in its turn, before polling |
| U3 | No send into a reason begun during a ping | a job taken from the queue that may not run when its ping comes back goes back to the front and waits (with or without `ownOnly`) |
| U4 | Waiting for the line to be quiet | `session.idle()`: resolves once no job runs, for a caller that then talks to the port itself under its own reason |
| U5 | Keys: no up without a down, and a unit that restarts | an up whose down was refused or never asked for queues nothing (a doubtful session would ping for it); a down still on its way keeps its up. `keys.forget()`: the unit restarted (an update), so held, latched and owed keys are dropped and the downs, taps and ups still queued send nothing |
| U6 | Starting only once the unit is this tab's | `holdUnit(name, busy, { onHeld })`: told when the Web Lock is this tab's, at once where the browser has no locks |
| U7 | Ports that can't be changed just now | `<PortPicker locked="why" />`: the choice is shown, not offered, and the reason said. `""` or left out: as before |

| ID | Part that the pages had each written for themselves (27 Dec 2026) | How |
|---|---|---|
| S1 | Values a gap apart | `new Pacer({ gapMs, send, failed })`: `set(control, value)`, the first at once, then the newest of each, each in its place; `clear(which)`, `idle()`. `sendPaced` for a list inside a job. It doesn't know the session: ask `busy.holds("controls")` before `set`, wait for `idle()` before a job, `clear()` when the unit or the program goes |
| S2 | A question in the page | `if (!(await asking.ask({ lines, yes, no }))) return;` and `<Question asking={asking} />` once. The safe answer comes first and has the focus; Escape, and the browser closing it, are no. Time has passed when it is answered: look again whether it is still the same unit |
| S3 | A port that comes back in the middle of a job, or is changed | the job's next request fails with `PortBack` (a `NoAnswer`) and nothing goes out but the ping before the next job. `{ goesOn: true }` in `run` or `job`: the session pings, then the job goes on (the request that was under way is still lost: the job sees a `NoAnswer` and asks again). A job that sends the ping itself and is answered may go on too, to tidy up. A job that also sends by `port.send` asks `session.line(x).check()` before each message. `SendJob` over `MidiPorts.stream()` is no job of the session and keeps its own rule: it ends at the first break |
| S4 | Ports not changed under a job, and keys let go before | `ports.guard((side, id) => ...)`: told before the change, false refuses. `Link` does it by itself: it refuses while a long job runs and says so, and calls the page's `leave` for the unit that is left |
| S5 | The ping's answer | `session.answer`, there before "ready" is told and null again when the unit goes; the option `heard(answer)` is told both ways |
| S6 | Controls the page draws itself | `drag(e, from, to, hold)`, `stepOf(key)` (`view/hands`), `<FilePick>` |
| S7 | Files of the repo at fixed addresses | `panel(import.meta.url, { files: { "dsp/": "./dsp/*.syx" } })`, no copy in `public/`; the dev server has them too; nothing found stops the build |

| ID | Left, or found on the way |
|---|---|
| L1 | The SR-18 panel at 390 px wide: the whole panel scales down, so the number keys are about 9 px high. The librarian draws the groups apart and taller there; the kit's `Panel` can't yet |
| L2 | A late *ping* reply can be taken for the next ping's (the monitor's replies carry no sequence number); after it a request's own match still refuses it |
| L3 | `sendTimed` waits between messages by the kit's timers; it doesn't hand the browser messages ahead of time, as the SR-18 librarian does. For HID: `openHid` (`install/wire`) and `sendBlocks` |
| L6 | `apps/sr18` has PLAY and STOP swapped (PLAY is 19, STOP 20): don't copy its `panel.json` |
| L5 | `tests/kit.test.ts` "a wheel kept turning can't hold a key back" counts messages against a clock and fails now and then (6 of 20 runs on `c227f35`, before the N parts); run it again |
| L4 | The HD44780 character font of Wokwi Elements (MIT) is the one to take if a device's screen is that kind (plan PA5) |

| ID | Known traps |
|---|---|
| T1 | The time-out is 300 ms unless given. A DIN cable needs far more: count the bytes both ways. A call that takes long passes its own (`x(message, match, ms)`) |
| T2 | An SVG element in Preact: `tabindex` in lower case, or the control can't be reached by keyboard. `Panel` does (a test checks it); a page's own drawing must too. HTML elements take `tabIndex` |
| T3 | `src/core` and `src/view` must name no device; `tests/core.test.ts` checks it |
| T4 | The simulator drops a command that arrives while one waits, as the AVE-100 does; `{ queue: n }` gives it an input buffer, as the SR-18 demo has (a poke and a call sent at once both arrive) |
| T5 | Without `worker-src 'self'` in the policy the timer worker is refused, silently: Help on the SR-18 page says which timers run |
| T6 | `aria-pressed` only for keys that can be held: a momentary key or pad says "lit" in its label, never "pressed" |
| T7 | npm writes the kit as `git+ssh` into `package.json` and `package-lock.json`, whatever was typed. Change both to `git+https` before a push, or nobody without a key of ours can build the page. `grep -n git+ssh package.json package-lock.json` must find nothing |
| T8 | `app/Steps` gives each step's `<li>` the id `step-ID` (and uses `step`, `back`, `next`, `missing`). A page's own part with such an id is found second, or never: don't use them |
| T9 | `drag` needs `touch-action: none` on the element, and inside an SVG on the `<svg>` itself: else a finger scrolls the page |
| T10 | A list of ports that the owner changed holds the new name also when the choice was refused. `PortPicker` puts it back; a page's own list must be drawn again (`ports.refused`) |
| T11 | `Link`'s `leave` and `last` must send at once, in messages that need no answer: what waits in the session's queue goes to the next port, or nowhere |
| T12 | A page tested against a kit that is a link in `node_modules`: `tsc --preserveSymlinks`, or its types come twice |
