/** The page. The frame, the installer's steps, the log and Help are the kit's (app/panel); this hands it what is the device's.
 *
 *  A tab of your own: `tabs: [{ id: "sounds", name: "Sounds", View: Sounds }]`. In it, keep off the names that the kit uses. Ids: none that begins with
 *  `step-` or `tab-`, nor `step`, `next`, `back`, `send`, `missing`, `view`, `strip`, `status`. Classes, unless you want the look they have: `steps`, `card`,
 *  `row`, `end`, `check`, `opt`, `log`, `strip`, `page`, `panel`, `three`, `demo` (all of them: style/base.css). A row of step buttons, say, is class
 *  `pulses` with the ids `pulse-1` and up.
 *
 *  A firmware that goes in another way: `Firmware: YourView` in place of `install`. */
import { startPanel } from "jtx-panel-kit/app/panel";
import { CLAIMS } from "./claims.js";
import { makeInstaller } from "./install.js";
import { Model } from "./model.js";
import { AtTheUnit, Front, Under } from "./views/Front.js";
import { Play } from "./views/Play.js";
import { INSTALL, WORDS } from "./words.js";

declare const __BUILD__: string;
const model = new Model();
startPanel({
  model, words: WORDS, claims: CLAIMS, repo: "jonnosan/example-panel", wiki: "example-box", build: __BUILD__,
  Front, Under, Play, AtTheUnit,
  brief: (m) => m.face?.text.slice(0, 16).trim() ?? "",
  install: { installer: makeInstaller(model.log), words: INSTALL, claims: CLAIMS },
});
