# The firmware's source

What belongs here, for every version the page offers: the source of **our** code, the script that makes the firmware from the maker's file, and what it
changes. The page's footer, its Firmware tab and Help link to this folder.

**Never the maker's bytes**: no firmware file of theirs, no dump of a unit, no finished image of ours (it contains theirs). `.gitignore` keeps the usual
endings out. The owner brings the maker's file, and `src/recipe.json` holds only our bytes and the SHA-256 of both.

| File | What |
|---|---|
| `patch.json` | the changes and the build number. The Example Box is an invention, and so is this; a real device has its C or assembler source here |
| `build.mjs` | makes our firmware and the recipe: `node firmware/build.mjs EXAMPLE.BIN OURS.BIN src/recipe.json` |

The recipe maker (`jtx-panel-kit/build/recipe.mjs`) also works alone on two finished files, and stops if a longer piece of "ours" is the maker's from
another place.

After a new build: raise the build number here and in `src/device.ts` (`BUILDS`). A test holds the two together, so that the page can't be published
without knowing the firmware that it installs.
