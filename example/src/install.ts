/** DEVICE FILE: how firmware gets into the unit. The steps on the page, the sender, stopping, what a broken install leaves behind and the other tabs are
 *  the kit's (install/installer); this says what is sent, and what the answers mean.
 *
 *  Here is the common case: the owner brings the maker's file, ours is made from it by a recipe that holds only our bytes, and the unit's update mode
 *  takes it over USB in blocks, each of which it answers. Another unit has another way in:
 *
 *  | The unit | Take |
 *  |---|---|
 *  | answers every block over USB HID | `openHid` and `hidWire` in place of `openUsb` (the AVE-100's page: ave100-midiplusplus, src/firmware/loader.ts) |
 *  | takes SysEx and says nothing | `sendTimed` with a `TimedPlan`; `midi: true` and `open: async () => link.stream()`, so the page keeps its connection and sends nothing else on it; `silent: true`; no `whenGone`; the wait after the last message until it has surely written. A whole one: tests/routes.ts in the kit. (astatdsp does it by itself) |
 *  | takes SysEx while it runs, and answers every block | `midi: true`, `open: async () => { const l = link.line(); return l && lineWire(l, isAnswer); }` and `sendBlocks`; `stayOn: true` if it must stay on after a break. A whole one: `runningRoute` in the kit's tests/routes.ts |
 *  | an STM32 in its own update mode | `install/dfu` (jtx-disk0rd, src/install/kordbot.ts) |
 *  | reads a file from its card | `install/cardfolder`: `open` asks for the folder, `send` puts the file there (pyram0d, src/firmware/) |
 *  | has its firmware in a chip that is changed by hand | nothing is sent: a view of the page's own over `Walk` and `app/Steps`, with the finished file to save (dstatdsp, src/installing.ts and src/views/Firmware.tsx) |
 *
 *  A unit that rewrites its own update mode at the end, or writes everything only then: `keepOnFrom`, here and in the plan, and `sending.held` in words.tsx.
 *  `whenGone` alone doesn't count as switched off (`goneIsOff`). Nothing on a card or a chip needs the unit switched off after a break: `powerCycle: false`.
 *
 *  What is sent here gets a review of its own before it meets a real unit, and its label stays "untested" until it has. */
import { sha256 } from "jtx-panel-kit/files/bytes";
import { type Image, Installer, type Images, type Route, type Way } from "jtx-panel-kit/install/installer";
import { build, type Recipe } from "jtx-panel-kit/install/recipe";
import { type BlockPlan, sendBlocks } from "jtx-panel-kit/install/send";
import { openUsb, tapWire, usbOf, type UsbUnit, type Wire } from "jtx-panel-kit/install/wire";
import type { Log, Meaning } from "jtx-panel-kit/core/log";
import type { Direction } from "jtx-panel-kit/core/port";
import { DemoUpdate } from "./demo.js";
import { BLOCK, DEVICE_ID, sumOf } from "./device.js";
import { pretendFile, STOCK } from "./pretend.js";
import recipeJson from "./recipe.json";

/** Made by firmware/build.mjs. Only our bytes are in it. */
export const RECIPE: Recipe = recipeJson;
/** The unit in update mode as USB shows it. 0 matches no device: it is there until the real numbers are, and `npm run walk` says so (C25). */
export const USB: UsbUnit = {
  vendorId: 0, productId: 0, interface: 0, endpoint: 1, packet: 64, sendMs: 5000,
  words: { other: "That is another device. Look for the one called Example Box Update.", taken: "The unit is there, but another program has it. Close the maker's updater and any other copy of this page." },
};
/** The two sizes, here and nowhere else: the maker's (pretend.ts), and ours, which is the maker's too when the recipe names none (changed in place). */
const bytesOf = (way: Way) => (way === "on" ? (RECIPE.length ?? STOCK) : STOCK);

const who = async (w: Wire) => {
  await w.send(Uint8Array.of(1));
  const a = await w.receive(2000);
  if (!a) return "The unit doesn't answer.";
  return a[0] === 0x81 && a[1] === DEVICE_ID[0] && a[2] === DEVICE_ID[1] ? null : "This is not an Example Box.";
};
/** What goes out, in order. `allowed` is the one image that may be sent. */
export const planFor = (length: number, allowed: string): BlockPlan => ({
  allowed: [allowed],
  ready: who,
  start: Uint8Array.of(2, (length / BLOCK) & 255, (length / BLOCK) >> 8), startMs: 10_000,
  // the start only opens the door: the unit erases as the first block arrives. Where the start itself erases, say `startWrites: true`
  firstWritten: 0,
  blocks: length / BLOCK,
  block: (image, n) => {
    const d = image.subarray(n * BLOCK, (n + 1) * BLOCK);
    return [Uint8Array.of(3, n & 255, n >> 8, ...d, sumOf(d))];
  },
  blockMs: () => 3000, pauseMs: 0,
  refusal: (a, to) => {
    const good = to === "start" ? a[0] === 0x82 && a[1] === 1 : a[0] === 0x83 && ((a[1] ?? 0) | ((a[2] ?? 0) << 8)) === to && a[3] === 1;
    return good ? null : "The unit said no.";
  },
  silent: "The unit stopped answering.",
  finish: async (w) => {
    await w.send(Uint8Array.of(4));
    const a = await w.receive(5000);
    return a?.[0] === 0x84 && a[1] === 1 ? null : "The unit took every block, but not the end.";
  },
});
/** Both images from the maker's file. What must stay the maker's (its update mode, the way back) is listed in `keep`. */
async function imagesOf(maker: Uint8Array): Promise<Images> {
  if (maker.length !== STOCK || (await sha256(maker)) !== RECIPE.stock) throw new Error("This is not the Example Box 1.0 file (EXAMPLE.BIN). Nothing was done with it.");
  return { on: { bytes: await build(maker, RECIPE, { length: STOCK, keep: [[0, 1024]] }), sum: RECIPE.result }, off: { bytes: maker, sum: RECIPE.stock } };
}

/** For the pretend unit: noise of our own in the two sizes. It would take anything, and nothing of a maker's may be here. */
async function pretendImages(): Promise<Images> {
  const image = async (bytes: Uint8Array<ArrayBuffer>): Promise<Image> => ({ bytes, sum: await sha256(bytes) });
  return { on: await image(pretendFile(bytesOf("on"), 8)), off: await image(pretendFile(bytesOf("off"))) };
}

export const route = (see: (dir: Direction, m: Uint8Array) => void, paceMs?: number): Route<Wire> => ({
  name: "example-panel",
  blocks: (way) => bytesOf(way) / BLOCK,
  firstWritten: 0,
  mostBytes: 1 << 20,
  images: imagesOf,
  pretendImages,
  cant: () => (usbOf() ? null : "This browser can't write to an Example Box: that takes Chrome or Edge on a computer."),
  open: async (gone) => {
    const usb = usbOf(), w = usb && (await openUsb(usb, USB, gone));
    return w && tapWire(w, see);
  },
  pretend: (way, pull) => tapWire(new DemoUpdate(pull ? { goneAt: Math.floor(bytesOf(way) / BLOCK / 2) } : {}, paceMs), see),
  greet: who,
  send: (w, image, watch) => sendBlocks(w, image.bytes, planFor(image.bytes.length, image.sum), watch),
  close: (w) => w.close(),
  // An Example Box has a power supply of its own, so a cable that comes out doesn't switch it off, and its owner is asked. One that lives on the cable's
  // power says `goneIsOff: true` here
  whenGone: (told) => {
    const usb = usbOf() as unknown as EventTarget | null;
    usb?.addEventListener?.("disconnect", (e) => {
      const d = (e as unknown as { device?: { vendorId?: number; productId?: number } }).device;
      if (d?.vendorId === USB.vendorId && d.productId === USB.productId) told();
    });
  },
  again: "Switch it off, hold MODE and PLAY, and switch it on.",
});
/** The blocks in the log's words: sizes and progress, never contents. */
export const describeUpdate = (dir: Direction, m: Uint8Array): Meaning => {
  if (m[0] === 3 || m[0] === 0x83) return { text: dir === "out" ? "a block" : "taken", group: "firmware blocks and their answers", hidden: 3 };
  return { text: dir === "in" ? "the update mode answers" : ({ 1: "update mode: who is there?", 2: "begin the update", 4: "end the update" }[m[0] ?? 0] ?? "unknown") };
};
export const makeInstaller = (log: Log) => new Installer(route((dir, m) => log.add(dir, m, describeUpdate(dir, m))));
