# jtx-panel-kit

Shared parts for browser panels of MIDI devices that run our own firmware, and a whole page made of them to begin a new one from.

## Start a new panel

    npm ci
    node tools/new-panel.mjs NAME "Device name" --accent "#8ab4ff" --maker "Its maker" --wiki FOLDER

That makes the folder NAME beside the kit, wherever you are: a repo of its own, on the kit at its present commit. `--dir PATH` puts it elsewhere. `--link`
installs at once with this clone of the kit linked in, for work on both or while the kit's commit isn't pushed; then leave out `npm ci`. (All options: the
top of `tools/new-panel.mjs`, or run it without a name.) What it makes already works, for an invented device:

    cd ../NAME && npm ci
    npm run dev
    npm run typecheck && npm test && npm run walk     # walk: the whole page in Chrome, held to the list of what every page must have (needs uv)

One row of the walk fails, and is meant to: C25, until nothing is left of what the generator couldn't replace: the file name `EXAMPLE.BIN`, the links to
`example.com`, the maker (without `--maker`), the wiki folder (without `--wiki`: the device's folder on wiki.jamtronix.com, which every tab and Help link to),
the USB vendor 0. It names each place. It can't know the rest, so look for these too: the texts on the display
and the names in `src/demo.ts`, the SysEx header in `src/device.ts`, the CC table and the keys of the update mode in `src/words.tsx`, `README.md` and
`INSTALL.md`, the version "1.0+" in `firmware/patch.json`.

Then change what is the device's own. Each file says at its top what belongs in it.

| ID | File | Holds |
|---|---|---|
| D1 | `src/device.ts` | the messages, and what each means in words. A SysEx protocol of your own: `core/frames`, and the list at the top of the file |
| D2 | `src/demo.ts` | the pretend unit: with our firmware, with the maker's, and in update mode |
| D3 | `src/panel.json` | the drawing of the front, which keys may be held, which are never sent |
| D4 | `src/install.ts`, `src/pretend.ts`, `firmware/`, `src/recipe.json` | how firmware gets in (it lists the other ways: HID, SysEx, STM32, a card, a chip); the size of the maker's file; the source of our bytes; the recipe, which `npm run recipe` makes from them (`firmware/README.md`), for a file that grows and for one changed in place |
| D5 | `src/words.tsx`, `index.html`, `README.md`, `INSTALL.md` | every text that names the device |
| D6 | `src/claims.ts` | what was tried on a real unit: the labels, Help and the README come from it |
| D7 | `src/model.ts`, `src/views/` | what the page follows on the unit, and what it adds to the panel |
| D8 | `checklist.json` | what the walk can't know by itself, and the rows this page is excused from, with reasons (`src/testing/checklist.mjs`) |
| D9 | `tests/` | `page.test.ts` takes ids, codes and messages from D1 and D3; what is this device's alone stands in `THIS` at its top. `install.test.ts` takes the blocks from D4. A device with no key that is refused or held leaves those tests out by itself |

`src/main.tsx` hands it all to `startPanel` (`app/panel`), which draws the rest. More tabs: `tabs`; names that they must keep off are T8 below. A button of
your own that holds a note: `holdNote` and `useLetGo` (K2). A view in place of one of the kit's: `Firmware`, `Help`.
A page that needs another frame uses `app/Shell` and the parts below by themselves, as the first pages do.

To work on the kit and a panel at once: `node tools/fleet.mjs --link DIR` puts this clone of the kit in place of the pinned commit, in `node_modules` only
(`new-panel ... --link` does it at once). `npm ci` puts the pinned one back.

## The template and the test bed

`example/` is both: there is no second copy. What `new-panel` makes is `example/` with other names, and what the kit changes is tried on it.

    npm run dev            # the example, at http://localhost:5173
    npm run typecheck && npm test
    npm run walk           # builds the example and walks it; -- --shots FOLDER for pictures, -- --only C22 to see one row at the end
    npm run parts          # what only a browser can test and the example doesn't have: other kinds of control, a question, dragging, the Sound code tab, and the
                           # installer's other roads (tests/routes.ts): SysEx over the page's own connection, a unit that rewrites its update mode, one that is written to while it runs

## The panels on it

    node tools/fleet.mjs                       # which commit each is pinned to (tools/fleet.json), and how far behind it is
    node tools/fleet.mjs --test [PANEL|DIR]    # typecheck, tests and build of each with this clone of the kit, in temporary clones; --walk for the walk too
    node tools/fleet.mjs --pin COMMIT DIR      # raises a pin: git+https in package.json and package-lock.json, and the workflow

`.github/workflows/panel.yml` is every panel's build and publishing: `main` at its address, a branch `next` at `/next/`. The two are built on
two machines, and a third puts them together: nothing in `next` can stop the live page, or change it. With `walk: true`, as new panels have it, the page is also
walked in Chrome there, and nothing is published while a row fails, so none of the example's texts goes public by accident.

## The parts

| ID | Folder | What it is |
|---|---|---|
| K1 | `src/core/` | no device and no UI library: `port` (one message in or out, reassembler, `Inbox` with recv and drain, log tap), `midi` (Web MIDI and the choice of ports), `timer` (worker timers, `yieldNow`), `monitor` (ping, peek, poke, call), `frames` (SysEx with commands of its own), `memory` (memory proven free), `session` (one request at a time, busy, refused codes, ping after a missed answer, `ownOnly`, `idle`), `busy`, `keys` (held keys, latch, taps, data wheel and endless knobs, `forget`), `pixels` (a pixel screen's picture), `pace` (values for a unit that drops messages sent back to back: a gap between them, the newest of each control), `line` (the port both ways, past the session, for a job that is answered), `asking` (a question to the owner that is awaited), `guards` (Web Lock, wake lock, beforeunload), `hands` (a value a hand has set, until the unit says it), `notes` (notes held down), `poller`, `simulator`, `log`, `report` (a GitHub issue, filled in) |
| K2 | `src/view/` | `Panel.tsx` draws a panel from a data file: knobs, switches, buttons, pads, keys that go down and up, a data wheel, endless knobs that click, a text screen, a pixel screen, a touchpad, lights by colour or by brightness; `Keyboard.tsx` two octaves, also from the computer's keys; `LogView.tsx` the MIDI log tab; `PortPicker.tsx` the choice of ports; a round light that belongs to no control is a shape with look "lamp" and a `lamp`; `hands.tsx` for controls a page draws itself: dragging until the pointer is lost, arrow keys as steps, a button that holds a note (`holdNote`, `useLetGo`); `Links.tsx` the footer for every tab (report a bug, the firmware's source, the page's source) and a bug link for the log and Help |
| K5 | `src/install/` | putting a firmware on (27 Dec 2026): `wire` (WebUSB, one transfer at a time), `dfu` (an STM32's own update mode), `cardfolder` (the unit's memory card in this computer), `recipe` (ours made from the owner's file, every step checked by SHA-256), `send` (`sendBlocks` for a unit that answers every block, `sendTimed` for one that says nothing), `job` (progress, stop, what a broken attempt left, one tab at a time, a power warning that survives a reload), `walk` (steps an owner does by hand, with ticks, kept over a reload), `installer` (the usual steps from the risks to "did it take?", for any unit the page can write to: the device gives a `Route`) |
| K6 | `src/files/` | `bytes` (SHA-256, CRC-32, hex), `zip` (reads zip files), `save` (a file that matters: saved, given, no or failed) |
| K7 | `src/app/`, `src/style/` | the page: `panel` (`startPanel`: a whole page from a device's own files), `Firmware` and `Help` (its tabs), `words` (what texts a device gives), `Shell` (header, tabs with Back, notices, footer), `Start`, `Steps`, `Sending`, `Trouble` (ports, causes, take over), `Strip` (the small panel), `Untested`, `Question` (draws `core/asking`), `FilePick` (a button that takes a file), `useLive`, and the look all panels share (`base.css`: set `--accent` and `--onaccent`; `panel.css` for the drawing). `core/claims` holds what was tried on a unit |
| K8 | `src/core/link.ts`, `src/core/unit.ts` | the unit a page works with: connecting, following the ports, one tab at a time with taking over, letting go, also of the unit that is left when the owner chooses another port. `unit` is the model on top of it that a device's own extends. `view/act` turns hands on the drawn panel into keys |
| K9 | `src/build/`, `src/testing/` | `vite.mjs` (the whole build config of a panel: `panel(import.meta.url)`, with `files` for files of the repo at fixed addresses), `single.mjs` (a page as one file), `recipe.mjs` (a recipe from the maker's file and ours); `checklist` (the walk); fakes for tests and demo units: MIDI ports, a chip in update mode, a card |
| K10 | `src/soundcode/`, `app/SoundCode` | programs of ours for a device's sound chip: `loader`, `program` (the file), `code` and the tab. See "Programs for a sound chip" |
| K11 | `src/chips/` | one folder for each chip: `tms57002` has `asm`, `check`, `coef`, and `chip`, which puts them together for `soundcode/program`. Only a page that imports it has it |

A panel names a fixed commit (`git+https://github.com/jonnosan/jtx-panel-kit.git#COMMIT`), imports `jtx-panel-kit/core/session` and so on, and
has `defineConfig(panel(import.meta.url))` as its Vite config. The tests use fakes only: no test opens a real port or USB device. What was
tried on a real unit, and when, is in each page's own table of claims.

## How the parts fit

`startPanel` and `UnitModel` do this for a page. By hand:

    const log = new Log(describe, 2048);                        // describe: this device's messages in words (poll, group, hidden)
    const ports = new MidiPorts(await requestMidi()); // remembers the owner's ports by itself; only on the owner's click; or a Simulator for the demo unit
    const session = new Session(tap(ports.port, log.add), ping, timeoutMs, undefined, { refused, heard: (build) => ... });   // the ping's answer
    ports.watch((link, back, another) => { if (link !== "open") session.unplugged(); if (back) session.recheck(another); });   // another: what waited is never sent to it
    const keys = new Keys(session, { down, up, upAtOnce }, keyRules(panel.rules));   // held keys, latch, wheel
    new Poller(session, reads, { gapMs, retryMs, paused });
    holdUnit("device-unit", session.busy);  guardJobs(session);  // one tab at a time; long jobs keep the screen awake
    await session.run(job, { key: "cutoff", control: true });   // a knob: replaces a waiting value, goes to the back
    await session.job("backing up", async (x) => ...);          // a long job: controls refused, polling waits. { goesOn: true }: see S3
    <Panel data={panel} held={...} text={...} act={...} ... />  // no MIDI in the drawing: values in, actions out

## Programs for a sound chip

Where our firmware can put a program of ours into the unit's sound chip (28 Dec 2026, from the VP303, Drum Station and A-Station pages):

| ID | Part | What it does | What the device gives |
|---|---|---|---|
| D1 | `soundcode/loader` | runs the steps of a load in their order, the switch-over last; puts back what was displaced on any fault, and when the owner presses Stop; `runs` says what plays now, or that it isn't known; refuses while another job has the unit; after a break in the connection it pings before it puts anything back. Storing a program in the unit is the same kind of job | the steps: messages, checks, what counts as right, `c.undo` for what must be put back, `LoadFault` where the unit said what runs |
| D2 | `soundcode/program` | one JSON file: name, words or source text, tables beside it, starting values, controls in real units, for which device and chip; `compile` finds what is wrong and says it in words. A format that a device had before stays as it is (`own`), with fields of its own (`more`) | the chip: how a place is written, what a value becomes, the checks |
| D3 | `soundcode/code`, `app/SoundCode` | the tab: what runs, loading, stopping, the running program's controls, back to the stock sound, saving, a file of the owner's own with its findings, storing. The device's own parts go inside a program's card (`within`) or at the end (`children`). `Findings` alone for a page with an editor | a `CodeDevice` |
| D4 | `chips/tms57002` | assembler, disassembler, checks, coefficients. `tms57002(board)`: how the chip is built into the device (sample rate, setup words, the slot its processor reads through) | the board |

    const loader = new Loader({ job: (why, fn) => session.job(why, fn), ping: (x) => x(ping.message, ping.match), tell });   // one for each session
    const code = new SoundCode({ programs: [...], loader: () => loader, load: (p, values) => steps(p, values), back: () => [...], ... }, tell);   // one for the page
    <SoundCodeView code={code} mark={(p) => <Untested of={CLAIMS[p.id]} />} />      // and import "jtx-panel-kit/style/soundcode.css"

A full example on a pretend chip: `tests/pretendchip.ts` (the steps) and `tests/parts/soundcode.tsx` (the tab).

## What was missing, and where it is now

| ID | Part | State |
|---|---|---|
| G1 | A Web MIDI port, and choosing ports | **done** (`midi.ts`, `port.ts`, `PortPicker.tsx`): reassembler (real-time bytes out, also inside a SysEx; pieces joined), in and out chosen apart, no first-port default, names remembered by itself in the browser, one key per page address (one match only; `null` turns it off), never switches port: unplugged sends nothing, the same port back (same id, or the one port with its name) is taken again and the session pings first; a port that won't open says another program may have it; `send(m, at)` timestamped. Tested against a fake Web MIDI only |
| G2 | Timers that keep time in a hidden tab | **done** (`timer.ts`, `timer-worker.ts`): Session, Poller and Simulator use them; page timers where there is no worker, on `file:`, or when it dies. The build's policy has `worker-src 'self'`; the single file has no worker and uses page timers |
| G3 | Setting "busy" | **done** (`busy.ts`, `Session`, `guards.ts`): a counter of reasons, each holding back controls, polling, both or neither; `Session.job` for long jobs (refused while any reason is open); another tab's Web Lock says busy after 500 ms; wake lock and beforeunload while a job runs. |
| G4 | Buttons that are held | **done** (`keys.ts`, `Panel` kind `key`): down and up for any key, latch from the data file's `latchable`, release all; let go on the stop key, busy, unplug, silence (the ups go when it answers again), unload (`releaseAtOnce`) and a hold past `holdMs` |
| G5 | A data wheel | **done** (`keys.ts`, `Panel` kind `wheel`): steps add up while waiting, at most `most`, one at a time, each behind what was asked meanwhile; dropped on stop, busy and unplug. Drag round, mouse wheel (once focused), arrow keys |
| G6 | A text screen | **done** (`Panel` kind `screen`): monospace rows from a value the page polls |
| G7 | Refused controls | **done**: `rules.refused` in the data file; drawn crossed out with the reason; refused by `Keys` and again by `Session.run({ code })` in every path |
| G8 | Memory proven free (rule Q10) | **done** (`memory.ts`): the device app's list, checked; `Monitor.encode` refuses a poke outside it, and every poke when there is none |
| G9 | Connect screen, template, Pages build, content policy | **done** (`app/panel`, `example/`, `tools/new-panel.mjs`, `.github/workflows/panel.yml`, `build/vite.mjs`) |
| G10 | Shared test messages with `jtx-remote` | left: the SR-18's frames are checked by hand against sr18-librarian's, not replayed from `jtx-remote`'s vectors |

| ID | Part added for pages with a pixel screen and endless knobs (25 Dec 2026) | How |
|---|---|---|
| N1 | A pixel screen | `Pixels(width, height)`, `put(area, shades)`: whole or in pieces, any size, up to 256 shades. `Panel` kind `pixels` with `palette`, prop `pixels`; only the bands of 8 rows that changed are drawn again. Tested at 128 x 64 and 320 x 240 |
| N2 | Knobs that turn without end and click | `Panel` kind `encoder` (`inc`, `dec`, `click`): drag, mouse wheel, arrow keys; a click is `press`, a drag never is one, whichever way it goes and however long the hand waited first; Enter or Space held is `down` until let go, and it turns while down. The mouse wheel turns it when the roll begins over it, not when the page is scrolled past. `rules.wheels[id]`, `keys.turn(n, id)`; `KeySender.step` where a step is one message; steps that wait go before a click that came after them |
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
| S3 | A port that comes back in the middle of a job, or is changed | the job's next request fails with `PortBack` (a `NoAnswer`) and nothing goes out but the ping before the next job. What only waited, but for polling, fails too where another port was chosen (I4). `{ goesOn: true }` in `run` or `job`: the session pings, then the job goes on (the request that was under way is still lost: the job sees a `NoAnswer` and asks again). A job that sends the ping itself and is answered may go on too, to tidy up. A job that also sends by `port.send` asks `session.line(x).check()` before each message. `SendJob` over `MidiPorts.stream()` is no job of the session and keeps its own rule: it ends at the first break |
| S4 | Ports not changed under a job, and keys let go before | `ports.guard((side, id) => ...)`: told before the change, false refuses. `Link` does it by itself: it refuses while a long job runs and says so, and calls the page's `leave` for the unit that is left |
| S5 | The ping's answer | `session.answer`, there before "ready" is told and null again when the unit goes; the option `heard(answer)` is told both ways |
| S6 | Controls the page draws itself | `drag(e, from, to, hold)`, `stepOf(key)` (`view/hands`), `<FilePick>` |
| S7 | Files of the repo at fixed addresses | `panel(import.meta.url, { files: { "dsp/": "./dsp/*.syx" } })`, no copy in `public/`; the dev server has them too; nothing found stops the build |

| ID | Part that keeps the page and an install out of each other's way (28 Dec 2026) | How |
|---|---|---|
| I1 | Nothing takes the unit away while it is written to | `link.hold(why, { powerOn })`: until it ends no connecting, no demo unit, no other port, no `disconnect()`, no other tab. `install/installer` asks for it from the search for the unit to the end, on every road, also while another tab writes. Where the browser can't say whether one does, only the power has to stay on (`link.powerOn`), until the browser can say, or its owner has looked and says that none is (`installer.sure()`): the Firmware tab shows nothing else meanwhile, and the other tabs a notice. A view of the page's own over a `SendJob` asks `job.unsure`, and has `Unsure` (`app/Sending`). `startPanel` and `app/Firmware` tie the two together; a page with a frame of its own calls `installer.tie(link)`. With `powerOn`, `Trouble` and Help keep their causes to themselves; a Help or other view of the page's own must do the same: while `m.link.powerOn` is set, `<PowerOn why={m.link.powerOn} />` (`app/Trouble`) in place of whatever would have a unit switched off or unplugged |
| I2 | A firmware over the page's own MIDI connection | `Route.midi: true`, `open: async () => link.stream()`. From the step `find` on `link.hush` keeps the unit quiet: no ping, no reading, no key, only the stream, until its owner asks it at the end (`installer.ask()`), or has switched it off after a break. While another tab writes, and after a break, the unit is kept quiet on every road, also while the page practises: its MIDI cables may be in though its update goes over USB |
| I3 | What a page finds when it is loaded | in the last part (`keepOnFrom`): the step that says to leave the power on, the way it was going. After a break, also one before anything was written (the mark NAME`:begun`, kept from the first message on): `mustGo`, a power cycle first, said by its owner (`wasOff()`), or seen by the page where the unit has no power but the cable's (`goneIsOff: true` beside `whenGone`); a card or a chip needs none, `powerCycle: false`; one that must stay on: O2. A sender of the page's own calls `watch.begun?.()` before its first message. If nobody knows which way it was going, the first step asks. Sent whole to a unit that says nothing: "hasn't answered since", until it does |
| I4 | Another port, chosen by the owner | `ports.watch((link, back, another) => ...)`, `session.recheck(another)`: what waited fails with `PortBack` and never reaches the other unit; polling goes on there after a ping. The same port gone and back: what waited failed when it went. `Link` does it; a page that wires its own session must pass `another` on |
| I5 | The maker's bytes in a recipe | `build/recipe.mjs` also counts pieces of 8 bytes, prints the share and stops above 5%, above 2048 of them in all, and where 512 of our bytes are mostly the maker's. `--makers-bytes 8%` lets so many through, knowingly, but never such a stretch |

For a unit whose original firmware answers too, or that takes its firmware while it runs (28 Dec 2026, from the DEQ2496 page). Each is an option of its own; a page
without them behaves and reads as before. All of them at work, on a pretend unit: `tests/routes.ts` (`RunningUnit`, `runningRoute`) and
`tests/parts/routes.tsx?road=running`.

| ID | Option | What it does |
|---|---|---|
| O1 | `override get ours(): boolean \| null` in the page's `UnitModel` | whether what answers is our firmware; null: not known yet. The last step says "is on it" only if the firmware that was sent answers, and otherwise which one does; what an install left open is ended only by that answer too. With O2, or for a silent route with O4, `installer.proof(m.ours)` says it for a view of the page's own. Left out: whatever answers a real unit's page is ours |
| O2 | `Route.stayOn: true` | after a break the unit must stay on and is sent the file again. Said in the failed step, in a notice on every tab, in other tabs, on a tab that practises, and after a reload. Until a file is in whole, no text of the kit's has the unit switched off, the lists of causes and troubles are kept back (`link.powerOn`), and the page sends the unit nothing but the file. Its owner is asked nothing before the next try. After an install the answer of the firmware that was sent counts only once the unit has been off and on: the other one answered in between, or its owner says so with the button "It has been off and on since" (`installer.restarted()`). The step that finds the unit is "Find the unit", the way back to it "Back to finding the unit", and no text of the kit's says that the unit is in its update mode. `installer.mustStay` for a view of the page's own |
| O3 | `InstallWords.sending.hands`, `sending.offAnyway` | the line on what not to touch, and until when; what to do if the unit was switched off all the same. Both have a text of the kit's if left out |
| O4 | `PanelWords.originalAnswers: true` | the start cards, the causes of no answer, the report and the last step no longer take a silent unit for a stock one; going back ends with asking the unit, and the original firmware's answer is the proof; the demo unit keeps `AtTheUnit` with its original firmware. It needs O1. In `checklist.json`: `"originalAnswers": true`. One of the page's own `causes` must then link to `#firmware`, since the kit's that did is gone (the walk's C20) |
| O5 | `PanelWords.play: "Meters"` | the Play tab's name, also in the last step. Its id and address stay `play` |
| O6 | `link.line()`, `lineWire(line, mine)` | `link.stream()` with the way back: `receive(ms)` gives `{ at, m }`, `at` being the time that the browser says it came, `drain()`, `lost()`, `close()`. `lineWire` (`install/wire`) makes it the Wire that `sendBlocks` takes |
| O7 | `override get newest(): boolean \| null` in the page's `UnitModel` | for a device whose older builds of ours answer too: whether it is the very build that this page installs; null: not known yet. Without it any build of ours gets the last step's "✓ Connected". Then an older one is "not the build that this page installs", and is no proof that an install to a silent unit, or with O2, took (with `answersWhenWhole` any answer still ends one that broke off). A unit whose stored firmware isn't whole belongs in `ours` as null, not here: for any other answer the steps may have it switched off. A view of the page's own: `installer.proof(m.ours, m.newest)` |
| O8 | `Route.ranOther(unit, way)`, with O2 | asked once everything was sent: true only if the route itself heard, just before it sent, that something else ran than what this way sends; on the way back only ours or the update mode, never another version of the maker's, whose answer looks the same. The answer of the firmware that was sent is then proof that the unit was off and on, and its owner isn't asked. Left out, or not sure: the owner is asked, as before |
| O9 | `Route.findTitle`, `Route.backLabel` | the title of the step that finds the unit, and the button that leads back to it after a break. With `findTitle` alone the button is `Back to "..."` |

| ID | Left, or found on the way |
|---|---|
| L1 | The SR-18 panel at 390 px wide: the whole panel scales down, so the number keys are about 9 px high. The librarian draws the groups apart and taller there; the kit's `Panel` can't yet |
| L2 | A late *ping* reply can be taken for the next ping's (the monitor's replies carry no sequence number); after it a request's own match still refuses it |
| L3 | `sendTimed` waits between messages by the kit's timers; it doesn't hand the browser messages ahead of time, as the SR-18 librarian does. For HID: `openHid` (`install/wire`) and `sendBlocks` |
| L4 | The HD44780 character font of Wokwi Elements (MIT) is the one to take if a device's screen is that kind (plan PA5) |

| ID | Known traps |
|---|---|
| T1 | The time-out is 300 ms unless given. A DIN cable needs far more: count the bytes both ways. A call that takes long passes its own (`x(message, match, ms)`) |
| T2 | An SVG element in Preact: `tabindex` in lower case, or the control can't be reached by keyboard. `Panel` does (a test checks it); a page's own drawing must too. HTML elements take `tabIndex` |
| T3 | `src/core` and `src/view` must name no device; `tests/core.test.ts` checks it |
| T4 | The simulator drops a command that arrives while one waits, as the AVE-100 does; `{ queue: n }` gives it an input buffer, as the SR-18 demo has (a poke and a call sent at once both arrive) |
| T5 | Without `worker-src 'self'` in the policy the timer worker is refused, with no more than a line in the console |
| T6 | `aria-pressed` only for keys that can be held: a momentary key or pad says "lit" in its label, never "pressed" |
| T7 | npm writes the kit as `git+ssh` into `package.json` and `package-lock.json`, whatever was typed. Change both to `git+https` before a push, or nobody without a key of ours can build the page. `grep -n git+ssh package.json package-lock.json` must find nothing |
| T8 | `app/Steps` gives each step's `<li>` the id `step-ID` (and uses `step`, `back`, `next`, `missing`). A page's own part with such an id is found second, or never: don't use them. Nor `tab-...`, `view`, `strip`, `status`, `send`. The shared CSS has plain class names, and a part of the page's own that bears one gets its look: `steps`, `card`, `row`, `end`, `check`, `opt`, `log`, `strip`, `page`, `panel`, `three`, `demo`, `notice`, `warn`, `pick`, `reading`, `scroll` and more (`style/base.css`, `style/panel.css`) |
| T9 | `drag` needs `touch-action: none` on the element, and inside an SVG on the `<svg>` itself: else a finger scrolls the page |
| T10 | A list of ports that the owner changed holds the new name also when the choice was refused. `PortPicker` puts it back; a page's own list must be drawn again (`ports.refused`) |
| T11 | `Link`'s `leave` and `last` must send at once, in messages that need no answer: what waits in the session's queue goes to the next port, or nowhere |
| T12 | A page tested against a kit that is a link in `node_modules`: `tsc --preserveSymlinks`, or its types come twice. The template's `tsconfig.json` has it already |
| T13 | The walk (`src/testing/checklist.py`) finds its way by the ids of the kit's own views (`card-demo`, `status`, `tab-ID`, `strip`, `next`, `send`, `fw-failed`, `fw-again`, `trouble`, `take-over`, `log-copy`). A view of the page's own keeps them |
| T14 | npm must not find a sum (`integrity`) of another commit beside the kit in `package-lock.json`. `fleet --pin` takes it out: the commit itself says what it is |
| T15 | In a step, promise to put something back (`c.undo`) BEFORE the first message that makes it necessary: a lost answer doesn't mean a lost request. Promises are kept in the order they were made: first what would be lost for good (the unit's memory), then the chip's own sound. A promise that later steps no longer need is taken back by calling what `undo` returned, or a fault in a last, harmless step takes the program out again |
| T16 | The loader can't know that a unit was switched off or that the port went: call `forget()`, and `know(...)` where the unit itself says what it plays, also while a job runs: it counts more than the `leaves` of the step under way. Make a new one with each session. A job that may go on after the port came back needs `session.job(why, fn, { goesOn: true })` in the loader's `job` (S3) |
| T17 | `CodeDevice.set` is called for every step of a hand on a slider. Send only the newest value: `session.run(fn, { key, control: true })`, or a `Pacer` |
| T18 | A program file comes from a stranger. Its texts are only ever text (JSX does that; `innerHTML` never), and `load` must use the `id` that it is given: the page names the owner's files itself |
| T19 | A chip's assembler belongs in the page only when a file needs it: `await import("jtx-panel-kit/chips/tms57002/chip")` inside `files.read`. The page's own `soundcode/program` doesn't bring it in |
| T20 | `chips/*/THIRD-PARTY.md` (the TMS57002's instruction table is MAME's, BSD-3-Clause) goes into the built page's `THIRD-PARTY.txt` by itself, wherever the kit's `panel()` builds it. A chip used only in a Web Worker isn't seen: add its notice to the page's own file |
| T21 | An answer is no proof that an install took: the original firmware may answer too, and a unit that runs from its memory goes on answering as the old one until it is switched off and on. Say which one answers (O1), and in `took` have it switched off and on first. Sent over the same firmware, only its owner can say that it was (O2). A unit that falls silent, or whose port goes, may only have lost its cable, so that isn't taken for it |
| T22 | `powerCycle: false` only says that no power cycle is needed before the next try. It doesn't keep the page from texts that have the unit switched off: that is O2. `keepOnFrom` is for another unit, one that may still be writing by itself: its owner must say how that ended |
| T23 | With O2 the device's own words count too. `find`, `risks`, `broken`, `sending.none` and `Route.again` are read while the unit must stay on: none of them may have it switched off. `troubles`, `causes` and `help.nothing` are kept back then; `took`, `tookBack` and `sending.done` are only seen once everything is written. A view or a notice of the page's own asks `m.link.powerOn`. So must a page with two routes: `app/Firmware` hides its table of troubles then and says why, but the steps of the other route are not changed |
| T24 | A message handed to the browser isn't on the cable yet: over DIN 0.32 ms a byte. With `lineWire` the time an answer may take (`blockMs`, `startMs`) must hold the block's own time too, and a unit with a small buffer needs a sender of the page's own that waits between the messages of a block |
| T25 | An "OK" may be late, or false (a unit that says yes to a block it missed). `receive` gives the time it came by the browser's word (`event.timeStamp`), also if the page was busy; only where the browser gives none that can be right is it the time of reading. And `drain()` before the last message of a block throws away what was there already. The kit can't know what the unit's yes is worth. A sender that measures it, and its test on a busy page (`FakeMidi`'s `feed(data, at)` gives a message the browser's time): `sendToHasty`, `HastyUnit` in `tests/routes.ts` |
| T26 | A `soft` request without an answer (N6) makes the session doubtful: the next job begins with a ping, also if the page sent one of its own after the miss, "ready" is told again, and so is `heard` (S5), though the same unit was there all along. So don't clear there what the page knew: only where the answer is another than before, or null. A page that asks a question which the original firmware doesn't answer meets this each time |
| T27 | Every block confirmed doesn't mean that the firmware is right. Where the plan's `finish` says why not, or a sender of the page's own reads back and finds it wrong, the outcome has `unsound: true`, and the failed step says that what is in the unit can't be trusted. A sender of your own must set it itself; whatever its `confirmed` says, the bar is then full, since everything went in. While it reads back, `confirmed` stays the number of blocks: with less, a cable that comes out then is told as a stop part-way. A `finish` that throws (the cable came out) only says that the end broke off |
