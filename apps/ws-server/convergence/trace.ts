// Everything that happened in one run, with timestamps relative to its start. Written to a
// temp folder when a seed fails.

export type TraceEvent = {
  /** ms since the run started. */
  t: number;
  kind: string;
  client?: number;
  data?: unknown;
};

const MAX_EVENTS = 100_000;

export function createTrace() {
  const start = Date.now();
  const events: TraceEvent[] = [];
  let dropped = 0;
  let enabled = true;
  return {
    start,
    now: () => Date.now() - start,
    /** Off: nothing is recorded (memory measurements of long runs). */
    setEnabled(value: boolean) {
      enabled = value;
    },
    add(kind: string, client?: number, data?: unknown) {
      if (!enabled) return;
      if (events.length >= MAX_EVENTS) {
        dropped++;
        return;
      }
      events.push({ t: Date.now() - start, kind, client, data });
    },
    events,
    dropped: () => dropped,
  };
}

export type Trace = ReturnType<typeof createTrace>;
