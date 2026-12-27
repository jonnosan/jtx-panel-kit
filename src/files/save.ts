type Bytes = Uint8Array | string | readonly Uint8Array<ArrayBuffer>[];
const blob = (bytes: Bytes) => new Blob(typeof bytes === "string" ? [bytes] : bytes instanceof Uint8Array ? [new Uint8Array(bytes)] : [...bytes], { type: "application/octet-stream" });

/** Gives the visitor a file. Nothing leaves the computer. Whether the browser kept it can't be known: a download may be blocked or cancelled. */
export function saveFile(name: string, bytes: Bytes) {
  const url = URL.createObjectURL(blob(bytes));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** "saved": written where the visitor chose, and closed. "given": handed to the browser as a download, and nobody here knows more. "no": the
 *  visitor changed their mind. "failed": the place they chose didn't take it, and what lies there may be empty or cut short: say so. */
export type Given = "saved" | "given" | "no" | "failed";
export type Keep = (name: string, bytes: Uint8Array) => Promise<Given>;
type Writable = { write(d: Blob): Promise<void>; close(): Promise<void>; abort?(): Promise<void> };
type SavePicker = (o: { suggestedName: string }) => Promise<{ createWritable(): Promise<Writable> }>;
/** For a file that matters. Call it straight from a click: the browser asks for a place only then. */
export const keepFile: Keep = async (name, bytes) => {
  const d = blob(bytes); // as it is now: the dialog may stay open for minutes
  const pick = (window as unknown as { showSaveFilePicker?: SavePicker }).showSaveFilePicker;
  if (!pick) return saveFile(name, bytes), "given";
  let place;
  try {
    place = await pick.call(window, { suggestedName: name });
  } catch (e) {
    if (e instanceof Error && e.name === "AbortError") return "no";
    return saveFile(name, bytes), "given"; // it can't be asked for here
  }
  let w: Writable | null = null;
  try {
    w = await place.createWritable();
    await w.write(d);
    await w.close();
    return "saved";
  } catch {
    await w?.abort?.().catch(() => undefined);
    return "failed";
  }
};
