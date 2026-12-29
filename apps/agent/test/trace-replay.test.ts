import {
  env,
  runDurableObjectAlarm,
  runInDurableObject,
} from "cloudflare:test";
import { sql } from "drizzle-orm";
import { DateTime, Effect, Option } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { treatmentFor } from "../src/forget/forget-treatments.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { AgentStorage } from "../src/personal-agent/agent-storage.ts";
import type { Conversation } from "../src/personal-agent/conversation.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import { Schedules } from "../src/schedule/schedules.ts";
import { replayTurn } from "../src/tracing/trace-replay.ts";
import type {
  ReplayedRequest,
  TurnReplay,
} from "../src/tracing/trace-replay.ts";
import { TraceRetentionDaysSchema } from "../src/tracing/trace-retention-days.ts";
import { TurnTraces } from "../src/tracing/turn-trace.ts";
import type { StoredTurnTrace, TurnTrace } from "../src/tracing/turn-trace.ts";
import {
  fakeModel,
  fakeTelegram,
  fakeTraceRetention,
  resetFakes,
} from "./fakes.ts";
import {
  bytesWhenSentAgain,
  requestBytesOf,
} from "./request-comparison/request-bytes.ts";
import { addOwner, telegramWebhook, textUpdate } from "./telegram-requests.ts";
import { onlyTheRetentionAlarm } from "./trace-retention-alarm.ts";

type ModelCall = (typeof fakeModel.doGenerateCalls)[number];

type ModelTurnTrace = Exclude<
  Extract<TurnTrace, { readonly request: unknown }>,
  { readonly task: "job_turn" }
>;

const agentOf = (ownerId: string) =>
  personalAgentFor(env.PERSONAL_AGENT, OwnerIdSchema.make(ownerId));

const inAgent = async <A, E>(
  ownerId: string,
  effect: Effect.Effect<A, E, AgentStorage | Conversation | TurnTraces>
) =>
  runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(effect)
  );

const run = (ownerId: string, statement: string) =>
  inAgent(
    ownerId,
    AgentStorage.pipe(
      Effect.flatMap(({ database }) => database.run(sql.raw(statement))),
      Effect.asVoid
    )
  );

const query = <Row extends object>(ownerId: string, statement: string) =>
  inAgent(
    ownerId,
    AgentStorage.pipe(
      Effect.flatMap(({ database }) => database.all<Row>(sql.raw(statement)))
    )
  );

const modelTracesOf = async (ownerId: string) => {
  const traces = await inAgent(
    ownerId,
    TurnTraces.pipe(Effect.flatMap((stored) => stored.read))
  );
  return traces.flatMap((stored): StoredTurnTrace<ModelTurnTrace>[] =>
    "request" in stored.trace && stored.trace.task !== "job_turn"
      ? [{ ...stored, trace: stored.trace }]
      : []
  );
};

const waitForModelTraces = (ownerId: string, count: number) =>
  vi.waitFor(
    async () => {
      const traces = await modelTracesOf(ownerId);
      expect(traces).toHaveLength(count);
      return traces;
    },
    { timeout: 10_000 }
  );

const replayOf = (ownerId: string, stored: StoredTurnTrace<ModelTurnTrace>) =>
  inAgent(ownerId, replayTurn(stored.trace));

const replayedRequestOf = (replay: TurnReplay): ReplayedRequest => {
  if (replay._tag !== "Replayed") {
    throw new Error(`The Turn was not replayed: ${JSON.stringify(replay)}`);
  }
  return replay.request;
};

const call = (index: number): ModelCall => {
  const found = fakeModel.doGenerateCalls[index];
  if (found === undefined) {
    throw new Error(`No model call ${index}`);
  }
  return found;
};

const ownerSays = async (userId: number, text: string, replies: number) => {
  await telegramWebhook(textUpdate({ fromUserId: userId, text }));
  await vi.waitFor(() => expect(fakeTelegram.sent).toHaveLength(replies), {
    timeout: 10_000,
  });
};

const daysAgo = (days: number) =>
  DateTime.formatIso(DateTime.subtract(DateTime.nowUnsafe(), { days }));

const runRetention = async (ownerId: string) => {
  await run(ownerId, "DELETE FROM trace_retention_runs");
  await runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.fireDueSchedules()
  );
};

const insertOldTrace = (ownerId: string, eventId: string, days: number) =>
  run(
    ownerId,
    `INSERT INTO turn_traces (owner_id, recorded_at, event_id, result, record) VALUES ('${ownerId}', '${daysAgo(days)}', '${eventId}', 'reminder_delivered', '{"task":"reminder_delivery","scheduleId":"s","dueAt":"2026-01-01T00:00:00.000Z","text":"t","channelMessageId":null,"error":null,"latencyMillis":1}')`
  );

const traceEventIds = async (ownerId: string) => {
  const rows = await query<{ event_id: string }>(
    ownerId,
    "SELECT event_id FROM turn_traces ORDER BY sequence"
  );
  return rows.map((row) => row.event_id);
};

vi.setConfig({ testTimeout: 30_000 });

beforeEach(() => {
  resetFakes();
});

describe("Trace pointers", () => {
  it("holds the hashes, the row range, and the tail of an Owner message Turn, and no copy of the history", async () => {
    const ownerId = await addOwner(7401);
    await ownerSays(7401, "First words", 1);
    await ownerSays(7401, "Second words", 2);

    const [, second] = await waitForModelTraces(ownerId, 2);
    const request = second?.trace.request;
    expect(request).toMatchObject({
      kind: "pointer",
      systemHash: expect.stringMatching(/^[0-9a-f]{64}$/u),
      toolDefinitionsHash: expect.stringMatching(/^[0-9a-f]{64}$/u),
      ownerContextHash: expect.stringMatching(/^[0-9a-f]{64}$/u),
      conversationRows: {
        summarySequence: null,
        firstSequence: expect.any(Number),
        lastSequence: expect.any(Number),
        hash: expect.stringMatching(/^[0-9a-f]{64}$/u),
      },
      tail: [
        {
          role: "user",
          content: expect.stringMatching(
            /^\[Turn context\][^]*\nSecond words$/u
          ),
        },
      ],
    });
    const [stored] = await query<{ record: string }>(
      ownerId,
      `SELECT record FROM turn_traces WHERE sequence = ${second?.sequence}`
    );
    const storedText = stored?.record ?? "";
    expect(storedText).toContain("Second words");
    expect(storedText).not.toContain("First words");
    expect(storedText).not.toContain("[Owner context]");
    expect(storedText).not.toContain(
      "You are Billy, the Owner's Personal Agent"
    );
  });
});

describe("Replay", () => {
  it("reports a stored part that is missing or changed, and does not use the current one", async () => {
    const ownerId = await addOwner(7405);
    await ownerSays(7405, "First words", 1);
    await ownerSays(7405, "Second words", 2);
    const [, second] = await waitForModelTraces(ownerId, 2);
    if (second === undefined) {
      throw new Error("Missing Trace");
    }

    await run(ownerId, "DELETE FROM trace_request_parts WHERE kind = 'system'");
    await run(
      ownerId,
      "UPDATE trace_request_parts SET content = replace(content, 'Keep a word', 'Keep two words') WHERE kind = 'tool_definitions'"
    );
    await run(
      ownerId,
      "UPDATE conversation_messages SET message = replace(message, 'First words', 'Other words')"
    );

    expect(await replayOf(ownerId, second)).toEqual({
      _tag: "PartsDiffer",
      problems: [
        { part: "system", reason: "missing" },
        { part: "tool_definitions", reason: "changed" },
        { part: "conversation_rows", reason: "changed" },
      ],
    });
  });
});

describe("Replay of a part that a Forget removed", () => {
  it("reports the Owner Context Block version as removed by Forget, and replays it again after a Turn sends the same version", async () => {
    const ownerId = await addOwner(7417);
    await ownerSays(7417, "First words", 1);
    const [first] = await waitForModelTraces(ownerId, 1);
    if (first === undefined) {
      throw new Error("Missing Trace");
    }
    const [part] = await query<{ rowId: number }>(
      ownerId,
      "SELECT rowid AS rowId FROM trace_request_parts WHERE kind = 'owner_context'"
    );
    const removeContent = treatmentFor("trace_request_parts");
    if (part === undefined || removeContent === undefined) {
      throw new Error("Missing Owner Context Block version or treatment");
    }

    await inAgent(
      ownerId,
      removeContent.apply({ rowIds: [part.rowId], forgottenIds: [] })
    );

    expect(await replayOf(ownerId, first)).toEqual({
      _tag: "PartsDiffer",
      problems: [{ part: "owner_context", reason: "removed_by_forget" }],
    });

    await ownerSays(7417, "Second words", 2);
    await waitForModelTraces(ownerId, 2);

    const replayedAgain = await replayOf(ownerId, first);
    expect(replayedAgain._tag).toBe("Replayed");
  });
});

describe("Retention", () => {
  beforeEach(() => {
    fakeTraceRetention.days = TraceRetentionDaysSchema.make(30);
  });

  it("deletes a Trace older than the Behavior Config value and a row compacted longer ago, on the alarm", async () => {
    const ownerId = await addOwner(7406);
    await ownerSays(7406, "Recent words", 1);
    await waitForModelTraces(ownerId, 1);
    await insertOldTrace(ownerId, "old-trace", 31);
    await insertOldTrace(ownerId, "kept-trace", 29);
    await run(
      ownerId,
      `INSERT INTO conversation_messages (event_id, kind, message, trust_level, recorded_at, compacted_at) VALUES ('old-row', 'input', '{"role":"user","content":"old"}', 'owner', '${daysAgo(60)}', '${daysAgo(31)}')`
    );

    const journalBefore = await query(ownerId, "SELECT * FROM journal_entries");

    await runRetention(ownerId);

    expect(await query(ownerId, "SELECT * FROM journal_entries")).toEqual(
      journalBefore
    );
    const eventIds = await traceEventIds(ownerId);
    expect(eventIds).not.toContain("old-trace");
    expect(eventIds).toContain("kept-trace");
    expect(eventIds).toHaveLength(2);
    expect(
      await query(
        ownerId,
        "SELECT 1 FROM conversation_messages WHERE event_id = 'old-row'"
      )
    ).toHaveLength(0);
  });

  it("keeps an old row that was compacted inside the retention period, and a Trace that points to it replays", async () => {
    const ownerId = await addOwner(7407);
    await ownerSays(7407, "Old words", 1);
    await ownerSays(7407, "Newer words", 2);
    const [, second] = await waitForModelTraces(ownerId, 2);
    if (second === undefined) {
      throw new Error("Missing Trace");
    }
    await run(
      ownerId,
      `UPDATE conversation_messages SET recorded_at = '${daysAgo(45)}', compacted_at = '${daysAgo(2)}' WHERE sequence <= (SELECT min(sequence) + 1 FROM conversation_messages)`
    );

    await runRetention(ownerId);

    expect(
      await query(
        ownerId,
        "SELECT 1 FROM conversation_messages WHERE compacted_at IS NOT NULL"
      )
    ).toHaveLength(2);
    expect(
      await bytesWhenSentAgain(
        replayedRequestOf(await replayOf(ownerId, second))
      )
    ).toEqual(requestBytesOf(call(1)));
  });

  it("keeps an overdue run due through repeated rearms, and the alarm then deletes the old Trace", async () => {
    const ownerId = await addOwner(7414);
    await insertOldTrace(ownerId, "expired-trace", 31);
    await run(
      ownerId,
      `INSERT INTO trace_retention_runs (slot, ran_at) VALUES (0, '${daysAgo(5)}')`
    );
    const [expired] = await query<{ recorded_at: string }>(
      ownerId,
      "SELECT recorded_at FROM turn_traces WHERE event_id = 'expired-trace'"
    );
    const dueAt = Math.ceil(
      DateTime.toEpochMillis(
        DateTime.add(DateTime.makeUnsafe(expired?.recorded_at ?? ""), {
          days: 30,
        })
      ) / 1000
    );
    const agent = await agentOf(ownerId);
    const rearm = () =>
      runInDurableObject(agent, (instance) =>
        instance.runtime.runPromise(
          Schedules.pipe(Effect.flatMap((schedules) => schedules.rearm))
        )
      );

    await rearm();
    expect(await onlyTheRetentionAlarm(ownerId)).toEqual([dueAt]);
    await rearm();
    expect(await onlyTheRetentionAlarm(ownerId)).toEqual([dueAt]);
    await runDurableObjectAlarm(agent);

    await vi.waitFor(
      async () =>
        expect(await traceEventIds(ownerId)).not.toContain("expired-trace"),
      { timeout: 10_000 }
    );
  });

  it("arms the next attempt one minute after a failed run, not at the past due instant", async () => {
    const ownerId = await addOwner(7415);
    await insertOldTrace(ownerId, "expired-trace", 31);
    const retryAt = DateTime.add(DateTime.nowUnsafe(), { minutes: 1 });

    expect(await onlyTheRetentionAlarm(ownerId, Option.some(retryAt))).toEqual([
      Math.ceil(DateTime.toEpochMillis(retryAt) / 1000),
    ]);
  });
});
