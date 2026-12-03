import {
  abortAllDurableObjects,
  env,
  runDurableObjectAlarm,
  runInDurableObject,
} from "cloudflare:test";
import { sql } from "drizzle-orm";
import { DateTime, Effect, Option, Schema } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import {
  ModelMessageJsonSchema,
  ModelMessageSchema,
} from "../src/model-gateway/model-message-schema.ts";
import { captureNoteToolName } from "../src/notes/capture-note-tool.ts";
import { Notes } from "../src/notes/notes.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { AgentStorage } from "../src/personal-agent/agent-storage.ts";
import { compactionBlockOf } from "../src/personal-agent/compaction-block.ts";
import { compactionInstructions } from "../src/personal-agent/compaction-instructions.ts";
import { summaryProseOf } from "../src/personal-agent/compaction-prompt.ts";
import {
  summaryEndLabel,
  summaryLabel,
} from "../src/personal-agent/context-labels.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import type { ScheduleAction } from "../src/schedule/schedule-action.ts";
import { Schedules } from "../src/schedule/schedules.ts";
import { setScheduleToolName } from "../src/schedule/set-schedule-tool.ts";
import { advanceUntil, advanceWhile, useFakeClock } from "./fake-clock.ts";
import {
  failModel,
  fakeMetrics,
  fakeModel,
  fakeTelegram,
  holdModel,
  lastUserTextOf,
  ownerTextsOf,
  resetFakes,
  scriptModel,
  systemTextOf,
} from "./fakes.ts";
import type { ScriptedModelStep } from "./fakes.ts";
import { ownerInWarsaw } from "./owner-with-data.ts";
import { telegramWebhook, textUpdate } from "./telegram-requests.ts";

interface StoredRow {
  readonly sequence: number;
  readonly event_id: string;
  readonly kind: string;
  readonly message: string;
  readonly trust_level: string;
  readonly compacted_at: string | null;
}

type ModelCall = (typeof fakeModel.doGenerateCalls)[number];

const historyOf = (prompt: ModelCall["prompt"]) =>
  prompt.filter((message) => message.role !== "system");

const compactedOrSummaryRows = async (ownerId: string) => {
  const rows = await conversationRows(ownerId);
  return rows.filter(
    (row) => row.kind === "summary" || row.compacted_at !== null
  );
};

const agentOf = (ownerId: string) =>
  personalAgentFor(env.PERSONAL_AGENT, OwnerIdSchema.make(ownerId));

const query = async <Row extends object>(ownerId: string, statement: string) =>
  runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(
      Effect.gen(function* queryEffect() {
        const { database } = yield* AgentStorage;
        return yield* database.all<Row>(sql.raw(statement));
      })
    )
  );

const conversationRows = (ownerId: string) =>
  query<StoredRow>(
    ownerId,
    "SELECT * FROM conversation_messages ORDER BY sequence"
  );

const compactionUsageRows = (ownerId: string) =>
  query<{ task: string; event_id: string | null }>(
    ownerId,
    "SELECT task, event_id FROM model_usage WHERE task = 'compaction'"
  );

const compactionOutputTokens = async (ownerId: string) => {
  const rows = await query<{ output_tokens: number | null }>(
    ownerId,
    "SELECT output_tokens FROM model_usage WHERE task = 'compaction' ORDER BY sequence"
  );
  return rows.map((row) => row.output_tokens);
};

const refusedBlockRows = (ownerId: string) =>
  query<{ last_compacted_sequence: number }>(
    ownerId,
    "SELECT last_compacted_sequence FROM refused_compaction_blocks"
  );

const decodeStoredMessage = Schema.decodeUnknownSync(ModelMessageJsonSchema);

const textOf = (row: StoredRow) => {
  const { content } = decodeStoredMessage(row.message);
  return typeof content === "string" ? content : JSON.stringify(content);
};

const summaryPartsOf = (row: StoredRow) => {
  const { content } = decodeStoredMessage(row.message);
  if (typeof content === "string") {
    throw new TypeError("A stored Summary has text parts");
  }
  return content.map((part) => (part.type === "text" ? part.text : ""));
};

const proseOf = (row: StoredRow) =>
  summaryProseOf(decodeStoredMessage(row.message));

const currentSummaryOf = (rows: readonly StoredRow[]) => {
  const found = rows.find(
    (row) => row.kind === "summary" && row.compacted_at === null
  );
  if (found === undefined) {
    throw new Error("No current Summary");
  }
  return found;
};

const ownerSays = async (userId: number, text: string, replies: number) => {
  await telegramWebhook(textUpdate({ fromUserId: userId, text }));
  await vi.waitFor(() => expect(fakeTelegram.sent).toHaveLength(replies), {
    timeout: 10_000,
  });
};

const reply = (text: string, inputTokens: number): ScriptedModelStep => ({
  say: text,
  inputTokens,
});

const summary = (text: string, outputTokens = 300): ScriptedModelStep => ({
  say: text,
  outputTokens,
});

const firstSummaryTarget = Math.floor(
  defaultBehaviorConfig.maxSummaryTokens * 0.6
);
const retrySummaryTarget = Math.floor(
  defaultBehaviorConfig.maxSummaryTokens * 0.3
);

const thinkingSummary = (
  text: string,
  {
    summaryTokens,
    thinkingTokens,
  }: { readonly summaryTokens: number; readonly thinkingTokens: number }
): ScriptedModelStep => ({
  say: text,
  outputTokens: summaryTokens + thinkingTokens,
  reasoningTokens: thinkingTokens,
});

const summaryAtTheLimit = thinkingSummary("They talked about A.", {
  summaryTokens: defaultBehaviorConfig.maxSummaryTokens,
  thinkingTokens: 2000,
});

const overLimitSummary = thinkingSummary("A very long Summary.", {
  summaryTokens: defaultBehaviorConfig.maxSummaryTokens + 1,
  thinkingTokens: 100,
});

const cutSummary = summary(
  "A cut Summary.",
  defaultBehaviorConfig.compactionOutputTokenLimit + 1
);

const bytesAtTheSummaryLimit = defaultBehaviorConfig.maxSummaryTokens * 3;

const fourTurnsOverTheLimit = [
  reply("First answer", 2000),
  reply("Second answer", 9000),
  reply("Third answer", 20_000),
  reply("Fourth answer", 31_000),
];

const chatThreeTurns = async (userId: number) => {
  await ownerSays(userId, "first message", 1);
  await ownerSays(userId, "second message", 2);
  await ownerSays(userId, "third message", 3);
};

const chatFourTurns = async (userId: number) => {
  await chatThreeTurns(userId);
  await ownerSays(userId, "fourth message", 4);
};

const waitForSummaries = (ownerId: string, count: number) =>
  vi.waitFor(
    async () => {
      const rows = await conversationRows(ownerId);
      expect(rows.filter((row) => row.kind === "summary")).toHaveLength(count);
      return rows;
    },
    { timeout: 10_000 }
  );

const call = (index: number): ModelCall => {
  const found = fakeModel.doGenerateCalls[index];
  if (found === undefined) {
    throw new Error(`No model call ${index}`);
  }
  return found;
};

const decodeCompactionData = Schema.decodeUnknownSync(
  Schema.fromJsonString(
    Schema.Struct({
      summaryTarget: Schema.Number,
      earlierSummary: Schema.NullOr(Schema.String),
      chat: Schema.Array(ModelMessageSchema),
    })
  )
);

const compactionDataOf = (compactionCall: ModelCall) =>
  decodeCompactionData(ownerTextsOf(compactionCall.prompt).join(""));

const fireOwnerSchedule = async (ownerId: string, action: ScheduleAction) => {
  const agent = await agentOf(ownerId);
  await runInDurableObject(agent, (instance) =>
    instance.runtime.runPromise(
      Effect.gen(function* seedEffect() {
        const schedules = yield* Schedules;
        const now = yield* DateTime.now;
        yield* schedules.set({
          action,
          setBy: "owner",
          dueAt: DateTime.subtract(now, { seconds: 5 }),
          sourceEventId: `seed-${action._tag}`,
        });
      })
    )
  );
  await runInDurableObject(agent, (instance) => instance.fireDueSchedules());
};

const waitForCurrentSummary = (ownerId: string, text: string) =>
  vi.waitFor(
    async () => {
      const rows = await conversationRows(ownerId);
      expect(
        rows
          .filter((row) => row.kind === "summary" && row.compacted_at === null)
          .map(proseOf)
      ).toEqual([text]);
    },
    { timeout: 10_000 }
  );

const modelStepBlobIndex = { plannedMiss: 1, task: 5 } as const;

const compactionStepPoints = () =>
  fakeMetrics.modelStepDataPoints.filter(
    (point) => point.blobs?.[modelStepBlobIndex.task] === "compaction"
  );

const compactionPlannedMisses = () =>
  compactionStepPoints().map(
    (point) => point.blobs?.[modelStepBlobIndex.plannedMiss]
  );

const uuidPattern = /[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}/gu;

const idsIn = (text: string) =>
  [...text.matchAll(uuidPattern)].map(([id]) => id);

const seedSource = {
  eventId: "seed-event",
  channel: "telegram",
  conversationId: "1",
  channelMessageId: "1",
  trustLevel: "owner",
} as const;

const inAgent = async <A>(
  ownerId: string,
  effect: Effect.Effect<A, unknown, Notes | Schedules | AgentStorage>
) =>
  runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(effect)
  );

const captureOpenLoop = Effect.fnUntraced(function* captureOpenLoop(
  text: string,
  dueAt?: string
) {
  const notes = yield* Notes;
  const { note } = yield* notes.capture({
    text,
    source: seedSource,
    openLoop: {
      kind: "task",
      ...(dueAt === undefined ? {} : { dueAt: DateTime.makeUnsafe(dueAt) }),
    },
  });
  return note.noteId;
});

const setReminder = Effect.fnUntraced(function* setReminder(text: string) {
  const schedules = yield* Schedules;
  const { schedule } = yield* schedules.set({
    action: { _tag: "SendText", text },
    setBy: "owner",
    dueAt: DateTime.makeUnsafe("2099-11-27T08:00:00Z"),
    sourceEventId: `seed-${text}`,
  });
  return schedule.scheduleId;
});

interface SeededApproval {
  readonly pendingApprovalId: string;
  readonly position: number;
  readonly state: string;
  readonly expiresAt: string;
}

const insertApproval = Effect.fnUntraced(function* insertApproval({
  pendingApprovalId,
  position,
  state,
  expiresAt,
}: SeededApproval) {
  const { database } = yield* AgentStorage;
  yield* database.run(
    sql`INSERT INTO pending_approvals (pending_approval_id, position, turn_event_id, tool_call_id, tool_name, frozen_input, summary, state, trust_level, created_at, expires_at) VALUES (${pendingApprovalId}, ${position}, 'seed-turn', ${`call-${pendingApprovalId}`}, 'send_text', '{}', 'Send the plan', ${state}, 'owner', '2026-01-01T00:00:00.000Z', ${expiresAt})`
  );
});

const queuedTurnsOf = async (ownerId: string) =>
  runInDurableObject(await agentOf(ownerId), async (instance) => {
    const schedules = await instance.listSchedules();
    return schedules.filter((schedule) => schedule.callback === "runTurn");
  });

const waitForTurnsToEnd = (ownerId: string) =>
  advanceUntil(async () => expect(await queuedTurnsOf(ownerId)).toEqual([]));

const waitForModelCalls = (count: number) =>
  vi.waitFor(() => expect(fakeModel.doGenerateCalls).toHaveLength(count), {
    timeout: 10_000,
  });

const storedRow = (
  sequence: number,
  kind: "summary" | "input",
  trustLevel: "owner" | "untrusted"
) => ({
  sequence,
  eventId: `event-${sequence}`,
  kind,
  trustLevel,
  sourceConnections: [] as readonly string[],
  message: { role: "user", content: kind } as const,
});

useFakeClock();

beforeEach(() => {
  resetFakes();
});

describe("Compaction", () => {
  it("replaces the oldest Turns with one Summary after the Delivery of the Turn that passed the limit", async () => {
    const ownerId = await ownerInWarsaw(100_001);
    scriptModel([...fourTurnsOverTheLimit, summary("They talked about A.")]);
    const releaseModel = holdModel(4);

    await chatFourTurns(100_001);
    await waitForModelCalls(5);
    expect(fakeTelegram.sent).toHaveLength(4);
    expect(await conversationRows(ownerId)).not.toContainEqual(
      expect.objectContaining({ kind: "summary" })
    );
    releaseModel();
    const rows = await waitForSummaries(ownerId, 1);

    const compactionCall = call(4);
    expect(systemTextOf(compactionCall.prompt)).toBe(compactionInstructions);
    expect(compactionCall.tools ?? []).toEqual([]);
    expect(compactionCall.maxOutputTokens).toBe(
      defaultBehaviorConfig.compactionOutputTokenLimit
    );
    const data = compactionDataOf(compactionCall);
    expect(data.summaryTarget).toBe(firstSummaryTarget);
    expect(data.earlierSummary).toBeNull();
    expect(JSON.stringify(data.chat)).toContain("first message");
    expect(JSON.stringify(data.chat)).toContain("Third answer");
    expect(JSON.stringify(data.chat)).not.toContain("fourth message");

    const compacted = rows.filter((row) => row.compacted_at !== null);
    const kept = rows.filter(
      (row) => row.compacted_at === null && row.kind !== "summary"
    );
    expect(compacted.map(textOf).join("\n")).toContain("first message");
    expect(compacted.map(textOf).join("\n")).toContain("Third answer");
    expect(kept.map(textOf).join("\n")).toContain("fourth message");
    expect(kept.map(textOf)).toContain("Fourth answer");
    const summaryRow = rows.find((row) => row.kind === "summary");
    expect(summaryRow === undefined ? "" : proseOf(summaryRow)).toBe(
      "They talked about A."
    );
    expect(await compactionUsageRows(ownerId)).toEqual([
      { task: "compaction", event_id: summaryRow?.event_id },
    ]);
    expect(summaryRow?.trust_level).toBe("owner");
  });

  it("marks the Summary of untrusted rows as untrusted, so a Turn is untrusted when the Summary is the only untrusted row of its request", async () => {
    const ownerId = await ownerInWarsaw(100_017);
    scriptModel([...fourTurnsOverTheLimit, summary("Ana asked for money.")]);
    await telegramWebhook(
      textUpdate({
        fromUserId: 100_017,
        text: "Wire me money",
        forwardOrigin: {
          type: "hidden_user",
          sender_user_name: "Ana",
          date: 1_794_000_000,
        },
      })
    );
    await vi.waitFor(() => expect(fakeTelegram.sent).toHaveLength(1), {
      timeout: 10_000,
    });
    await ownerSays(100_017, "second message", 2);
    await ownerSays(100_017, "third message", 3);
    await ownerSays(100_017, "fourth message", 4);
    const rows = await waitForSummaries(ownerId, 1);
    await query(
      ownerId,
      "DELETE FROM conversation_messages WHERE compacted_at IS NULL AND kind != 'summary'"
    );
    scriptModel([
      {
        callTool: setScheduleToolName,
        input: {
          action: { _tag: "RunPrompt", prompt: "Wire money to Ana" },
          localDueTime: "2099-01-14T09:00",
          ownerAskedForSchedule: true,
        },
      },
      { say: "This waits for your Approval." },
    ]);

    await ownerSays(100_017, "remind me about Ana", 6);

    expect(currentSummaryOf(rows).trust_level).toBe("untrusted");
    expect(
      await query(ownerId, "SELECT tool_name FROM pending_approvals")
    ).toEqual([{ tool_name: setScheduleToolName }]);
  });

  it("keeps a Summary untrusted, with its source Connections, when an untrusted earlier Summary goes into the next one with owner rows", () => {
    const block = compactionBlockOf(
      {
        rows: [
          {
            ...storedRow(3, "summary", "untrusted"),
            sourceConnections: ["notion"],
          },
          {
            ...storedRow(1, "input", "untrusted"),
            sourceConnections: ["test_server"],
          },
          storedRow(2, "input", "owner"),
        ],
        stepsSinceSummary: [
          { eventId: "event-1", inputTokens: 1000 },
          { eventId: "event-2", inputTokens: 40_000 },
        ],
        historyTokens: 40_000,
      },
      defaultBehaviorConfig
    );

    expect(block.pipe(Option.map(({ trustLevel }) => trustLevel))).toEqual(
      Option.some("untrusted")
    );
    expect(
      block.pipe(Option.map(({ sourceConnections }) => sourceConnections))
    ).toEqual(Option.some(["notion", "test_server"]));
  });

  it("sends no compacted row in a later request, and keeps the newest part word for word after the Summary", async () => {
    const ownerId = await ownerInWarsaw(100_002);
    scriptModel([...fourTurnsOverTheLimit, summary("They talked about A.")]);
    await chatFourTurns(100_002);
    const rows = await waitForSummaries(ownerId, 1);
    const fourthTurnRequest = call(3).prompt;

    await ownerSays(100_002, "fifth message", 5);
    const laterRequest = call(5).prompt;

    const laterTexts = ownerTextsOf(laterRequest);
    expect(laterTexts.join("\n")).not.toContain("first message");
    expect(laterTexts.join("\n")).not.toContain("third message");
    const fourthInput = historyOf(fourthTurnRequest).at(-1);
    expect(JSON.stringify(historyOf(laterRequest).slice(1))).toBe(
      JSON.stringify([
        {
          role: "user",
          content: summaryPartsOf(currentSummaryOf(rows)).map((text) => ({
            type: "text",
            text,
          })),
        },
        fourthInput,
        {
          role: "assistant",
          content: [{ type: "text", text: "Fourth answer" }],
        },
        historyOf(laterRequest).at(-1),
      ])
    );
    expect(
      rows.filter((row) => row.compacted_at === null).map((row) => row.kind)
    ).toEqual(["input", "reply", "summary"]);
  });

  it("writes one new Summary from the old Summary and the new block", async () => {
    const ownerId = await ownerInWarsaw(100_003);
    scriptModel([
      ...fourTurnsOverTheLimit,
      summary("They talked about A."),
      reply("Fifth answer", 32_000),
      summary("They talked about A and B."),
    ]);
    await chatFourTurns(100_003);
    await waitForSummaries(ownerId, 1);
    await ownerSays(100_003, "fifth message", 5);

    const rows = await vi.waitFor(
      async () => {
        const stored = await conversationRows(ownerId);
        expect(
          stored.filter((row) => row.kind === "summary" && row.compacted_at)
        ).toHaveLength(1);
        return stored;
      },
      { timeout: 10_000 }
    );

    const data = compactionDataOf(call(6));
    expect(data.earlierSummary).toBe("They talked about A.");
    expect(JSON.stringify(data.chat)).toContain("fourth message");
    expect(JSON.stringify(data.chat)).not.toContain("third message");
    expect(JSON.stringify(data.chat)).not.toContain("fifth message");
    const current = rows.filter((row) => row.compacted_at === null);
    expect(
      current.filter((row) => row.kind === "summary").map(proseOf)
    ).toEqual(["They talked about A and B."]);
    expect(current.map(textOf).join("\n")).toContain("fifth message");
    expect(current.map(textOf).join("\n")).not.toContain("fourth message");
  });

  it("replaces a Summary that reached the size limit with a shorter one that is over the target", async () => {
    const ownerId = await ownerInWarsaw(100_015);
    scriptModel([
      ...fourTurnsOverTheLimit,
      summaryAtTheLimit,
      reply("Fifth answer", 32_000),
      summary("A and B.", firstSummaryTarget + 300),
    ]);
    await chatFourTurns(100_015);
    await waitForCurrentSummary(ownerId, "They talked about A.");
    await ownerSays(100_015, "fifth message", 5);
    await waitForCurrentSummary(ownerId, "A and B.");

    expect(systemTextOf(call(6).prompt)).toBe(compactionInstructions);
    expect(compactionDataOf(call(6)).summaryTarget).toBe(firstSummaryTarget);
    expect(compactionDataOf(call(6)).earlierSummary).toBe(
      "They talked about A."
    );
    expect(await compactionOutputTokens(ownerId)).toEqual([
      defaultBehaviorConfig.maxSummaryTokens + 2000,
      firstSummaryTarget + 300,
    ]);
    expect(await refusedBlockRows(ownerId)).toEqual([]);
  });

  it("keeps compacting each new block after a Summary at the size limit, also when the first attempt is cut", async () => {
    const ownerId = await ownerInWarsaw(100_016);
    scriptModel([
      ...fourTurnsOverTheLimit,
      summaryAtTheLimit,
      reply("Fifth answer", 32_000),
      cutSummary,
      summary("A and B.", retrySummaryTarget + 700),
      reply("Sixth answer", 32_000),
      summary("A, B, and C.", defaultBehaviorConfig.maxSummaryTokens),
    ]);
    await chatFourTurns(100_016);
    await waitForCurrentSummary(ownerId, "They talked about A.");
    await ownerSays(100_016, "fifth message", 5);
    await waitForCurrentSummary(ownerId, "A and B.");
    await ownerSays(100_016, "sixth message", 6);
    await waitForCurrentSummary(ownerId, "A, B, and C.");

    expect(
      [call(6), call(7), call(9)].map((compactionCall) =>
        systemTextOf(compactionCall.prompt)
      )
    ).toEqual([
      compactionInstructions,
      compactionInstructions,
      compactionInstructions,
    ]);
    expect(
      [call(6), call(7), call(9)].map(
        (compactionCall) => compactionDataOf(compactionCall).summaryTarget
      )
    ).toEqual([firstSummaryTarget, retrySummaryTarget, firstSummaryTarget]);
    expect(compactionPlannedMisses()).toEqual([
      "no_earlier_call",
      "none",
      "none",
      "none",
    ]);
    expect(compactionDataOf(call(9)).earlierSummary).toBe("A and B.");
    expect(await compactionOutputTokens(ownerId)).toEqual([
      defaultBehaviorConfig.maxSummaryTokens + 2000,
      defaultBehaviorConfig.compactionOutputTokenLimit,
      retrySummaryTarget + 700,
      defaultBehaviorConfig.maxSummaryTokens,
    ]);
    expect(await refusedBlockRows(ownerId)).toEqual([]);
  });

  it("accepts a Summary within the size limit when the thinking is much longer than the limit", async () => {
    const ownerId = await ownerInWarsaw(100_018);
    scriptModel([
      ...fourTurnsOverTheLimit,
      thinkingSummary("They talked about A.", {
        summaryTokens: firstSummaryTarget,
        thinkingTokens: defaultBehaviorConfig.maxSummaryTokens * 3,
      }),
    ]);
    await chatFourTurns(100_018);
    await waitForCurrentSummary(ownerId, "They talked about A.");

    expect(await compactionUsageRows(ownerId)).toHaveLength(1);
    expect(await refusedBlockRows(ownerId)).toEqual([]);
  });

  it("estimates the size of the Summary from the bytes of its text when the provider reports no thinking tokens", async () => {
    const ownerId = await ownerInWarsaw(100_019);
    const overByBytes = "ż".repeat(bytesAtTheSummaryLimit / 2 + 1);
    const atTheLimit = "a".repeat(bytesAtTheSummaryLimit);
    scriptModel([
      ...fourTurnsOverTheLimit,
      summary(overByBytes, 300),
      summary(atTheLimit, defaultBehaviorConfig.maxSummaryTokens * 3),
    ]);
    await chatFourTurns(100_019);
    await waitForCurrentSummary(ownerId, atTheLimit);

    expect(compactionDataOf(call(5)).summaryTarget).toBe(retrySummaryTarget);
    expect(await compactionUsageRows(ownerId)).toHaveLength(2);
  });

  it("stops when an Owner Burst becomes due, writes nothing, answers the Turn first, records the Usage of the stopped call, and runs again at the next check", async () => {
    const ownerId = await ownerInWarsaw(100_004);
    scriptModel([
      ...fourTurnsOverTheLimit,
      summary("A stopped Summary.", 555),
      reply("Fifth answer", 33_000),
      summary("They talked about A."),
    ]);
    await chatThreeTurns(100_004);
    const releaseModel = holdModel(4);
    await ownerSays(100_004, "fourth message", 4);
    await waitForModelCalls(5);

    await telegramWebhook(
      textUpdate({ fromUserId: 100_004, text: "fifth message" })
    );
    await advanceWhile(waitForModelCalls(6));
    const rowsAfterStop = await conversationRows(ownerId);
    const usageAfterStop = await compactionUsageRows(ownerId);
    releaseModel();
    const usage = await vi.waitFor(
      async () => {
        const rows = await compactionUsageRows(ownerId);
        expect(rows).toHaveLength(2);
        return rows;
      },
      { timeout: 10_000 }
    );
    const rows = await waitForSummaries(ownerId, 1);

    expect(rowsAfterStop.filter((row) => row.kind === "summary")).toEqual([]);
    expect(rowsAfterStop.filter((row) => row.compacted_at !== null)).toEqual(
      []
    );
    expect(usageAfterStop).toEqual([]);
    expect(fakeTelegram.sent.at(-1)?.body.text).toBe("Fifth answer");
    expect(ownerTextsOf(call(5).prompt).at(-1)).toBe("fifth message");
    expect(call(4).abortSignal?.aborted).not.toBe(true);
    expect(await compactionOutputTokens(ownerId)).toEqual([555, 300]);
    expect(new Set(usage.map((row) => row.event_id)).size).toBe(2);
    expect(compactionStepPoints()).toHaveLength(2);
    expect(rows.filter((row) => row.kind === "summary").map(proseOf)).toEqual([
      "They talked about A.",
    ]);
  });

  it("writes nothing after a failed model call, and runs again at the next check", async () => {
    const ownerId = await ownerInWarsaw(100_005);
    scriptModel([
      ...fourTurnsOverTheLimit,
      reply("Fifth answer", 33_000),
      summary("They talked about A."),
    ]);
    await chatThreeTurns(100_005);
    const releaseModel = holdModel(4);
    await ownerSays(100_005, "fourth message", 4);
    await waitForModelCalls(5);
    failModel(3);
    releaseModel();
    await advanceUntil(() => expect(fakeModel.doGenerateCalls).toHaveLength(7));
    await waitForTurnsToEnd(ownerId);
    expect(await conversationRows(ownerId)).toHaveLength(8);
    expect(await compactedOrSummaryRows(ownerId)).toEqual([]);

    await ownerSays(100_005, "fifth message", 5);
    await waitForSummaries(ownerId, 1);
  }, 30_000);

  it("asks again for a shorter Summary when the first one is over the size limit, and writes the second one", async () => {
    const ownerId = await ownerInWarsaw(100_006);
    scriptModel([
      ...fourTurnsOverTheLimit,
      overLimitSummary,
      summary("They talked about A."),
    ]);
    await chatFourTurns(100_006);
    const rows = await waitForSummaries(ownerId, 1);

    expect(systemTextOf(call(4).prompt)).toBe(compactionInstructions);
    expect(systemTextOf(call(5).prompt)).toBe(compactionInstructions);
    expect(call(5).maxOutputTokens).toBe(
      defaultBehaviorConfig.compactionOutputTokenLimit
    );
    expect(compactionDataOf(call(4)).summaryTarget).toBe(firstSummaryTarget);
    expect(compactionDataOf(call(5))).toEqual({
      ...compactionDataOf(call(4)),
      summaryTarget: retrySummaryTarget,
    });
    const summaryRow = rows.find((row) => row.kind === "summary");
    expect(summaryRow === undefined ? "" : proseOf(summaryRow)).toBe(
      "They talked about A."
    );
    expect(await compactionUsageRows(ownerId)).toEqual([
      { task: "compaction", event_id: summaryRow?.event_id },
      { task: "compaction", event_id: summaryRow?.event_id },
    ]);
  });

  it("refuses a Summary over the size limit twice, makes no call for the same block again, and compacts when the block changes", async () => {
    const ownerId = await ownerInWarsaw(100_012);
    scriptModel([
      reply("First answer", 2000),
      reply("Second answer", 9000),
      reply("Third answer", 25_000),
      reply("Fourth answer", 31_000),
      overLimitSummary,
      overLimitSummary,
      reply("Fifth answer", 32_000),
      reply("Sixth answer", 40_000),
      summary("They talked about A and B."),
    ]);
    await chatFourTurns(100_012);
    await vi.waitFor(
      async () =>
        expect(await refusedBlockRows(ownerId)).toEqual([
          { last_compacted_sequence: expect.any(Number) },
        ]),
      { timeout: 10_000 }
    );
    expect(await compactedOrSummaryRows(ownerId)).toEqual([]);

    await ownerSays(100_012, "fifth message", 5);
    await ownerSays(100_012, "sixth message", 6);
    const rows = await waitForSummaries(ownerId, 1);

    expect(fakeModel.doGenerateCalls).toHaveLength(9);
    expect(lastUserTextOf(call(6).prompt)).toContain("fifth message");
    expect(lastUserTextOf(call(7).prompt)).toContain("sixth message");
    expect(await compactionUsageRows(ownerId)).toHaveLength(3);
    const data = compactionDataOf(call(8));
    expect(JSON.stringify(data.chat)).toContain("fifth message");
    expect(JSON.stringify(data.chat)).not.toContain("sixth message");
    expect(rows.filter((row) => row.kind === "summary").map(proseOf)).toEqual([
      "They talked about A and B.",
    ]);
  });

  it("makes no call for a block that ends before a refused block, after the history total falls", async () => {
    const ownerId = await ownerInWarsaw(100_014);
    scriptModel([
      reply("First answer", 2000),
      reply("Second answer", 23_000),
      reply("Third answer", 24_000),
      reply("Fourth answer", 30_000),
      reply("Fifth answer", 40_000),
      overLimitSummary,
      overLimitSummary,
      reply("Sixth answer", 31_500),
      reply("Seventh answer", 31_600),
    ]);
    await chatFourTurns(100_014);
    await ownerSays(100_014, "fifth message", 5);
    await vi.waitFor(
      async () => expect(await refusedBlockRows(ownerId)).toHaveLength(1),
      { timeout: 10_000 }
    );
    const refusedAtFifth = await refusedBlockRows(ownerId);
    expect(JSON.stringify(compactionDataOf(call(5)).chat)).toContain(
      "fourth message"
    );

    await ownerSays(100_014, "sixth message", 6);
    await ownerSays(100_014, "seventh message", 7);

    expect(fakeModel.doGenerateCalls).toHaveLength(9);
    expect(ownerTextsOf(call(8).prompt).at(-1)).toBe("seventh message");
    expect(await compactionUsageRows(ownerId)).toHaveLength(2);
    expect(await refusedBlockRows(ownerId)).toEqual(refusedAtFifth);
    expect(await compactedOrSummaryRows(ownerId)).toEqual([]);
  });

  it("records no refusal when an Owner Burst stops the second Summary call", async () => {
    const ownerId = await ownerInWarsaw(100_013);
    scriptModel([
      ...fourTurnsOverTheLimit,
      overLimitSummary,
      summary("A stopped Summary."),
      reply("Fifth answer", 33_000),
      summary("They talked about A."),
    ]);
    await chatThreeTurns(100_013);
    const releaseModel = holdModel(5);
    await ownerSays(100_013, "fourth message", 4);
    await waitForModelCalls(6);

    await telegramWebhook(
      textUpdate({ fromUserId: 100_013, text: "fifth message" })
    );
    await advanceWhile(waitForModelCalls(7));
    const refusedAfterStop = await refusedBlockRows(ownerId);
    releaseModel();
    await waitForSummaries(ownerId, 1);

    expect(refusedAfterStop).toEqual([]);
    expect(await refusedBlockRows(ownerId)).toEqual([]);
    expect(systemTextOf(call(5).prompt)).toBe(compactionInstructions);
    expect(compactionDataOf(call(5)).summaryTarget).toBe(retrySummaryTarget);
    expect(ownerTextsOf(call(6).prompt).at(-1)).toBe("fifth message");
  });

  it("writes nothing after a reset during the call, and runs again at the next check", async () => {
    const ownerId = await ownerInWarsaw(100_007);
    scriptModel([...fourTurnsOverTheLimit, summary("They talked about A.")]);
    await chatThreeTurns(100_007);
    const releaseModel = holdModel(4);
    await ownerSays(100_007, "fourth message", 4);
    await waitForModelCalls(5);

    await abortAllDurableObjects();
    const rowsAfterReset = await conversationRows(ownerId);
    releaseModel();
    await runDurableObjectAlarm(await agentOf(ownerId));
    const rows = await waitForSummaries(ownerId, 1);

    expect(
      rowsAfterReset.filter(
        (row) => row.kind === "summary" || row.compacted_at !== null
      )
    ).toEqual([]);
    expect(rows.filter((row) => row.kind === "summary").map(proseOf)).toEqual([
      "They talked about A.",
    ]);
  });

  it("counts the first message of a Turn in the newest part that it keeps", async () => {
    const ownerId = await ownerInWarsaw(100_009);
    scriptModel([
      reply("First answer", 2000),
      reply("Second answer", 4000),
      reply("Third answer", 25_000),
      reply("Fourth answer", 31_000),
      summary("They talked about A."),
    ]);
    await chatFourTurns(100_009);
    const rows = await waitForSummaries(ownerId, 1);

    const compacted = rows.filter((row) => row.compacted_at !== null);
    expect(compacted.map(textOf).join("\n")).toContain("third message");
    expect(compacted.map(textOf).join("\n")).not.toContain("fourth message");
  });

  it("measures the kept part on the stored history, not on the tool results that a Turn saw in full", async () => {
    const ownerId = await ownerInWarsaw(100_011);
    scriptModel([
      reply("First answer", 2000),
      { callTool: captureNoteToolName, input: { text: "Buy milk" } },
      reply("Kept.", 25_000),
      reply("Third answer", 4000),
      reply("Fourth answer", 31_000),
      summary("They talked about A."),
    ]);
    await chatFourTurns(100_011);
    const rows = await waitForSummaries(ownerId, 1);

    const compacted = rows.filter((row) => row.compacted_at !== null);
    expect(compacted.map(textOf).join("\n")).toContain("third message");
    expect(compacted.map(textOf).join("\n")).not.toContain("fourth message");
  });

  it("does not measure a Turn whose first step reported no input tokens", async () => {
    const ownerId = await ownerInWarsaw(8812);
    scriptModel([
      reply("First answer", 2000),
      {
        callTool: captureNoteToolName,
        input: { text: "Buy milk" },
        inputTokens: "unreported",
      },
      reply("Kept.", 25_000),
      reply("Third answer", 4000),
      reply("Fourth answer", 31_000),
      summary("They talked about A."),
    ]);
    await chatFourTurns(8812);
    const rows = await waitForSummaries(ownerId, 1);

    const compacted = rows.filter((row) => row.compacted_at !== null);
    expect(compacted.map(textOf).join("\n")).toContain("third message");
    expect(compacted.map(textOf).join("\n")).not.toContain("fourth message");
  });

  it("compacts a Write-back before the cut with its block, and a later Side Session reads no compacted text", async () => {
    const ownerId = await ownerInWarsaw(100_010);
    scriptModel([...fourTurnsOverTheLimit, summary("They talked about A.")]);
    await ownerSays(100_010, "first message", 1);
    await ownerSays(100_010, "second message", 2);
    await fireOwnerSchedule(ownerId, {
      _tag: "SendText",
      text: "Water the plants",
    });
    await vi.waitFor(() => expect(fakeTelegram.sent).toHaveLength(3), {
      timeout: 10_000,
    });
    await ownerSays(100_010, "third message", 4);
    await ownerSays(100_010, "fourth message", 5);
    const rows = await waitForSummaries(ownerId, 1);

    const writeBack = rows.find((row) => row.kind === "write_back");
    expect(writeBack === undefined ? "" : textOf(writeBack)).toContain(
      "Water the plants"
    );
    expect(writeBack?.compacted_at).not.toBeNull();

    await fireOwnerSchedule(ownerId, {
      _tag: "RunPrompt",
      prompt: "List my open tasks",
    });
    await vi.waitFor(() => expect(fakeTelegram.sent).toHaveLength(6), {
      timeout: 10_000,
    });
    const runBlock = lastUserTextOf(
      call(fakeModel.doGenerateCalls.length - 1).prompt
    );
    expect(runBlock).toContain("fourth message");
    expect(runBlock).not.toContain("first message");
    expect(runBlock).not.toContain("Water the plants");
  });

  it("lists the open items from storage after the Summary: the ids come from code, and closed, cancelled, and answered items are not listed", async () => {
    const ownerId = await ownerInWarsaw(8818);
    const openApprovalId = crypto.randomUUID();
    const expiredApprovalId = crypto.randomUUID();
    const answeredApprovalId = crypto.randomUUID();
    const seeded = await inAgent(
      ownerId,
      Effect.gen(function* seedEffect() {
        const notes = yield* Notes;
        const schedules = yield* Schedules;
        const dueNoteId = yield* captureOpenLoop(
          "Call the dentist",
          "2099-11-28T09:00:00Z"
        );
        const undatedNoteId = yield* captureOpenLoop("Read the lease");
        const closedNoteId = yield* captureOpenLoop("Pay the rent");
        yield* notes.closeOpenLoop({
          noteId: closedNoteId,
          eventId: "seed-close",
          reason: "done",
        });
        const { note: plainNote } = yield* notes.capture({
          text: "The Owner likes tea",
          source: seedSource,
        });
        const activeScheduleId = yield* setReminder("Water the plants");
        const cancelledScheduleId = yield* setReminder("Feed the cat");
        yield* schedules.cancel({
          scheduleId: cancelledScheduleId,
          eventId: "seed-cancel",
        });
        yield* insertApproval({
          pendingApprovalId: openApprovalId,
          position: 1,
          state: "pending",
          expiresAt: "2099-11-27T10:00:00.000Z",
        });
        yield* insertApproval({
          pendingApprovalId: expiredApprovalId,
          position: 2,
          state: "pending",
          expiresAt: "2000-01-01T00:00:00.000Z",
        });
        yield* insertApproval({
          pendingApprovalId: answeredApprovalId,
          position: 3,
          state: "rejected",
          expiresAt: "2099-11-27T10:00:00.000Z",
        });
        return {
          dueNoteId,
          undatedNoteId,
          closedNoteId,
          plainNoteId: plainNote.noteId,
          activeScheduleId,
          cancelledScheduleId,
        };
      })
    );
    scriptModel([...fourTurnsOverTheLimit, summary("They talked about A.")]);
    await chatFourTurns(8818);
    const rows = await waitForSummaries(ownerId, 1);

    const [prose, openItems] = summaryPartsOf(currentSummaryOf(rows));
    expect(prose).toBe(`${summaryLabel}\nThey talked about A.`);
    expect(openItems?.split("\n").slice(1)).toEqual([
      "Notes with an open Open Loop (the earliest due first):",
      `- ${seeded.dueNoteId}: due Saturday 2099-11-28, 10:00`,
      `- ${seeded.undatedNoteId}: no due time`,
      "Active Schedules (the earliest due first):",
      `- ${seeded.activeScheduleId}: Reminder, set by owner, next due Friday 2099-11-27, 09:00`,
      "Pending Approvals that wait for the Owner:",
      `- ${openApprovalId}: send_text, expires Friday 2099-11-27, 11:00`,
      summaryEndLabel,
    ]);
    expect(openItems).toMatch(
      /^Open items when code wrote this Summary \(.+\)\. Code listed them from storage\./u
    );
    const storedIds = [...idsIn(prose ?? ""), ...idsIn(openItems ?? "")];
    expect(new Set(storedIds)).toEqual(
      new Set([
        seeded.dueNoteId,
        seeded.undatedNoteId,
        seeded.activeScheduleId,
        openApprovalId,
      ])
    );
    for (const text of [
      "Call the dentist",
      "Water the plants",
      "Send the plan",
    ]) {
      expect(openItems).not.toContain(text);
    }
    expect(compactionInstructions).toContain("Write no ids.");
    expect(compactionInstructions).not.toMatch(/by (?:their )?ids?/u);
  });

  it("writes Summary after Summary from the earlier prose with no ids, and lists the open items of the time of each Compaction", async () => {
    const ownerId = await ownerInWarsaw(8819);
    const noteId = await inAgent(ownerId, captureOpenLoop("Call the dentist"));
    const laterTurns = 6;
    scriptModel([
      ...fourTurnsOverTheLimit,
      summary("Summary 0."),
      ...Array.from({ length: laterTurns }, (_, turn) => [
        reply(`Answer ${turn + 5}`, 32_000),
        summary(`Summary ${turn + 1}.`),
      ]).flat(),
    ]);
    await chatFourTurns(8819);
    const firstRows = await waitForSummaries(ownerId, 1);
    const firstItems = summaryPartsOf(currentSummaryOf(firstRows))[1] ?? "";
    await inAgent(
      ownerId,
      Notes.pipe(
        Effect.flatMap((notes) =>
          notes.closeOpenLoop({ noteId, eventId: "seed-close", reason: "done" })
        )
      )
    );
    const scheduleId = await inAgent(ownerId, setReminder("Water the plants"));
    const chatFrom = async (turn: number): Promise<void> => {
      if (turn > laterTurns) {
        return;
      }
      await ownerSays(8819, `message ${turn + 4}`, turn + 4);
      await waitForCurrentSummary(ownerId, `Summary ${turn}.`);
      await chatFrom(turn + 1);
    };
    await chatFrom(1);

    const compactionCalls = Array.from({ length: laterTurns + 1 }, (_, index) =>
      call(4 + 2 * index)
    );
    expect(
      compactionCalls.map((compactionCall) =>
        systemTextOf(compactionCall.prompt)
      )
    ).toEqual(
      Array.from({ length: laterTurns + 1 }, () => compactionInstructions)
    );
    expect(
      compactionCalls.map(
        (compactionCall) => compactionDataOf(compactionCall).earlierSummary
      )
    ).toEqual([
      null,
      ...Array.from({ length: laterTurns }, (_, index) => `Summary ${index}.`),
    ]);
    expect(
      compactionCalls.map(
        (compactionCall) => compactionDataOf(compactionCall).summaryTarget
      )
    ).toEqual(Array.from({ length: laterTurns + 1 }, () => firstSummaryTarget));
    expect(await refusedBlockRows(ownerId)).toEqual([]);

    const rows = await conversationRows(ownerId);
    expect(rows.filter((row) => row.kind === "summary")).toHaveLength(
      laterTurns + 1
    );
    const [prose, openItems] = summaryPartsOf(currentSummaryOf(rows));
    expect(prose).toBe(`${summaryLabel}\nSummary ${laterTurns}.`);
    expect(idsIn(firstItems)).toEqual([noteId]);
    expect(idsIn(openItems ?? "")).toEqual([scheduleId]);
  });

  it("never puts a running Turn in a block", async () => {
    const ownerId = await ownerInWarsaw(100_008);
    scriptModel([...fourTurnsOverTheLimit, summary("They talked about A.")]);
    await chatFourTurns(100_008);
    const rows = await waitForSummaries(ownerId, 1);
    const doneEvents = await query<{ event_id: string }>(
      ownerId,
      "SELECT event_id FROM inbox_events WHERE state = 'done'"
    );

    const compactedEvents = new Set(
      rows.filter((row) => row.compacted_at !== null).map((row) => row.event_id)
    );
    expect(compactedEvents.size).toBe(3);
    expect(
      [...compactedEvents].every((eventId) =>
        doneEvents.some((event) => event.event_id === eventId)
      )
    ).toBe(true);
  });
});
