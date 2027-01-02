/**
 * Saves a value that changes faster than it can be stored, such as a list being reordered by quick clicks.
 *
 * One save runs at a time, in the order asked. While one runs, only the newest value waits: each save sends the
 * whole value, so the ones in between can be skipped. Because saves never overlap, what is stored is always the
 * last value that saved successfully (`confirmed`). When nothing is left to save, `settled` says whether the
 * newest value was stored and gives `confirmed`, so a screen can go back to exactly what is stored.
 */
export interface LatestSaver<T> {
  save(value: T): void;
  /** Whether a save is running or waiting. */
  busy(): boolean;
}

export function latestSaver<T>(
  initial: T,
  send: (value: T) => Promise<boolean>,
  settled: (result: { ok: boolean; confirmed: T }) => void,
): LatestSaver<T> {
  let confirmed = initial;
  let waiting: { value: T } | null = null;
  let running = false;

  async function drain(): Promise<void> {
    running = true;
    let ok = true;
    while (waiting !== null) {
      const { value } = waiting;
      waiting = null;
      ok = await send(value).catch(() => false);
      if (ok) confirmed = value;
    }
    running = false;
    settled({ ok, confirmed });
  }

  return {
    save(value) {
      waiting = { value };
      if (!running) void drain();
    },
    busy: () => running || waiting !== null,
  };
}
