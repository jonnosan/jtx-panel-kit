# Example Box panel

Firmware for the **Example Box**, and its front panel as a web page: <https://example-panel.jamtronix.com>. The page has a demo unit, so it can be tried
without one.

An independent project, not made, supported or endorsed by Example Instruments.

> **Not tried on a real unit yet.** Installing a firmware can leave a unit unusable. At your own risk.

## What it adds

- The unit's display, lamps and knobs in the browser, live, and its keys worked from there.

How to put it on and take it off: the page's Firmware tab, step by step, or [INSTALL.md](INSTALL.md).

## MIDI chart

Channel 1.

| CC | Control | Values |
|---|---|---|
| 20 | TONE | 0 to 127 |
| 21 | DRIVE | 0 to 127 |
| 22 | ECHO | 0 to 127 |
| 23 | LEVEL | 0 to 127 |

## In this repository

| Folder | What |
|---|---|
| `src/` | the page. What is this device's own: `panel.json` (the drawing), `device.ts` (messages), `demo.ts` (the pretend unit), `claims.ts` (what was tried), `words.tsx` (every text that names the device), `install.ts` (how firmware gets in), `model.ts` and `views/` (what the page adds) |
| `firmware/` | the source of our firmware and what makes it: [firmware/README.md](firmware/README.md) |
| `checklist.json` | what the walk through the page must know, and which rows of the list this page is excused from, with reasons |
| (dependency) | [jtx-panel-kit](https://github.com/jonnosan/jtx-panel-kit) at a fixed commit (`package.json`): MIDI, the senders, the steps, the look |

    npm ci
    npm run dev                      # the page, at http://localhost:5173
    npm run typecheck && npm test
    npm run recipe                   # after a change in firmware/: makes src/recipe.json
    npm run walk                     # builds the page and goes through all of it in Chrome (needs uv, https://docs.astral.sh/uv/)

It is published from `main` by `.github/workflows/pages.yml`; a branch `next`, if there is one, is at `/next/`.

## What was tried on a real unit

| Part | On a real unit | How |
|---|---|---|
| Connecting, a second tab, the cable pulled | no | On the demo unit only |
| The panel: keys and knobs from the page, display and lamps back | no | On the demo unit only |
| Notes from the page's keyboard | no | On the demo unit only |
| Putting our firmware on | no | On the demo unit only |
| Going back to the original firmware | no | On the demo unit only |
| Installing again after one that was cut off | no | On the demo unit only |
| Firefox | no | Not tried |

MIT licence; [third-party notices](THIRD-PARTY.md).
