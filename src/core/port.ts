/** One whole MIDI message out, one whole message in. The real Web MIDI port, a simulated unit and a test script all fit. */
export interface Port {
  readonly name: string;
  send(message: Uint8Array): void;
  /** Returns a function that stops listening. */
  listen(fn: (message: Uint8Array) => void): () => void;
  close(): void;
}

export type Direction = "out" | "in";

/** A Port that lets a log see everything that passes, in both directions. */
export function tap(port: Port, see: (dir: Direction, message: Uint8Array) => void): Port {
  const stop = port.listen((m) => see("in", m));
  return {
    name: port.name,
    send(m) {
      see("out", m);
      port.send(m);
    },
    listen: (fn) => port.listen(fn),
    close() {
      stop();
      port.close();
    },
  };
}
