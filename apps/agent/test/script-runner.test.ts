import { env, runInDurableObject } from "cloudflare:test";
import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import { HandedOutRecords } from "../src/code-mode/handed-out-records.ts";
import { scriptReadTargetOf } from "../src/code-mode/script-read-target.ts";
import { ScriptRunner } from "../src/code-mode/script-runner.ts";
import type { ScriptRun } from "../src/code-mode/script-runner.ts";
import {
  SourceSnapshot,
  sourceSnapshotOf,
} from "../src/code-mode/source-snapshot.ts";

const limits = {
  cpuMs: 50,
  subRequests: 50,
  wallMillis: 2000,
  resultMaxBytes: 32_768,
};

const snapshotOf = (today: string, timeZone: string, noteText: string) => ({
  today,
  timeZone,
  rows: {
    trackers: [],
    entries: [],
    dayStates: [],
    notes: [
      {
        id: noteText,
        day: today,
        capturedAt: `${today}T08:00:00Z`,
        text: noteText,
        url: null,
        trustLevel: "owner" as const,
      },
    ],
    fileExtracts: null,
    journal: null,
    reminders: null,
  },
});

const monday = snapshotOf("2026-12-07", "Europe/Warsaw", "first");
const tuesday = snapshotOf("2026-12-08", "America/New_York", "second");

const runInAgent = (runs: readonly Omit<ScriptRun, "handedOut">[]) => {
  const agent = env.PERSONAL_AGENT.get(
    env.PERSONAL_AGENT.idFromName(crypto.randomUUID())
  );
  return runInDurableObject(agent, () =>
    Effect.runPromise(
      ScriptRunner.pipe(
        Effect.flatMap((runner) =>
          Effect.forEach(runs, (run) =>
            Effect.result(
              runner.run({ ...run, handedOut: new HandedOutRecords() })
            )
          )
        ),
        Effect.provide(
          ScriptRunner.layer(() => ({
            loader: env.SCRIPT_LOADER,
            sourceSnapshotOf,
            readTargetOf: scriptReadTargetOf,
          }))
        )
      )
    )
  );
};

const countingScript = `
let calls = 0;
async function run(api) {
  calls += 1;
  const notes = await api.notes();
  return {
    values: {
      calls,
      today: api.today,
      timeZone: api.timeZone,
      notes: notes.map((note) => note.text),
    },
  };
}
`;

const outcomeWith = (values: Record<string, unknown>) => ({
  _tag: "Success",
  success: { values },
});

describe("a Script run by a stable id", () => {
  it("keeps one worker and gives each call its own Snapshot, today, and time zone", async () => {
    const stableId = crypto.randomUUID();

    const outcomes = await runInAgent(
      [monday, tuesday].map((snapshot) => ({
        script: countingScript,
        snapshot,
        limits,
        stableId,
      }))
    );

    expect(outcomes).toMatchObject([
      outcomeWith({
        calls: 1,
        today: "2026-12-07",
        timeZone: "Europe/Warsaw",
        notes: ["first"],
      }),
      outcomeWith({
        calls: 2,
        today: "2026-12-08",
        timeZone: "America/New_York",
        notes: ["second"],
      }),
    ]);
  });

  it("gives the last day of the week of today, also on that day", async () => {
    const outcomes = await runInAgent(
      ["2026-12-07", "2026-12-12", "2026-12-13", "2026-12-28"].map((today) => ({
        script:
          "async function run(api) { return { values: { sunday: api.sunday } }; }",
        snapshot: snapshotOf(today, "Europe/Warsaw", "a note"),
        limits,
      }))
    );

    expect(outcomes).toMatchObject(
      ["2026-12-13", "2026-12-13", "2026-12-13", "2027-01-03"].map((sunday) =>
        outcomeWith({ sunday })
      )
    );
  });

  it("starts a new worker for each run with no stable id", async () => {
    const outcomes = await runInAgent(
      [monday, tuesday].map((snapshot) => ({
        script: countingScript,
        snapshot,
        limits,
      }))
    );

    expect(outcomes).toMatchObject([
      outcomeWith({ calls: 1, notes: ["first"] }),
      outcomeWith({ calls: 1, notes: ["second"] }),
    ]);
  });

  it("blocks fetch() and connect() on each call", async () => {
    const fetching = `async function run() { await fetch("https://example.com"); return { values: null }; }`;
    const connecting = `async function run() {
      const { connect } = await import("cloudflare:sockets");
      await connect("example.com:443").opened;
      return { values: null };
    }`;

    const outcomes = await runInAgent(
      [fetching, connecting].flatMap((script) => {
        const stableId = crypto.randomUUID();
        const run = { script, snapshot: monday, limits, stableId };
        return [run, run];
      })
    );

    expect(outcomes).toMatchObject(
      Array.from({ length: 4 }, () => ({
        _tag: "Failure",
        failure: { kind: "network_blocked" },
      }))
    );
  });
});

describe("api.call of a Script", () => {
  const reading = `async function run(api) {
    const read = await api.call("call_mcp_tool", { connection: "notion", tool: "notion-search" });
    return { values: read };
  }`;

  it("gives refused with no read target, as in a Trigger check", async () => {
    const outcomes = await runInAgent([
      { script: reading, snapshot: monday, limits },
    ]);

    expect(outcomes).toMatchObject([
      outcomeWith({ status: "refused", reason: "not_in_turn" }),
    ]);
  });

  it("gives the result of the read target, and stops a run that waits longer than its wall time", async () => {
    const answered = {
      call: () => Promise.resolve({ status: "needs_owner" as const }),
    };
    const waiting = { call: () => Effect.runPromise(Effect.never) };

    const outcomes = await runInAgent([
      { script: reading, snapshot: monday, limits, reads: answered },
      {
        script: reading,
        snapshot: monday,
        limits: { ...limits, wallMillis: 300 },
        reads: waiting,
      },
    ]);

    expect(outcomes).toMatchObject([
      outcomeWith({ status: "needs_owner" }),
      { _tag: "Failure", failure: { kind: "timed_out" } },
    ]);
  });
});

describe("the read binding", () => {
  it("records a Tracker when it gives the Script its entries or day states", () => {
    const handedOut = new HandedOutRecords();
    const binding = new SourceSnapshot(
      {
        ...monday.rows,
        notes: null,
        trackers: [
          {
            id: "tracker-sleep",
            name: "Sleep",
            version: 1,
            fields: [],
            startedOn: null,
            dayMeaning: "",
            trustLevel: "owner",
          },
        ],
      },
      handedOut
    );

    binding.dayStates("tracker-sleep");

    expect(handedOut.ids()).toStrictEqual(["tracker-sleep"]);
  });
});
