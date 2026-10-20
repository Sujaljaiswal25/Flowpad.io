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
  return {
    start,
    now: () => Date.now() - start,
    add(kind: string, client?: number, data?: unknown) {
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
