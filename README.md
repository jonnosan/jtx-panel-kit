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

Mock-up: no real MIDI port yet. Nothing here has been tried on a unit.
