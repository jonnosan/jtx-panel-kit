import { useLayoutEffect, useReducer } from "preact/hooks";

/** Draw again whenever the page's model says so. It listens before the browser paints, and draws once more right after it began: what
 *  changed between the first drawing and the listening (an address that names a tab, what another tab left) is shown too. `subscribe`
 *  must stay the same function, or be named in `on`. */
export function useLive(subscribe: (again: () => void) => () => void, on: readonly unknown[] = []) {
  const [, again] = useReducer((n: number) => n + 1, 0);
  useLayoutEffect(() => {
    const stop = subscribe(() => again(undefined));
    again(undefined);
    return stop;
  }, on as unknown[]);
}
