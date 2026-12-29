import { APICallError } from "ai";
import { env, runInDurableObject } from "cloudflare:test";
import { DateTime, Effect, Schema } from "effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import { ListFailedTurnsResponseSchema } from "../src/edge/operator-contract.ts";
import { Journal } from "../src/journal/journal.ts";
import type { JournalRecord } from "../src/journal/journal.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import {
  failureNoticeText,
  honestFailureText,
} from "../src/personal-agent/delivery.ts";
import { storeDueScheduleEvents } from "../src/personal-agent/due-schedule-events.ts";
import { Inbox } from "../src/personal-agent/inbox.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import type { FailureKind } from "../src/personal-agent/storage-values.ts";
import type { TurnProgress } from "../src/personal-agent/turn-progress.ts";
import { turnTimeLimitReason } from "../src/personal-agent/turn-record.ts";
import type { ScheduleAction } from "../src/schedule/schedule-action.ts";
import { Schedules } from "../src/schedule/schedules.ts";
import { TurnTraces } from "../src/tracing/turn-trace.ts";
import { advanceUntil, advanceWhile, useFakeClock } from "./fake-clock.ts";
import {
  fakeMetrics,
  fakeModel,
  fakeModelLimits,
  fakeTelegram,
  fakeTool,
  resetFakes,
  scriptModel,
} from "./fakes.ts";
import { logTextOf } from "./log-text.ts";
import {
  addOwner,
  sendToEdge,
  telegramWebhook,
  textUpdate,
} from "./telegram-requests.ts";

const ownerText = "my private words about the garden";
const serviceText = "the service repeats: my private words about the garden";

const agentOf = (ownerId: string) =>
  personalAgentFor(env.PERSONAL_AGENT, OwnerIdSchema.make(ownerId));

const inAgent = async <A, E>(
  ownerId: string,
  effect: Effect.Effect<
    A,
    E,
    Journal | Inbox | TurnProgress | TurnTraces | Schedules
  >
) =>
  runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(effect)
  );

const stateOfOnlyEvent = async (ownerId: string) =>
  runInDurableObject(
    await agentOf(ownerId),
    (_, state) =>
      state.storage.sql
        .exec<{ state: string }>("SELECT state FROM inbox_events")
        .one().state
  );

const waitForFailedEvent = (ownerId: string) =>
  vi.waitFor(
    async () => expect(await stateOfOnlyEvent(ownerId)).toBe("failed"),
    { timeout: 15_000 }
  );

const ownerSays = async (ownerId: string, userId: number) => {
  await telegramWebhook(textUpdate({ fromUserId: userId, text: ownerText }));
  await waitForFailedEvent(ownerId);
};

const consoleLines: string[] = [];

const failedTurnLines = () =>
  consoleLines.filter((line) => line.includes("Failed Turn"));

const FailedTurnLineSchema = Schema.fromJsonString(
  Schema.Struct({
    message: Schema.Literal("Failed Turn"),
    level: Schema.Literal("ERROR"),
    annotations: Schema.Record(Schema.String, Schema.Unknown),
  })
);

const logLines = () =>
  failedTurnLines().map(
    (line) => Schema.decodeUnknownSync(FailedTurnLineSchema)(line).annotations
  );

const failureBlobs = () =>
  fakeMetrics.dataPoints.flatMap((point) => {
    const [kind, result, modelId, , eventId, , failureKind] = point.blobs ?? [];
    return failureKind ? [{ kind, result, modelId, eventId, failureKind }] : [];
  });

const failuresRequest = (
  query: string,
  token: string | null = env.OPERATOR_TOKEN
) =>
  sendToEdge(
    new Request(`https://agent.test/operator/failures?${query}`, {
      headers: token === null ? {} : { Authorization: `Bearer ${token}` },
    })
  );

const failuresOf = async (ownerId: string, since?: string) => {
  const response = await failuresRequest(
    new URLSearchParams({
      ownerId,
      ...(since === undefined ? {} : { since }),
    }).toString()
  );
  const body = await response.text();
  expect(response.status).toBe(200);
  return {
    body,
    ...Schema.decodeUnknownSync(
      Schema.fromJsonString(ListFailedTurnsResponseSchema)
    )(body),
  };
};

const sentTexts = () => fakeTelegram.sent.map((message) => message.body.text);

interface ExpectedFailure {
  readonly turnKind?: string;
  readonly failureKind: FailureKind;
  readonly httpStatus?: number;
  readonly result: "model_failed" | "send_failed";
}

const expectFailureSeen = async (
  ownerId: string,
  { turnKind = "reply", failureKind, httpStatus, result }: ExpectedFailure
) => {
  const answer = await failuresOf(ownerId);
  expect(answer.failures).toHaveLength(1);
  const [failure] = answer.failures;
  const eventId = failure?.eventId ?? "";
  const traces = await inAgent(
    ownerId,
    TurnTraces.pipe(Effect.flatMap((turns) => turns.readForEvent(eventId)))
  );

  expect(failure).toMatchObject({
    turnKind,
    failureKind,
    httpStatus: httpStatus ?? null,
    modelId: "fake-reply-model",
    traceIds: traces.map((stored) => stored.sequence),
  });
  expect(logLines()).toEqual([
    {
      ownerId,
      eventId,
      turnKind,
      failureKind,
      modelId: "fake-reply-model",
      ...(httpStatus === undefined ? {} : { httpStatus }),
    },
  ]);
  expect(failureBlobs()).toEqual([
    {
      kind: "turn",
      result,
      modelId: "fake-reply-model",
      eventId,
      failureKind,
    },
  ]);
  for (const hidden of ["private words", "the service repeats", "chat not"]) {
    expect(answer.body).not.toContain(hidden);
    expect(failedTurnLines().join(",")).not.toContain(hidden);
  }
};

const failEveryModelCall = (cause: Error) =>
  vi.spyOn(fakeModel, "doGenerate").mockRejectedValue(cause);

const apiError = (statusCode: number) =>
  new APICallError({
    message: serviceText,
    url: "https://gateway.test",
    requestBodyValues: { text: ownerText },
    statusCode,
    responseBody: serviceText,
  });

const ownerSaysHello = async (ownerId: string, userId: number) => {
  await telegramWebhook(textUpdate({ fromUserId: userId, text: "hello" }));
  await vi.waitFor(async () =>
    expect(await stateOfOnlyEvent(ownerId)).toBe("done")
  );
};

const fireSchedule = async (ownerId: string, action: ScheduleAction) => {
  await runInDurableObject(await agentOf(ownerId), async (instance) => {
    await instance.runtime.runPromise(
      Effect.gen(function* seedEffect() {
        const schedules = yield* Schedules;
        yield* schedules.set({
          action,
          setBy: "owner",
          dueAt: DateTime.subtract(yield* DateTime.now, { seconds: 5 }),
          sourceEventId: "seed",
        });
        yield* storeDueScheduleEvents;
      })
    );
    await instance.runTurn();
  });
};

const addStorageTrigger = async (ownerId: string, trigger: string) => {
  await inAgent(ownerId, Inbox.pipe(Effect.flatMap((inbox) => inbox.pending)));
  await runInDurableObject(await agentOf(ownerId), (_, state) => {
    state.storage.sql.exec(`CREATE TRIGGER ${trigger} END`);
  });
};

useFakeClock();

beforeEach(() => {
  resetFakes();
  fakeTool.callClass = "Undoable";
  consoleLines.length = 0;
  for (const method of ["log", "info", "warn", "error"] as const) {
    vi.spyOn(console, method).mockImplementation((...parts: unknown[]) => {
      consoleLines.push(logTextOf(parts));
    });
  }
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Failure visibility: each failure kind", () => {
  it("shows model_timeout and tells the Owner that the model was late", async () => {
    const ownerId = await addOwner(9701);
    fakeModelLimits.attemptTimeoutMillis = 20;
    vi.spyOn(fakeModel, "doGenerate").mockImplementation(
      () => Promise.withResolvers<never>().promise
    );

    await advanceWhile(ownerSays(ownerId, 9701));

    await expectFailureSeen(ownerId, {
      failureKind: "model_timeout",
      result: "model_failed",
    });
    expect(sentTexts()).toEqual([failureNoticeText("model_timeout")]);
    expect(failureNoticeText("model_timeout")).toBe(
      `${honestFailureText} The model did not answer in time.`
    );
  });

  it("shows turn_time_limit when the model does not answer within the Turn limit", async () => {
    const ownerId = await addOwner(9791);
    fakeModelLimits.turnTimeLimitMillis = 20;
    vi.spyOn(fakeModel, "doGenerate").mockImplementation(
      () => Promise.withResolvers<never>().promise
    );

    await advanceWhile(ownerSays(ownerId, 9791));

    await expectFailureSeen(ownerId, {
      failureKind: "turn_time_limit",
      result: "model_failed",
    });
    expect(sentTexts()).toEqual([failureNoticeText("turn_time_limit")]);
    expect(failureNoticeText("turn_time_limit")).toBe(
      `${honestFailureText} It took too long, so a smaller request can help.`
    );
    const { failures } = await failuresOf(ownerId);
    const eventId = failures[0]?.eventId ?? "";
    const traces = await inAgent(
      ownerId,
      TurnTraces.pipe(Effect.flatMap((turns) => turns.readForEvent(eventId)))
    );
    expect(JSON.stringify(traces)).toContain(turnTimeLimitReason);
  });

  it("keeps a finished tool call when the Turn reaches its limit", async () => {
    const ownerId = await addOwner(9792);
    fakeModelLimits.turnTimeLimitMillis = 20;
    scriptModel([{ callTool: fakeTool.name, input: { word: "kept" } }]);
    const answerOfScript = fakeModel.doGenerate.bind(fakeModel);
    let calls = 0;
    vi.spyOn(fakeModel, "doGenerate").mockImplementation((options) => {
      calls += 1;
      return calls === 1
        ? answerOfScript(options)
        : Promise.withResolvers<never>().promise;
    });

    await telegramWebhook(textUpdate({ fromUserId: 9792, text: ownerText }));
    await vi.waitFor(() => expect(calls).toBe(2), { timeout: 4000 });
    await advanceWhile(waitForFailedEvent(ownerId));

    await expectFailureSeen(ownerId, {
      failureKind: "turn_time_limit",
      result: "model_failed",
    });
    expect(fakeTool.kept).toEqual(["kept"]);
    expect(sentTexts()).toEqual([failureNoticeText("turn_time_limit")]);

    vi.restoreAllMocks();
    fakeModelLimits.turnTimeLimitMillis =
      defaultBehaviorConfig.turnTimeLimitMillis;
    scriptModel([{ say: "Done." }]);
    await telegramWebhook(
      textUpdate({ fromUserId: 9792, text: ownerText, messageId: 78 })
    );
    await advanceUntil(() => expect(sentTexts()).toHaveLength(2));

    const nextPrompt = fakeModel.doGenerateCalls.at(-1)?.prompt ?? [];
    const partTypes = nextPrompt.flatMap((message) =>
      typeof message.content === "string"
        ? []
        : message.content.map((part) => part.type)
    );
    expect(partTypes).toEqual(
      expect.arrayContaining(["tool-call", "tool-result"])
    );
  });

  it("shows gateway_error with the HTTP status", async () => {
    const ownerId = await addOwner(160_005);
    failEveryModelCall(apiError(429));

    await advanceWhile(ownerSays(ownerId, 160_005));

    await expectFailureSeen(ownerId, {
      failureKind: "gateway_error",
      httpStatus: 429,
      result: "model_failed",
    });
    expect(sentTexts()).toEqual([honestFailureText]);
  });

  it("shows step_limit and tells the Owner to ask for less", async () => {
    const ownerId = await addOwner(9706);
    scriptModel(
      Array.from({ length: defaultBehaviorConfig.maxToolSteps }, () => ({
        callTool: fakeTool.name,
        input: { word: "loop" },
      }))
    );

    await ownerSays(ownerId, 9706);

    await expectFailureSeen(ownerId, {
      failureKind: "step_limit",
      result: "model_failed",
    });
    expect(sentTexts()).toEqual([failureNoticeText("step_limit")]);
  });

  it("shows steps_not_kept when Turn progress does not keep the finished steps", async () => {
    const ownerId = await addOwner(9708);
    await addStorageTrigger(
      ownerId,
      "refuse_progress BEFORE INSERT ON turn_progress BEGIN SELECT RAISE(ABORT, 'refused');"
    );
    scriptModel([
      { callTool: fakeTool.name, input: { word: "red" } },
      { say: "Kept red" },
    ]);

    await ownerSays(ownerId, 9708);

    await expectFailureSeen(ownerId, {
      failureKind: "steps_not_kept",
      result: "model_failed",
    });
    expect(sentTexts()).toEqual([honestFailureText]);
  });

  it("shows send_failed with the HTTP status of Telegram and sends no notice", async () => {
    const ownerId = await addOwner(9709);
    fakeTelegram.answerWith("refuse");

    await ownerSays(ownerId, 9709);

    await expectFailureSeen(ownerId, {
      failureKind: "send_failed",
      httpStatus: 400,
      result: "send_failed",
    });
    expect(sentTexts()).toHaveLength(1);
  });

  it("shows the failed send of a Reminder in the reminder metric", async () => {
    const ownerId = await addOwner(9712);
    await ownerSaysHello(ownerId, 9712);
    fakeTelegram.answerWith("refuse");

    await fireSchedule(ownerId, { _tag: "SendText", text: ownerText });

    const answer = await failuresOf(ownerId);
    expect(answer.failures).toMatchObject([
      {
        turnKind: "reminder",
        failureKind: "send_failed",
        httpStatus: 400,
        modelId: null,
      },
    ]);
    expect(answer.body).not.toContain("private words");
    expect(logLines()).toMatchObject([{ turnKind: "reminder" }]);
    expect(failureBlobs()).toMatchObject([
      { kind: "reminder", result: "delivery_failed" },
    ]);
  });
});

const entryWithNoKind = (eventId: string): JournalRecord => ({
  _tag: "TurnFailed",
  eventId,
  reason: serviceText,
});

const seedEarlierFailures = (ownerId: string, eventIds: readonly string[]) =>
  inAgent(
    ownerId,
    Effect.gen(function* seedEffect() {
      const journal = yield* Journal;
      for (const eventId of eventIds) {
        yield* journal.append(entryWithNoKind(eventId));
      }
    })
  );

describe("Failure visibility: the Operator route", () => {
  it("answers 401 without the Operator token and reads nothing", async () => {
    const ownerId = await addOwner(9720);

    const missing = await failuresRequest(`ownerId=${ownerId}`, null);
    const wrong = await failuresRequest(`ownerId=${ownerId}`, "wrong");

    expect([missing.status, wrong.status]).toEqual([401, 401]);
  });

  it("gives only the failed Turns at the since time or later, also with a time zone offset", async () => {
    const ownerId = await addOwner(9723);
    await seedEarlierFailures(ownerId, ["first"]);
    const { failures } = await failuresOf(ownerId);
    const [first] = failures;
    const justAfterFirst = DateTime.add(
      DateTime.makeUnsafe(first?.recordedAt ?? ""),
      { milliseconds: 1 }
    );
    await advanceUntil(async () =>
      expect(
        DateTime.isGreaterThan(
          await Effect.runPromise(DateTime.now),
          justAfterFirst
        )
      ).toBe(true)
    );
    await seedEarlierFailures(ownerId, ["second"]);
    const withOffset = DateTime.formatIsoOffset(
      DateTime.makeZonedUnsafe(justAfterFirst, {
        timeZone: DateTime.zoneMakeOffset(3_600_000),
      })
    );

    const answer = await failuresOf(ownerId, withOffset);

    expect(answer.failures.map((failure) => failure.eventId)).toEqual([
      "second",
    ]);
  });
});
