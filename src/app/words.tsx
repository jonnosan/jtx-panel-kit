/** Every text that names the device, in one place (a page's words.tsx). What is the same on every page is the kit's: app/panel, app/Help and app/Firmware
 *  put these between their own sentences. Short, plain English, for a player who has never seen the page. */
import type { ComponentChildren } from "preact";
import type { Claim, Claims } from "../core/claims.js";

type Text = ComponentChildren;
export interface PanelWords {
  /** the page's name, at the top of it */
  name: string;
  /** the unit's, as its owner says it: "my Example Box" */
  device: string;
  maker: string;
  /** how it is connected: the unit's own USB socket, or a MIDI interface with two cables */
  by: "usb" | "din";
  /** the original firmware answers this page too: it connects to either, and no text takes a unit that says nothing for one with its original firmware. The
   *  model must then say which one answers (`UnitModel.ours`) */
  originalAnswers?: boolean;
  /** the name of the Play tab; left out: "Play". Its id, and so its address, stays `play` */
  play?: string;
  start: {
    /** one line on what this makes of the device */
    lead: Text;
    text: Text;
    /** a photo or drawing of our own; left out: the drawn panel */
    picture?: Text;
    /** what the demo unit is, and does or doesn't do */
    demo: Text;
    mine: Text;
    /** what an owner of a stock unit finds behind the button */
    stock?: Text;
  };
  /** the button that ends every note and key the page holds; left out: "Let go". "Notes off" where there are only notes */
  letGo?: string;
  /** what the regular reading reads, for the log: "the display and the lights" */
  reads: string;
  /** the likely causes of no answer that are this device's own, most likely first. The kit adds: original firmware, wrong port, cable, another program */
  causes?: readonly Text[];
  help: {
    /** which cable from where to where, and what must be switched on */
    cables: Text;
    /** the first three things to do */
    first: readonly Text[];
    /** beside "drag a knob" and so on */
    controls?: readonly Text[];
    /** what differs from the maker's firmware, in a player's words */
    differs: readonly Text[];
    /** a MIDI chart, or whatever else belongs to the device */
    chart?: Text;
    /** what page and firmware can't do, and what the page can't know */
    limits: readonly Text[];
    /** beside `causes`: no sound, a control that does nothing */
    nothing?: readonly Text[];
    /** the maker's manual, our notes. The sources of firmware and page are the kit's */
    more?: readonly Text[];
    /** every project and person this rests on, linked, with its licence. Preact and the kit are the kit's */
    credits?: readonly Text[];
    /** whose names are used: "Example Box is a name of Example Instruments." */
    marks: Text;
    /** what else the page keeps in the browser, or uses a file or microphone for */
    privacy?: readonly Text[];
  };
}
/** The words of the Firmware tab (app/Firmware), for a page that puts firmware on by itself (install/installer). */
export interface InstallWords {
  /** what it goes over, what changes, what is lost */
  on: Text;
  off: Text;
  /** Is this for me, either way: models and versions it is for and not for, how to read the version on the unit, what is needed, how long it takes */
  who: Text;
  /** list items: what can go wrong, and what undoes it */
  risks: readonly Text[];
  /** the owner's own data: how to save it, or that it can't be and what to write down */
  own: Text;
  ownTick: string;
  file: {
    /** the maker's own download, and how to get to the file inside it, for Windows and Mac */
    get: Text;
    /** "EXAMPLE.BIN", and for the browser's list ".bin" */
    name: string;
    accept: string;
  };
  /** list items: cable, which keys to hold, what the unit then shows, what to choose in the browser's list */
  find: readonly Text[];
  sending: {
    /** before it begins: how long, what the unit shows */
    none: Text;
    /** while it runs; n: blocks the unit has confirmed */
    running(n: number, of: number): string;
    /** what the unit does by itself after the last block */
    done: Text;
    /** what stopping now would leave. Left out: it can't be stopped */
    stopMeans?(confirmed: number): string;
    /** when nothing has moved for two minutes: what the unit shows if it still works, and what if not. Left out: leave it on, wait ten minutes, then
     *  load the page again */
    stuck?: Text;
    /** the line above the button, on what must not be touched and until when. Left out: "Don't touch the cable or the power until the unit has started again",
     *  or with `Route.stayOn`: until the page says that everything is written */
    hands?: Text;
    /** with `Route.stayOn`, beside an install that broke off: what to do if the unit was switched off all the same, and doesn't start */
    offAnyway?: Text;
    /** for a unit whose power must stay on after some failures (`keepOnFrom`): what to wait and look for */
    held?: { why: Text; well: string; else: string };
  };
  /** list items for an install that broke off after the unit had changed: what the owner sees, and does before the unit is looked for again */
  broken?: readonly Text[];
  /** what the unit itself must show when it took: list items. One that had our firmware before answers even if this install never went in */
  took: readonly Text[];
  /** the same after going back */
  tookBack: Text;
  /** straight to a first sound or light, volume down */
  first: Text;
  /** what you see, what to try: every failure met on our own unit */
  troubles: readonly (readonly [see: Text, attempt: Text])[];
}
/** The parts that the kit's own views label. A device adds its own. */
export type PanelClaims = Claims & Readonly<Record<"connect" | "panel", Claim>>;
export type InstallClaims = Claims & Readonly<Record<"install" | "back" | "recovery", Claim>>;
