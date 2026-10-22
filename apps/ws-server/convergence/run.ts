// Convergence test for real-time sync (task 4.8). Not part of `pnpm test`.
//
//   pnpm test:convergence                       200 seeds, 4 clients
//   pnpm test:convergence --seed 17             one seed (reproduce)
//   pnpm test:convergence --seeds 10 --clients 6 --duration 2000 --concurrency 4
//   pnpm test:convergence --scenario storm      a task 4.7 scenario (scenarios.ts)
//   pnpm test:convergence --scenario fast       rejected, join-leave, sleep-wake (CI)
//   pnpm test:convergence --scenario all        every scenario, once
//   options: --start-seed N, --summary <file>, --no-repro, --trace-dir <dir>,
//            --debug-handles (where leaked timers and sockets were created),
//            --no-chaos (edits only: for minimising a reproduction)
//
// Each seed starts a real ws-server (in-memory store) and N clients running the REAL editor
// store and WsAdapter over real sockets, each behind a chaos proxy. See LLD 12.
import { createHook } from "node:async_hooks";
import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { Failure } from "./invariants.js";
import { runScenario, type RunMetrics, type RunResult, type Scenario } from "./scenario.js";
import { FAST_SCENARIOS, SCENARIOS } from "./scenarios.js";
import { createTrace, type Trace } from "./trace.js";

const SEED_TIMEOUT_MS = 60_000;
/** Scenarios run minutes of real time (storm, the long join/leave run). */
const SCENARIO_TIMEOUT_MS = 300_000;
const REPRO_RUNS = 5;

function arg(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : undefined;
}
const num = (name: string, fallback: number) => {
  const value = arg(name);
  if (value === undefined) return fallback;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) throw new Error(`--${name} must be a number`);
  return parsed;
};

const scenarioArg = arg("scenario");
const scenarioNames =
  scenarioArg === undefined
    ? []
    : scenarioArg === "fast"
      ? FAST_SCENARIOS
      : scenarioArg === "all"
        ? Object.keys(SCENARIOS)
        : scenarioArg.split(",");
for (const name of scenarioNames) {
  if (!SCENARIOS[name])
    throw new Error(`unknown scenario ${name}: ${Object.keys(SCENARIOS).join(", ")}`);
}
const single = arg("seed");
const startSeed = num("start-seed", 1);
const seedCount = single !== undefined ? 1 : num("seeds", scenarioNames.length > 0 ? 1 : 200);
const clients = num("clients", 4);
const durationMs = num("duration", 1500);
// Scenarios measure time and memory: one at a time.
const concurrency = single !== undefined || scenarioNames.length > 0 ? 1 : num("concurrency", 6);
const repro = !process.argv.includes("--no-repro") && scenarioNames.length === 0;
const noChaos = process.argv.includes("--no-chaos");
const traceDir = resolve(arg("trace-dir") ?? join(tmpdir(), "excalidraw-convergence"));
const summaryFile = resolve(arg("summary") ?? join(traceDir, "summary.json"));
/** --debug-handles: creation stacks of live async resources (timers, sockets). */
const liveResources = new Map<number, { type: string; stack: string }>();
if (process.argv.includes("--debug-handles")) {
  createHook({
    init(id, type) {
      if (type === "Timeout" || type === "TCPWRAP" || type === "TCPSERVERWRAP") {
        const stack = (new Error().stack ?? "").split("\n").slice(3, 9).join("\n");
        liveResources.set(id, { type, stack });
      }
    },
    destroy(id) {
      liveResources.delete(id);
    },
  }).enable();
}

const seedList =
  single !== undefined
    ? [Number(single)]
    : Array.from({ length: seedCount }, (_, i) => startSeed + i);
/** One job per seed (random runs), or per scenario and seed. */
type Job = { seed: number; scenario?: Scenario };
const jobs: Job[] =
  scenarioNames.length === 0
    ? seedList.map((seed) => ({ seed }))
    : scenarioNames.flatMap((name) =>
        seedList.map((seed) => ({ seed, scenario: SCENARIOS[name] })),
      );

function timeoutResult(seed: number, trace: Trace): RunResult {
  const failure: Failure = {
    invariant: "timeout",
    label: "SEED_TIMEOUT",
    rule: `harness (a seed must finish within ${SEED_TIMEOUT_MS / 1000} s)`,
    detail: null,
  };
  return {
    seed,
    ok: false,
    failures: [failure],
    metrics: {} as RunMetrics,
    thresholds: [],
    trace,
  };
}

async function runSeed(seed: number, scenario?: Scenario): Promise<RunResult> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const trace = createTrace();
  const timeout = new Promise<RunResult>((done) => {
    timer = setTimeout(
      () => done(timeoutResult(seed, trace)),
      scenario ? SCENARIO_TIMEOUT_MS : SEED_TIMEOUT_MS,
    );
  });
  try {
    return await Promise.race([
      runScenario({ seed, clients, durationMs, trace, noChaos, scenario }),
      timeout,
    ]);
  } catch (error) {
    return {
      ...timeoutResult(seed, trace),
      failures: [
        {
          invariant: "harness",
          label: "HARNESS_CRASH",
          rule: "harness",
          detail: error instanceof Error ? error.stack : String(error),
        },
      ],
    };
  } finally {
    clearTimeout(timer);
  }
}

const labels = (result: RunResult) => [...new Set(result.failures.map((f) => f.label))];

function writeTrace(result: RunResult): string {
  mkdirSync(traceDir, { recursive: true });
  const file = join(traceDir, `seed-${result.seed}-${Date.now()}.json`);
  writeFileSync(
    file,
    JSON.stringify(
      {
        seed: result.seed,
        clients,
        durationMs,
        failures: result.failures,
        metrics: result.metrics,
        droppedEvents: result.trace.dropped(),
        events: result.trace.events,
      },
      null,
      1,
    ),
  );
  return file;
}

/** Active handles and requests by type (sockets, servers, timers). */
function countResources(): Map<string, number> {
  const counts = new Map<string, number>();
  for (const name of process.getActiveResourcesInfo())
    counts.set(name, (counts.get(name) ?? 0) + 1);
  return counts;
}

type FailedSeed = {
  seed: number;
  labels: string[];
  failures: Failure[];
  reproduces: string;
  trace: string;
};

async function main() {
  const baseline = countResources();
  const started = Date.now();
  const results: RunResult[] = [];
  const failed: FailedSeed[] = [];
  let next = 0;

  const scenarioResults: {
    scenario: string;
    seed: number;
    ok: boolean;
    seconds: number;
    result: RunResult;
  }[] = [];
  const worker = async () => {
    while (next < jobs.length) {
      const { seed, scenario } = jobs[next++]!;
      const jobStarted = Date.now();
      const result = await runSeed(seed, scenario);
      results.push(result);
      const name = scenario ? `${scenario.name} seed ${seed}` : `seed ${seed}`;
      if (scenario) {
        const seconds = Math.round((Date.now() - jobStarted) / 100) / 10;
        scenarioResults.push({ scenario: scenario.name, seed, ok: result.ok, seconds, result });
        console.log(`${name}: ${result.ok ? "ok" : "FAIL"} (${seconds} s)`);
        for (const t of result.thresholds) {
          const actual = Number.isFinite(t.actual) ? Math.round(t.actual * 10) / 10 : "never";
          console.log(
            `  ${t.ok ? "pass" : "FAIL"} ${t.name}: ${actual} (limit ${t.limit} ${t.unit})`,
          );
        }
        const extra = result.metrics?.scenario ?? {};
        if (Object.keys(extra).length > 0) {
          console.log(
            `  ${Object.entries(extra)
              .map(([k, v]) => `${k} ${Math.round(v * 10) / 10}`)
              .join(", ")}`,
          );
        }
        if (result.metrics?.messages !== undefined) {
          console.log(
            `  messages ${result.metrics.messages}, ticket requests ${result.metrics.ticketRequests}, max sends per copy ${result.metrics.maxSendsPerCopy}, flushes ${result.metrics.flushes}`,
          );
        }
      }
      if (result.ok) {
        if (single !== undefined && !scenario) console.log(`seed ${seed}: ok`);
        continue;
      }
      const trace = writeTrace(result);
      console.log(`${name}: FAIL ${labels(result).join(", ")}`);
      console.log(`  trace: ${trace}`);
      failed.push({
        seed,
        labels: labels(result),
        failures: result.failures,
        reproduces: "",
        trace,
      });
    }
  };
  await Promise.all(Array.from({ length: concurrency }, worker));

  // Reproduce the first failing seed of each label, five times (sequentially: timing differs
  // between runs). With --seed, that seed. Re-running every seed of a known bug that fails
  // most seeds would take minutes and say nothing new.
  if (repro) {
    const seen = new Set<string>();
    for (const entry of [...failed].sort((a, b) => a.seed - b.seed)) {
      const fresh = entry.labels.filter((label) => !seen.has(label));
      if (fresh.length === 0) {
        entry.reproduces = "not re-run";
        continue;
      }
      for (const label of fresh) seen.add(label);
      let hits = 0;
      for (let i = 0; i < REPRO_RUNS; i++) {
        const again = await runSeed(entry.seed);
        if (again.failures.some((f) => f.label === fresh[0])) hits++;
      }
      entry.reproduces = `${hits}/${REPRO_RUNS}`;
    }
  }

  // ---- summary ----
  const ok = results.filter((r) => r.ok).length;
  const metrics = results.map((r) => r.metrics).filter((m) => m && m.messages !== undefined);
  const stat = (key: keyof RunMetrics) => {
    const values = metrics.map((m) => m[key] as number);
    if (values.length === 0) return { avg: 0, max: 0 };
    return {
      avg: Math.round(values.reduce((a, b) => a + b, 0) / values.length),
      max: Math.max(...values),
    };
  };
  const keys: (keyof RunMetrics)[] = [
    "messages",
    "elementUpdates",
    "flushes",
    "commits",
    "heldBack",
    "heldBackTombstones",
    "serverWinsResets",
    "concurrentEditRevivals",
    "detachedArrows",
    "roleWindowMs",
    "removalCloseMs",
    "viewerEditsInWindow",
    "durationMs",
  ];
  const aggregate = Object.fromEntries(keys.map((key) => [key, stat(key)])) as Record<
    (typeof keys)[number],
    { avg: number; max: number }
  >;
  const chaosTotals: Record<string, number> = {};
  for (const m of metrics) {
    for (const [key, n] of Object.entries(m.chaos ?? {}))
      chaosTotals[key] = (chaosTotals[key] ?? 0) + n;
  }
  const byLabel = new Map<string, number[]>();
  for (const entry of failed) {
    for (const label of entry.labels)
      byLabel.set(label, [...(byLabel.get(label) ?? []), entry.seed]);
  }

  console.log("");
  console.log(
    `Convergence: ${ok}/${results.length} seeds passed (${clients} clients, ${durationMs} ms of edits each, ${Math.round((Date.now() - started) / 1000)} s)`,
  );
  for (const [label, list] of byLabel) {
    const example =
      failed.find((f) => f.labels.includes(label) && f.reproduces !== "not re-run") ??
      failed.find((f) => f.labels.includes(label))!;
    console.log(
      `  ${label}: ${list.length} seed(s), e.g. --seed ${example.seed}${example.reproduces ? ` (reproduces ${example.reproduces})` : ""}`,
    );
    console.log(`    ${example.failures.find((f) => f.label === label)!.rule}`);
  }
  console.log(
    `  per seed: messages avg ${aggregate.messages.avg} (max ${aggregate.messages.max}), flushes avg ${aggregate.flushes.avg} (max ${aggregate.flushes.max}), held back by activeIds avg ${aggregate.heldBack.avg} (${aggregate.heldBackTombstones.avg} tombstones), detached arrows max ${aggregate.detachedArrows.max}, role window max ${aggregate.roleWindowMs.max} ms, removal close max ${aggregate.removalCloseMs.max} ms`,
  );

  // Nothing may stay open: servers, proxies, sockets, timers.
  await new Promise((done) => setTimeout(done, 300));
  const after = countResources();
  const leaks = [...after]
    .filter(([name, n]) => n > (baseline.get(name) ?? 0))
    .map(([name, n]) => `${name} x${n - (baseline.get(name) ?? 0)}`);
  if (leaks.length > 0) {
    console.log(`  OPEN HANDLES after all seeds: ${leaks.join(", ")}`);
    for (const { type, stack } of liveResources.values()) console.log(`  [${type}]\n${stack}`);
  }

  mkdirSync(traceDir, { recursive: true });
  writeFileSync(
    summaryFile,
    JSON.stringify(
      {
        seeds: results.length,
        passed: ok,
        failed: failed.length,
        scenarios: scenarioResults.map(({ scenario, seed, ok, seconds, result }) => ({
          scenario,
          seed,
          ok,
          seconds,
          thresholds: result.thresholds,
          metrics: result.metrics?.scenario,
          messages: result.metrics?.messages,
          ticketRequests: result.metrics?.ticketRequests,
          labels: labels(result),
        })),
        clients,
        durationMs,
        openHandles: leaks,
        failures: failed.map(({ seed, labels: l, reproduces, trace, failures }) => ({
          seed,
          labels: l,
          reproduces,
          trace,
          rules: [...new Set(failures.map((f) => f.rule))],
        })),
        metrics: aggregate,
        chaos: chaosTotals,
      },
      null,
      2,
    ),
  );
  console.log(
    `  chaos: ${Object.entries(chaosTotals)
      .map(([k, n]) => `${k} ${n}`)
      .join(", ")}`,
  );
  console.log(`  summary: ${summaryFile}`);
  process.exit(failed.length > 0 || leaks.length > 0 ? 1 : 0);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(2);
});
