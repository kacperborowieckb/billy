import { DynamicWorkerExecutor } from "@cloudflare/codemode";
import { env, runInDurableObject } from "cloudflare:test";
import { Effect, Schema } from "effect";
import { describe, expect, it } from "vitest";

import { gateDecisionOf } from "../src/approval/tool-gate.ts";
import type { ScriptLimits } from "../src/code-mode/script-sandbox.ts";
import type { ScriptSpikeReport } from "../src/code-mode/script-spike.ts";
import { frozenTrackerEntries } from "../src/code-mode/tracker-snapshot.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import { SetScheduleInput } from "../src/schedule/set-schedule-input.ts";
import { setScheduleToolName } from "../src/schedule/set-schedule-tool.ts";
import { everyToolSet } from "./every-tool-set.ts";

const agentOf = (owner: string) =>
  personalAgentFor(env.PERSONAL_AGENT, OwnerIdSchema.make(owner));

const seedSleepAndCoffee = async (owner: string, days: number) =>
  runInDurableObject(await agentOf(owner), async (instance, state) => {
    await instance.runtime.runPromise(Effect.void);
    for (let day = 0; day < days; day += 1) {
      const period = new Date(Date.UTC(2026, 0, 1 + day))
        .toISOString()
        .slice(0, 10);
      const coffee = day % 2 === 0;
      const sleepHours = coffee ? 6 + (day % 3) * 0.25 : 7.5 + (day % 3) * 0.25;
      for (const [trackerId, values] of [
        ["sleep", { hours: sleepHours }],
        ["coffee", { done: coffee }],
      ] as const) {
        state.storage.sql.exec(
          `INSERT INTO tracker_entries (entry_id, routine_id, tracker_id, tracker_version, period, "values", origin, record_state, trust_level, source_event_id, created_at) VALUES (?, ?, ?, 1, ?, ?, 'check_in', 'confirmed', 'owner', 'seed', ?)`,
          `${trackerId}-${period}`,
          `routine-${trackerId}`,
          trackerId,
          period,
          JSON.stringify(values),
          "2026-12-09T09:00:00.000Z"
        );
      }
    }
  });

const runIn = async (
  owner: string,
  code: string,
  limits: Partial<ScriptLimits> = {}
): Promise<ScriptSpikeReport> =>
  runInDurableObject(await agentOf(owner), (instance) =>
    instance.runScriptSpike(code, limits)
  );

const sleepOnCoffeeDays = `async ({ trackers }) => {
  const sleep = await trackers.entries("sleep");
  const coffee = await trackers.entries("coffee");
  const coffeeDays = new Set(coffee.filter((e) => e.values.done).map((e) => e.period));
  const onCoffee = sleep.filter((e) => coffeeDays.has(e.period)).map((e) => e.values.hours);
  const average = onCoffee.reduce((a, b) => a + b, 0) / onCoffee.length;
  return {
    result: { averageSleepOnCoffeeDays: Math.round(average * 100) / 100, days: onCoffee.length },
    intents: [
      {
        tool: "set_schedule",
        input: {
          action: { _tag: "SendText", text: "Try a day with no coffee" },
          localDueTime: "2027-01-05T09:00",
          ownerAskedForSchedule: true,
        },
      },
    ],
  };
}`;

const median = (values: readonly number[]) =>
  values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;

const report = (label: string, value: unknown) =>
  console.info(`[code-mode-spike] ${label}: ${JSON.stringify(value)}`);

describe("code mode spike (#738)", () => {
  it("blocks fetch from the script", async () => {
    const outcome = await runIn(
      "spike-fetch",
      `async () => { await fetch("https://example.com"); return { result: 1, intents: [] }; }`
    );
    report("fetch", outcome);
    expect(outcome).toMatchObject({ _tag: "Failed" });
  });

  it("blocks connect() from the script", async () => {
    const outcome = await runIn(
      "spike-connect",
      `async () => { const { connect } = await import("cloudflare:sockets"); const socket = connect("example.com:443"); await socket.opened; return { result: 1, intents: [] }; }`
    );
    report("connect", outcome);
    expect(outcome).toMatchObject({ _tag: "Failed" });
  });

  it("reads a frozen snapshot through a typed binding and returns an intent", async () => {
    await seedSleepAndCoffee("spike-read", 60);
    const runs: ScriptSpikeReport[] = [];
    for (let run = 0; run < 10; run += 1) {
      // oxlint-disable-next-line no-await-in-loop
      runs.push(await runIn("spike-read", sleepOnCoffeeDays));
    }
    const [first] = runs;
    report("read first run", first);
    report(
      "read run millis (10 runs)",
      runs.map((run) => Math.round(run.runMillis * 10) / 10)
    );
    report("read median millis", median(runs.map((run) => run.runMillis)));
    expect(first).toMatchObject({
      _tag: "Completed",
      outcome: {
        result: { averageSleepOnCoffeeDays: 6.25, days: 30 },
        intents: [{ tool: "set_schedule" }],
      },
    });
    const schedules = await runInDurableObject(
      await agentOf("spike-read"),
      (_, state) =>
        state.storage.sql.exec("SELECT count(*) AS n FROM schedules").one()
    );
    report("schedules after the script", schedules);
    expect(schedules.n).toBe(0);
  });

  it("measures a large snapshot", async () => {
    await seedSleepAndCoffee("spike-large", 2500);
    const runs: ScriptSpikeReport[] = [];
    for (let run = 0; run < 5; run += 1) {
      // oxlint-disable-next-line no-await-in-loop
      runs.push(await runIn("spike-large", sleepOnCoffeeDays));
    }
    report(
      "large snapshot",
      runs.map((run) =>
        run._tag === "Completed"
          ? {
              entries: run.snapshotEntries,
              snapshotMillis: Math.round(run.snapshotMillis),
              runMillis: Math.round(run.runMillis),
            }
          : run
      )
    );
    expect(runs[0]).toMatchObject({ _tag: "Completed", snapshotEntries: 5000 });
  });

  it("stops a script at the CPU limit", async () => {
    const outcome = await runIn(
      "spike-cpu",
      `async () => { let x = 0; for (let i = 0; i < 200_000_000; i += 1) { x = (x * 31 + i) % 1000003; } return { result: x, intents: [] }; }`,
      { cpuMs: 10, wallMillis: 60_000 }
    );
    report("cpu limit", outcome);
  });

  it("counts binding calls against the subrequest limit", async () => {
    await seedSleepAndCoffee("spike-subrequests", 2);
    const outcome = await runIn(
      "spike-subrequests",
      `async ({ trackers }) => { for (let i = 0; i < 20; i += 1) { await trackers.entries("sleep"); } return { result: 20, intents: [] }; }`,
      { subRequests: 5 }
    );
    report("subrequest limit with 20 binding calls", outcome);
  });

  it("stops a script at the wall time limit", async () => {
    const outcome = await runIn(
      "spike-wall",
      `async () => { await new Promise((resolve) => setTimeout(resolve, 10000)); return { result: 1, intents: [] }; }`,
      { wallMillis: 200 }
    );
    report("wall limit", outcome);
    expect(outcome).toMatchObject({ _tag: "Failed", failure: "timed_out" });
  });

  it("refuses an outcome that is not result and intents", async () => {
    const outcome = await runIn("spike-shape", `async () => ({ answer: 42 })`);
    report("invalid outcome", outcome);
    expect(outcome).toMatchObject({
      _tag: "Failed",
      failure: "invalid_outcome",
    });
  });

  it("passes the intent through the existing gate", async () => {
    await seedSleepAndCoffee("spike-gate", 10);
    const outcome = await runIn("spike-gate", sleepOnCoffeeDays);
    if (outcome._tag !== "Completed") {
      throw new Error(outcome.message);
    }
    const [intent] = outcome.outcome.intents;
    const input = Schema.decodeUnknownSync(SetScheduleInput)(intent?.input);
    const tools = await everyToolSet();
    const tool = tools["ownerMessage"]?.[setScheduleToolName];
    if (tool === undefined) {
      throw new Error("set_schedule is missing");
    }
    const decide = (readOutsideText: boolean, ownerWords?: string) =>
      gateDecisionOf({
        tool,
        input,
        readOutsideText,
        sourceConnections: [],
        approvalMode: "AskOwner",
        ownerWords,
      });
    const decisions = {
      trustedWithOwnerWords: decide(
        false,
        "remind me to try a day with no coffee"
      ),
      trustedNoOwnerWords: decide(false),
      untrusted: decide(true),
    };
    report("gate decisions for the intent", decisions);
    expect(decisions.untrusted._tag).not.toBe("Run");
  });

  it("runs the same script with @cloudflare/codemode DynamicWorkerExecutor", async () => {
    await seedSleepAndCoffee("spike-codemode", 60);
    const entries = await runInDurableObject(
      await agentOf("spike-codemode"),
      (_, state) => frozenTrackerEntries(state.storage.sql)
    );
    const executor = new DynamicWorkerExecutor({
      loader: env.SCRIPT_LOADER,
      timeout: 5000,
    });
    const code = `async () => {
      const sleep = await trackers.entries("sleep");
      const coffee = await trackers.entries("coffee");
      const coffeeDays = new Set(coffee.filter((e) => e.values.done).map((e) => e.period));
      const onCoffee = sleep.filter((e) => coffeeDays.has(e.period)).map((e) => e.values.hours);
      return { result: onCoffee.reduce((a, b) => a + b, 0) / onCoffee.length, intents: [] };
    }`;
    const providers = [
      {
        name: "trackers",
        fns: {
          entries: (trackerId: unknown) =>
            Promise.resolve(
              entries.filter((entry) => entry.trackerId === trackerId)
            ),
        },
      },
    ];
    const millis: number[] = [];
    let last: unknown;
    for (let run = 0; run < 10; run += 1) {
      const started = performance.now();
      // oxlint-disable-next-line no-await-in-loop
      last = await executor.execute(code, providers);
      millis.push(Math.round((performance.now() - started) * 10) / 10);
    }
    report("codemode result", last);
    report("codemode run millis (10 runs)", millis);
    const fetchResult = await executor.execute(
      `async () => { await fetch("https://example.com"); return 1; }`,
      []
    );
    report("codemode fetch", fetchResult);
    const shortTimeout = new DynamicWorkerExecutor({
      loader: env.SCRIPT_LOADER,
      timeout: 200,
    });
    const loopStarted = performance.now();
    const loopResult = await shortTimeout.execute(
      `async () => { let sum = 0; for (let i = 0; i < 300_000_000; i += 1) { sum += i; } return sum; }`,
      []
    );
    report("codemode busy loop with timeout 200 ms", {
      loopResult,
      millis: Math.round(performance.now() - loopStarted),
    });
    expect(last).toMatchObject({ result: { result: 6.25 } });
  });
});
