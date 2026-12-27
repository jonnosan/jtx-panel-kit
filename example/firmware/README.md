# The firmware's source

What belongs here, for every version the page offers: the source of **our** code, the script that makes the firmware from the maker's file, and what it
changes. The page's footer, its Firmware tab and Help link to this folder.

**Never the maker's bytes**: no firmware file of theirs, no dump of a unit, no finished image of ours (it contains theirs). `.gitignore` keeps the usual
endings out. The owner brings the maker's file, and `src/recipe.json` holds only our bytes and the SHA-256 of both.

| File | What |
|---|---|
| `patch.json` | the build number, and what is changed: bytes in place, and how many of ours are added behind the maker's end (0: none, the file keeps its size). Where there is C or assembler source, it stands here beside it |
| `build.mjs` | makes our firmware and the recipe: see below |

    npm run recipe                              # src/recipe.json from a pretend file of our own (src/pretend.ts): what a new page begins with
    npm run recipe -- MAKERS.BIN OURS.BIN       # from the maker's own file; ours is written too, to try it on a unit

Run it after every change here. The size of the maker's file stands in `src/pretend.ts` (`STOCK`), and only there. Once the recipe is made from the maker's
own file, `npm test` can check it only for somebody who has that file, `MAKERS_FILE=makers/MAKERS.BIN npm test`, and says that it left those tests out for
everybody else. The folder `makers/` is never committed.

The recipe maker (`jtx-panel-kit/build/recipe.mjs`) also works alone on two finished files, and stops if a longer piece of "ours" is the maker's from
another place.

After a new build: raise the build number here and in `src/device.ts` (`BUILDS`). A test holds the two together, so that the page can't be published
without knowing the firmware that it installs.
