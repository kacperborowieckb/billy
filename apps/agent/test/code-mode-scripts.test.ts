import { env, runInDurableObject } from "cloudflare:test";
import { DateTime, Effect, Schema } from "effect";
import { beforeEach, describe, expect, it } from "vitest";

import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import { runScriptToolName } from "../src/code-mode/script-api.ts";
import { QueryMissCountsResponseSchema } from "../src/edge/operator-contract.ts";
import { Files } from "../src/file/files.ts";
import { forgetPreviewToolName } from "../src/forget/forget-preview-tool.ts";
import { addDays, localPeriodOf } from "../src/routine/routine-period.ts";
import { everyToolSet } from "./every-tool-set.ts";
import { fakeModel, fakeTelegram, resetFakes, scriptModel } from "./fakes.ts";
import { agentOf, tapApprove } from "./forget-test-agent.ts";
import { keptPhoto } from "./kept-files.ts";
import { say } from "./mcp-approval-flow.ts";
import {
  callRoutineTool,
  lastToolResult,
  ownerInWarsaw,
  routineIdNamed,
  sqlIn,
  zone,
} from "./routine-flow.ts";
import { sendToEdge } from "./telegram-requests.ts";

const multiTurnTimeout = { timeout: 30_000 };

const sleepDayMeaning = "the night that ends on the morning of this day";

const trackedDays = 14;

interface CoffeeAndSleep {
  readonly ownerId: string;
  readonly coffeeId: string;
  readonly sleepId: string;
  readonly expectedAverage: number;
}

const trackerIdOf = async (ownerId: string, routineId: string) => {
  const [row] = await sqlIn<{ tracker_id: string }>(
    ownerId,
    "SELECT tracker_id FROM trackers WHERE routine_id = ?",
    routineId
  );
  return row?.tracker_id ?? "";
};

interface SeededEntry {
  readonly routineId: string;
  readonly trackerId: string;
  readonly period: string;
  readonly values: Record<string, unknown>;
}

const insertEntries = (ownerId: string, entries: readonly SeededEntry[]) =>
  sqlIn(
    ownerId,
    `INSERT INTO tracker_entries (entry_id, routine_id, tracker_id, tracker_version, period, "values", origin, record_state, trust_level, source_event_id, created_at) VALUES ${entries.map(() => "(?, ?, ?, 1, ?, ?, 'words', 'confirmed', 'owner', 'seed', '2026-12-01T08:00:00.000Z')").join(", ")}`,
    ...entries.flatMap(({ routineId, trackerId, period, values }) => [
      `${trackerId}-${period}`,
      routineId,
      trackerId,
      period,
      JSON.stringify(values),
    ])
  );

const sleepHoursAfter = (day: number) => (day % 2 === 0 ? 6 : 7.5) + day / 10;

const ownerWithCoffeeAndSleep = async (
  userId: number
): Promise<CoffeeAndSleep> => {
  const ownerId = await ownerInWarsaw(userId);
  await callRoutineTool(userId, "track my Coffee", {
    op: "set_up",
    values: { name: "Coffee", checkInTime: "20:00" },
  });
  await callRoutineTool(userId, "track my Sleep hours each morning", {
    op: "set_up",
    values: {
      name: "Sleep",
      checkInTime: "08:00",
      fields: [{ key: "hours", type: "number", unit: "h" }],
      dayMeaning: sleepDayMeaning,
    },
  });
  const coffeeRoutine = await routineIdNamed(ownerId, "Coffee");
  const sleepRoutine = await routineIdNamed(ownerId, "Sleep");
  const coffeeId = await trackerIdOf(ownerId, coffeeRoutine);
  const sleepId = await trackerIdOf(ownerId, sleepRoutine);
  const today = localPeriodOf(DateTime.nowUnsafe(), zone);
  const days = Array.from({ length: trackedDays }, (_, day) => ({
    day,
    period: addDays(today, day - trackedDays - 1),
    coffee: day % 2 === 0,
  }));
  await insertEntries(
    ownerId,
    days.map(({ period, coffee }) => ({
      routineId: coffeeRoutine,
      trackerId: coffeeId,
      period,
      values: { done: coffee },
    }))
  );
  await insertEntries(
    ownerId,
    days.map(({ day, period }) => ({
      routineId: sleepRoutine,
      trackerId: sleepId,
      period: addDays(period, 1),
      values: {
        done: true,
        hours: { amount: sleepHoursAfter(day), unit: "h" },
      },
    }))
  );
  const nightsAfterCoffee = days
    .filter(({ coffee }) => coffee)
    .map(({ day }) => sleepHoursAfter(day));
  return {
    ownerId,
    coffeeId,
    sleepId,
    expectedAverage:
      nightsAfterCoffee.reduce((total, hours) => total + hours, 0) /
      nightsAfterCoffee.length,
  };
};

const sleepOnCoffeeDaysScript = (coffeeId: string, sleepId: string) => `
async function run(api) {
  const coffee = await api.entries(${JSON.stringify(coffeeId)});
  const sleep = await api.entries(${JSON.stringify(sleepId)});
  const sleepByDay = new Map(sleep.map((entry) => [entry.day, entry.values.hours]));
  const nextDay = (day) => {
    const date = new Date(day + "T00:00:00Z");
    date.setUTCDate(date.getUTCDate() + 1);
    return date.toISOString().slice(0, 10);
  };
  const hours = coffee
    .filter((entry) => entry.values.done === true)
    .map((entry) => sleepByDay.get(nextDay(entry.day)))
    .filter((value) => typeof value === "number");
  const total = hours.reduce((sum, value) => sum + value, 0);
  return { values: { averageSleepHours: total / hours.length, nights: hours.length } };
}`;

const runScriptCall = (trackerIds: readonly string[], script: string) => ({
  callTool: runScriptToolName,
  input: { sources: { trackerIds }, script },
});

const traceRecordsOf = async (ownerId: string) => {
  const rows = await sqlIn<{ record: string }>(
    ownerId,
    "SELECT record FROM turn_traces ORDER BY sequence"
  );
  return rows.map(({ record }) => record);
};

interface TracedScriptRun {
  readonly script: string;
  readonly rowIds: { readonly trackers: string[]; readonly entries: string[] };
  readonly snapshotHash: string;
  readonly outcome: string | null;
  readonly failureKind: string | null;
  readonly limits: Record<string, number>;
  readonly trustLevel: string;
}

const scriptRunsOf = (record: string): TracedScriptRun[] =>
  (
    JSON.parse(record) as {
      steps: { toolCalls: { scriptRun?: TracedScriptRun }[] }[];
    }
  ).steps.flatMap(({ toolCalls }) =>
    toolCalls.flatMap(({ scriptRun }) =>
      scriptRun === undefined ? [] : [scriptRun]
    )
  );

const scriptRunUsageOf = (ownerId: string) =>
  sqlIn<{ model_id: string | null; cost_usd: number; input_tokens: null }>(
    ownerId,
    "SELECT model_id, cost_usd, input_tokens FROM model_usage WHERE task = 'script_run'"
  );

const ask = async (
  userId: number,
  question: string,
  steps: Parameters<typeof scriptModel>[0]
) => {
  scriptModel(steps);
  await say(userId, question, fakeTelegram.sent.length);
};

beforeEach(() => {
  resetFakes();
});

describe("a Script over Tracker snapshots", multiTurnTimeout, () => {
  it("answers average sleep on coffee days with the exact number, writes one Usage line, and keeps the run in the Trace with no copied rows", async () => {
    const userId = 7431;
    const { ownerId, coffeeId, sleepId, expectedAverage } =
      await ownerWithCoffeeAndSleep(userId);
    const script = sleepOnCoffeeDaysScript(coffeeId, sleepId);

    await ask(userId, "average sleep on coffee days?", [
      runScriptCall([coffeeId, sleepId], script),
      { say: "About 6.6 hours." },
    ]);

    const result = lastToolResult();
    expect(result).toMatchObject({
      type: "json",
      value: {
        trackerIds: [coffeeId, sleepId].toSorted(),
        values: {
          nights: trackedDays / 2,
          averageSleepHours: expect.closeTo(expectedAverage, 10),
        },
      },
    });
    expect(await scriptRunUsageOf(ownerId)).toStrictEqual([
      { model_id: null, cost_usd: 0.002, input_tokens: null },
    ]);
    const records = await traceRecordsOf(ownerId);
    const runs = records.flatMap(scriptRunsOf);
    expect(runs).toHaveLength(1);
    const [run] = runs;
    expect(run).toMatchObject({
      script,
      rowIds: { trackers: [coffeeId, sleepId].toSorted() },
      snapshotHash: expect.stringMatching(/^[0-9a-f]{64}$/u),
      failureKind: null,
      limits: {
        cpuMs: 50,
        subRequests: 50,
        wallMillis: expect.toSatisfy(
          (millis: number) =>
            millis > defaultBehaviorConfig.scriptWallMillis &&
            millis <= defaultBehaviorConfig.turnTimeLimitMillis
        ),
        resultMaxBytes: 32_768,
      },
      trustLevel: "owner",
    });
    expect(run?.rowIds.entries).toHaveLength(trackedDays * 2);
    expect(JSON.parse(run?.outcome ?? "{}")).toMatchObject({
      values: { nights: trackedDays / 2 },
    });
    const lastRecord = records.at(-1) ?? "";
    expect(lastRecord).not.toContain('"hours":{"amount"');
    expect(lastRecord).not.toContain(sleepDayMeaning);
    const ownerContext = JSON.stringify(
      fakeModel.doGenerateCalls.at(-1)?.prompt
    );
    expect(ownerContext).toContain(`Tracker ${sleepId}`);
    expect(ownerContext).toContain(`day of an entry: ${sleepDayMeaning}`);

    await ask(userId, "how did you compute that?", [
      { say: "I paired each coffee day with the next night." },
    ]);
    const followUp = JSON.stringify(fakeModel.doGenerateCalls.at(-1)?.prompt);
    expect(followUp).toContain(runScriptToolName);
    expect(followUp).toContain("sleepByDay");
  });

  it("fails fetch() and connect() with network_blocked", async () => {
    const userId = 7432;
    const { coffeeId } = await ownerWithCoffeeAndSleep(userId);

    await ask(userId, "fetch something", [
      runScriptCall(
        [coffeeId],
        'async function run(api) { await fetch("https://example.com"); return { values: 1 }; }'
      ),
      { say: "I could not." },
    ]);
    expect(lastToolResult()).toMatchObject({
      type: "error-text",
      value: expect.stringContaining("network_blocked"),
    });

    await ask(userId, "connect somewhere", [
      runScriptCall(
        [coffeeId],
        'import { connect } from "cloudflare:sockets";\nasync function run(api) { const socket = connect("example.com:443"); await socket.opened; return { values: 1 }; }'
      ),
      { say: "I could not." },
    ]);
    expect(lastToolResult()).toMatchObject({
      type: "error-text",
      value: expect.stringContaining("network_blocked"),
    });
  });

  it("marks the values and the failure of a run that read an untrusted row as Untrusted Content", async () => {
    const userId = 7436;
    const { ownerId, coffeeId } = await ownerWithCoffeeAndSleep(userId);
    await sqlIn(
      ownerId,
      "UPDATE tracker_entries SET trust_level = 'untrusted' WHERE tracker_id = ?",
      coffeeId
    );
    const readCoffee = `const entries = await api.entries(${JSON.stringify(coffeeId)});`;

    await ask(userId, "how many coffee days?", [
      runScriptCall(
        [coffeeId],
        `async function run(api) { ${readCoffee} return { values: entries.length }; }`
      ),
      { say: "14." },
    ]);
    expect(JSON.stringify(lastToolResult())).toContain("[Untrusted Content:");

    await ask(userId, "and again?", [
      runScriptCall(
        [coffeeId],
        `async function run(api) { ${readCoffee} throw new Error("row " + entries[0].id); }`
      ),
      { say: "It failed." },
    ]);
    expect(lastToolResult()).toMatchObject({
      type: "json",
      value: { failed: expect.stringContaining("[Untrusted Content:") },
    });
    expect(JSON.stringify(lastToolResult())).toContain("script_threw");
  });

  it("gives a typed error for an outcome of the wrong shape, and the model can try again", async () => {
    const userId = 7433;
    const { ownerId, coffeeId } = await ownerWithCoffeeAndSleep(userId);

    await ask(userId, "how many coffee days?", [
      runScriptCall(
        [coffeeId],
        "async function run(api) { const entries = await api.entries(" +
          `${JSON.stringify(coffeeId)}` +
          "); return { n: entries.length }; }"
      ),
      runScriptCall(
        [coffeeId],
        "async function run(api) { const entries = await api.entries(" +
          `${JSON.stringify(coffeeId)}` +
          "); return { values: { coffeeDays: entries.filter((entry) => entry.values.done).length } }; }"
      ),
      { say: "7 days." },
    ]);

    const toolResults = (fakeModel.doGenerateCalls.at(-1)?.prompt ?? [])
      .flatMap((message) => (message.role === "tool" ? message.content : []))
      .slice(-2);
    expect(toolResults[0]).toMatchObject({
      output: {
        type: "error-text",
        value: expect.stringContaining("invalid_outcome"),
      },
    });
    expect(toolResults[1]).toMatchObject({
      output: { type: "json", value: { values: { coffeeDays: 7 } } },
    });
    expect(await scriptRunUsageOf(ownerId)).toHaveLength(2);
    const records = await traceRecordsOf(ownerId);
    const runs = records.flatMap(scriptRunsOf);
    expect(runs.map(({ failureKind }) => failureKind)).toStrictEqual([
      "invalid_outcome",
      null,
    ]);
  });

  it("runs no Script and writes no Usage line when the Owner Cost Limit is reached", async () => {
    const userId = 7434;
    const { ownerId, coffeeId } = await ownerWithCoffeeAndSleep(userId);
    await sqlIn(
      ownerId,
      "INSERT INTO model_usage (owner_id, recorded_at, task, model_id, cost_usd) VALUES (?, ?, 'reply', 'seeded-model', 100)",
      ownerId,
      DateTime.formatIso(DateTime.nowUnsafe())
    );

    scriptModel([
      runScriptCall(
        [coffeeId],
        "async function run(api) { return { values: 1 }; }"
      ),
      { say: "I cannot compute it now." },
    ]);
    await say(userId, "how many coffee days?", fakeTelegram.sent.length);

    expect(await scriptRunUsageOf(ownerId)).toHaveLength(0);
    const records = await traceRecordsOf(ownerId);
    const runs = records.flatMap(scriptRunsOf);
    expect(runs).toHaveLength(0);
  });

  it("is a tool of the Owner message Turn only", async () => {
    const toolSets = await everyToolSet();

    expect(Object.keys(toolSets["ownerMessage"] ?? {})).toContain(
      runScriptToolName
    );
    expect(Object.keys(toolSets["proactive"] ?? {})).not.toContain(
      runScriptToolName
    );
    expect(Object.keys(toolSets["scheduledTask"] ?? {})).not.toContain(
      runScriptToolName
    );
  });
});

const approveForget = async (
  userId: number,
  ownerId: string,
  forgetPreviewInput: Record<string, readonly string[]>
) => {
  await ask(userId, "forget it", [
    { callTool: forgetPreviewToolName, input: forgetPreviewInput },
    { say: "Tap Approve to delete it." },
  ]);
  const [preview] = await sqlIn<{
    pending_approval_id: string;
    channel_message_id: string;
  }>(
    ownerId,
    "SELECT pending_approval_id, channel_message_id FROM pending_approvals WHERE kind = 'forget_plan' AND channel_message_id IS NOT NULL"
  );
  const sentBefore = fakeTelegram.sent.length;
  await tapApprove(userId, {
    pendingApprovalId: preview?.pending_approval_id ?? "",
    messageId: Number(preview?.channel_message_id),
  });
  await expect
    .poll(() => fakeTelegram.sent.length, { timeout: 10_000 })
    .toBeGreaterThan(sentBefore);
};

const storedConversationAndTraces = async (ownerId: string) => {
  const conversation = await sqlIn<{ message: string }>(
    ownerId,
    "SELECT message FROM conversation_messages"
  );
  return [
    ...conversation.map(({ message }) => message),
    ...(await traceRecordsOf(ownerId)),
  ].join("\n");
};

const fileEventId = "turn-file";

const keepSleepPhoto = async (ownerId: string) =>
  runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(
      Effect.gen(function* keepSleepPhotoEffect() {
        const files = yield* Files;
        const { fileId } = yield* files.keep(keptPhoto);
        yield* files.recordExtract(fileId, {
          state: "done",
          text: "Sleep 2.4375 h",
        });
        yield* files.recordTextRead(fileId, fileEventId);
        return fileId;
      })
    )
  );

const hoursFromPhoto = 2.4375;

const hoursOfDayScript = (sleepId: string, period: string) => `
async function run(api) {
  const sleep = await api.entries(${JSON.stringify(sleepId)});
  const fromPhoto = sleep.find((entry) => entry.day === ${JSON.stringify(period)});
  return { values: { hoursFromPhoto: fromPhoto.values.hours } };
}`;

describe(
  "a Forget of a File that a Script read through a Tracker entry",
  multiTurnTimeout,
  () => {
    it("records a File text read for the run, and removes the stored run_script call, its result, and the Trace", async () => {
      const userId = 7449;
      const { ownerId, sleepId } = await ownerWithCoffeeAndSleep(userId);
      const sleepRoutine = await routineIdNamed(ownerId, "Sleep");
      const fileId = await keepSleepPhoto(ownerId);
      const period = addDays(localPeriodOf(DateTime.nowUnsafe(), zone), -20);
      await sqlIn(
        ownerId,
        `INSERT INTO tracker_entries (entry_id, routine_id, tracker_id, tracker_version, period, "values", origin, record_state, trust_level, source_event_id, created_at) VALUES ('entry-from-photo', ?, ?, 1, ?, ?, 'words', 'confirmed', 'owner', ?, '2026-12-01T08:00:00.000Z')`,
        sleepRoutine,
        sleepId,
        period,
        JSON.stringify({
          done: true,
          hours: { amount: hoursFromPhoto, unit: "h" },
        }),
        fileEventId
      );
      const script = hoursOfDayScript(sleepId, period);
      await ask(userId, "how long did I sleep that night?", [
        runScriptCall([sleepId], script),
        { say: "2.7 hours." },
      ]);
      const [run] = await sqlIn<{ event_id: string }>(
        ownerId,
        "SELECT event_id FROM turn_traces WHERE record LIKE '%scriptRun%'"
      );
      expect(
        await sqlIn(
          ownerId,
          "SELECT file_id FROM file_text_reads WHERE event_id = ?",
          run?.event_id ?? ""
        )
      ).toEqual([{ file_id: fileId }]);
      expect(await storedConversationAndTraces(ownerId)).toContain(
        String(hoursFromPhoto)
      );

      await approveForget(userId, ownerId, {
        noteIds: [],
        profileEntryIds: [],
        fileIds: [fileId],
      });

      const stored = await storedConversationAndTraces(ownerId);
      expect(stored).not.toContain(String(hoursFromPhoto));
      expect(stored).not.toContain("hoursFromPhoto");
      expect(
        await sqlIn(ownerId, "SELECT * FROM file_text_reads")
      ).toHaveLength(0);
      expect(await sqlIn(ownerId, "SELECT * FROM trackers")).toHaveLength(2);
    });
  }
);

describe("a Forget of a Tracker that a Script read", multiTurnTimeout, () => {
  it("removes the stored run_script call and the Trace that name the Tracker", async () => {
    const userId = 7435;
    const { ownerId, coffeeId, sleepId } =
      await ownerWithCoffeeAndSleep(userId);
    const script = sleepOnCoffeeDaysScript(coffeeId, sleepId);
    await ask(userId, "average sleep on coffee days?", [
      runScriptCall([coffeeId, sleepId], script),
      { say: "About 6.6 hours." },
    ]);
    const sleepRoutine = await routineIdNamed(ownerId, "Sleep");

    await ask(userId, "forget my sleep habit", [
      {
        callTool: forgetPreviewToolName,
        input: { noteIds: [], profileEntryIds: [], routineIds: [sleepRoutine] },
      },
      { say: "Tap Approve to delete it." },
    ]);
    const [preview] = await sqlIn<{
      pending_approval_id: string;
      channel_message_id: string;
    }>(
      ownerId,
      "SELECT pending_approval_id, channel_message_id FROM pending_approvals WHERE kind = 'forget_plan' AND channel_message_id IS NOT NULL"
    );
    const sentBefore = fakeTelegram.sent.length;
    await tapApprove(userId, {
      pendingApprovalId: preview?.pending_approval_id ?? "",
      messageId: Number(preview?.channel_message_id),
    });
    await expect
      .poll(() => fakeTelegram.sent.length, { timeout: 10_000 })
      .toBeGreaterThan(sentBefore);

    const conversation = await sqlIn<{ message: string }>(
      ownerId,
      "SELECT message FROM conversation_messages"
    );
    const traces = await traceRecordsOf(ownerId);
    const stored = [
      ...conversation.map(({ message }) => message),
      ...traces,
    ].join("\n");
    expect(stored).not.toContain(sleepId);
    expect(stored).not.toContain("sleepByDay");
    expect(await sqlIn(ownerId, "SELECT * FROM trackers")).toHaveLength(1);
  });
});

const queryMissesOf = (ownerId: string) =>
  sqlIn<{ kind: string; tracker_id: string | null }>(
    ownerId,
    "SELECT kind, tracker_id FROM query_misses ORDER BY recorded_at, kind"
  );

const operatorQueryMissesOf = async (ownerId: string) => {
  const response = await sendToEdge(
    new Request(
      `https://agent.test/operator/query-misses?${new URLSearchParams({ ownerId }).toString()}`,
      { headers: { Authorization: `Bearer ${env.OPERATOR_TOKEN}` } }
    )
  );
  return Schema.decodeUnknownSync(
    Schema.fromJsonString(QueryMissCountsResponseSchema)
  )(await response.text());
};

const refusalScript = (kind: string, trackerIds: readonly string[]) =>
  `async function run(api) { return { noData: { kind: ${JSON.stringify(kind)}, trackerIds: ${JSON.stringify(trackerIds)} } }; }`;

const coffeeDaysScript = (coffeeId: string) =>
  `async function run(api) { const entries = await api.entries(${JSON.stringify(coffeeId)}); return { values: { coffeeDays: entries.filter((entry) => entry.values.done).length } }; }`;

describe(
  "a typed refusal and the query misses of Scripts",
  multiTurnTimeout,
  () => {
    it("refuses with no values for a Tracker that does not exist and for a period before the first entry, and records each refusal with its kind and Tracker id only", async () => {
      const userId = 7441;
      const { ownerId, coffeeId } = await ownerWithCoffeeAndSleep(userId);

      await ask(userId, "what was my average weight last month?", [
        runScriptCall([], refusalScript("no_tracker", [])),
        { say: "You do not track your weight." },
      ]);
      const noTracker = lastToolResult();
      expect(noTracker).toMatchObject({
        type: "json",
        value: {
          trackerIds: [],
          noData: { kind: "no_tracker", trackerIds: [] },
          next: expect.stringContaining("give no number"),
        },
      });
      expect(JSON.stringify(noTracker)).not.toContain('"values"');

      await ask(userId, "how many coffee days did I have in 2020?", [
        runScriptCall(
          [coffeeId],
          refusalScript("before_first_entry", [coffeeId])
        ),
        { say: "You started tracking coffee later." },
      ]);
      expect(lastToolResult()).toMatchObject({
        type: "json",
        value: {
          noData: { kind: "before_first_entry", trackerIds: [coffeeId] },
        },
      });

      const misses = await queryMissesOf(ownerId);
      expect(misses).toStrictEqual([
        { kind: "no_data_no_tracker", tracker_id: null },
        { kind: "no_data_before_first_entry", tracker_id: coffeeId },
      ]);
      const stored = JSON.stringify(
        await sqlIn(ownerId, "SELECT * FROM query_misses")
      );
      expect(stored).not.toContain("weight");
      expect(stored).not.toContain("2020");
    });

    it("records one answered_by_script miss for each Turn with values, none for a failed or invalid run, and the Operator read shows both kinds", async () => {
      const userId = 7442;
      const { ownerId, coffeeId, sleepId } =
        await ownerWithCoffeeAndSleep(userId);

      await ask(
        userId,
        "average sleep on coffee days, and how many coffee days?",
        [
          runScriptCall([coffeeId], coffeeDaysScript(coffeeId)),
          runScriptCall(
            [coffeeId, sleepId],
            sleepOnCoffeeDaysScript(coffeeId, sleepId)
          ),
          { say: "7 days, about 6.6 hours." },
        ]
      );
      expect(await queryMissesOf(ownerId)).toStrictEqual([
        { kind: "answered_by_script", tracker_id: null },
      ]);

      await ask(userId, "how many coffee days?", [
        runScriptCall(
          [coffeeId],
          'async function run(api) { throw new Error("no"); }'
        ),
        runScriptCall(
          [coffeeId],
          `async function run(api) { return { values: 1, noData: { kind: "no_tracker", trackerIds: [] } }; }`
        ),
        runScriptCall([], refusalScript("no_tracker", [coffeeId])),
        runScriptCall([coffeeId], coffeeDaysScript(coffeeId)),
        { say: "7 days." },
      ]);
      const toolResults = (fakeModel.doGenerateCalls.at(-1)?.prompt ?? [])
        .flatMap((message) => (message.role === "tool" ? message.content : []))
        .slice(-4)
        .map((part) => JSON.stringify(part));
      expect(toolResults[0]).toContain("script_threw");
      expect(toolResults[1]).toContain("invalid_outcome");
      expect(toolResults[2]).toContain("invalid_outcome");
      expect(toolResults[3]).toContain('"coffeeDays":7');

      expect(await queryMissesOf(ownerId)).toStrictEqual([
        { kind: "answered_by_script", tracker_id: null },
        { kind: "answered_by_script", tracker_id: coffeeId },
      ]);

      await ask(userId, "my weight?", [
        runScriptCall([], refusalScript("no_tracker", [])),
        { say: "You do not track your weight." },
      ]);
      const counts = await operatorQueryMissesOf(ownerId);
      expect(
        counts.byKind.map(({ kind, count }) => ({ kind, count }))
      ).toStrictEqual([
        { kind: "answered_by_script", count: 2 },
        { kind: "no_data_no_tracker", count: 1 },
      ]);
      expect(
        counts.byTracker.map(({ trackerId, count }) => ({ trackerId, count }))
      ).toContainEqual({ trackerId: coffeeId, count: 1 });
    });
  }
);
