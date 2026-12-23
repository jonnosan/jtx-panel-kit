/** The timer worker (see timer.ts): `{id, ms}` starts a timer that posts `id` back when it is due, `{id}` alone cancels it. */
const timers = new Map<number, ReturnType<typeof setTimeout>>();
self.onmessage = (ev: MessageEvent<{ id: number; ms?: number }>) => {
  const { id, ms } = ev.data;
  if (ms === undefined) {
    clearTimeout(timers.get(id));
    timers.delete(id);
    return;
  }
  timers.set(id, setTimeout(() => (timers.delete(id), (self as unknown as Worker).postMessage(id)), ms));
};
