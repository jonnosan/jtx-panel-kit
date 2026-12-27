/** The browser's small storage, which may be switched off, full, or hold something strange. Nothing here throws. Whatever a page
 *  keeps must be named in its Privacy section. */
const store = () => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null; // switched off in the browser
  }
};
export function kept(key: string): string | null {
  try {
    return store()?.getItem(key) ?? null;
  } catch {
    return null;
  }
}
/** Returns whether it is kept now. `null` forgets it. */
export function keep(key: string, value: string | null): boolean {
  try {
    const s = store();
    if (!s) return false;
    if (value === null) s.removeItem(key);
    else s.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}
