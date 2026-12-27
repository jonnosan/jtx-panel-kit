type Bytes = Uint8Array | readonly Uint8Array<ArrayBuffer>[];
const blob = (bytes: Bytes) => new Blob(bytes instanceof Uint8Array ? [new Uint8Array(bytes)] : [...bytes], { type: "application/octet-stream" });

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
 *  visitor changed their mind. */
export type Given = "saved" | "given" | "no";
export type Keep = (name: string, bytes: Uint8Array) => Promise<Given>;
type SavePicker = (o: { suggestedName: string }) => Promise<{ createWritable(): Promise<{ write(d: Blob): Promise<void>; close(): Promise<void> }> }>;
/** For a file that matters. Call it straight from a click: the browser asks for a place only then. */
export const keepFile: Keep = async (name, bytes) => {
  const pick = (window as unknown as { showSaveFilePicker?: SavePicker }).showSaveFilePicker;
  if (pick) {
    try {
      const w = await (await pick.call(window, { suggestedName: name })).createWritable();
      await w.write(blob(bytes));
      await w.close();
      return "saved";
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") return "no";
    }
  }
  saveFile(name, bytes);
  return "given";
};
