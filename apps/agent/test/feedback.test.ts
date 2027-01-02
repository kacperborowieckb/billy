import { env, runInDurableObject } from "cloudflare:test";
import { DateTime, Option } from "effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { finishJobToolName } from "../src/background-job/job-turn-tools.ts";
import { startBackgroundJobToolName } from "../src/background-job/start-background-job-tool-name.ts";
import {
  feedbackAnsweredText,
  feedbackQuestionText,
  feedbackSavedText,
} from "../src/feedback/feedback-text.ts";
import type {
  LabFeedbackList,
  OpenedLabRun,
} from "../src/lab/lab-run-schema.ts";
import { runTraceRetentionWhenDue } from "../src/tracing/trace-retention.ts";
import { scriptJobModel } from "./fake-job-model.ts";
import {
  fakeBurstWait,
  fakeModel,
  fakeTelegram,
  fakeTelegramMessageIdAt,
  fakeTraceRetention,
  resetFakes,
  scriptModel,
} from "./fakes.ts";
import { agentOf, execute, rowsOf } from "./forget-test-agent.ts";
import { labRequest, labRunsOf, openLabRun } from "./lab-routes.ts";
import { operatorRequest, ownerWhoJoined } from "./owner-who-joined.ts";
import { addOwner, telegramWebhook, textUpdate } from "./telegram-requests.ts";
import { onlyTheRetentionAlarm } from "./trace-retention-alarm.ts";
import { jobMessagesSent, turnsEnd } from "./turns-end.ts";

const sentTexts = () => fakeTelegram.sent.map(({ body }) => body.text);

const writes = async (
  userId: number,
  text: string,
  replyToMessageId?: number
) => {
  const sent = fakeTelegram.sent.length;
  await telegramWebhook(
    textUpdate({
      fromUserId: userId,
      text,
      ...(replyToMessageId === undefined ? {} : { replyToMessageId }),
    })
  );
  await vi.waitFor(
    () => expect(fakeTelegram.sent.length).toBeGreaterThan(sent),
    { timeout: 10_000 }
  );
};

interface Chat {
  readonly ownerId: string;
  readonly userId: number;
}

const chats = async (
  { ownerId, userId }: Chat,
  text: string,
  answer: string
) => {
  scriptModel([{ say: answer }]);
  await writes(userId, text);
  await turnsEnd(ownerId);
  return fakeTelegramMessageIdAt(fakeTelegram.sent.length - 1);
};

const feedbackOf = async (ownerId: string) => {
  const response = await operatorRequest(
    `/operator/lab/feedback?ownerId=${ownerId}`
  );
  const { feedback } = await response.json<LabFeedbackList>();
  return feedback;
};

const closes = (ownerId: string, feedbackId: string) =>
  operatorRequest(
    `/operator/lab/feedback/close?${new URLSearchParams({ ownerId, feedback: feedbackId })}`,
    { method: "POST" }
  );

const answersOfRuns = async (ownerId: string) => {
  const [feedback] = await feedbackOf(ownerId);
  const opened = await Promise.all(
    (feedback?.runs ?? []).map(({ id }) => openLabRun(ownerId, id))
  );
  return opened.map(({ ownerGot }) => ownerGot.text);
};

const feedbackIdOf = async (ownerId: string) => {
  const [feedback] = await feedbackOf(ownerId);
  return feedback?.feedbackId ?? "";
};

const longAgo = DateTime.formatIso(
  DateTime.subtract(DateTime.nowUnsafe(), {
    days: fakeTraceRetention.days + 1,
  })
);

const runsRetention = async (ownerId: string) => {
  await execute(ownerId, ["DELETE FROM trace_retention_runs"]);
  return runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(
      runTraceRetentionWhenDue({
        days: fakeTraceRetention.days,
        retryNotBefore: Option.none(),
      })
    )
  );
};

beforeEach(resetFakes);

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("/feedback", () => {
  it("keeps the words with the run of the message that it answers and the runs before it, and no later run", async () => {
    const userId = 1_390_001;
    const ownerId = await addOwner(userId);
    await chats({ ownerId, userId }, "when is the dentist?", "Thursday");
    const wrong = await chats(
      { ownerId, userId },
      "move it",
      "Moved to Monday"
    );
    await chats({ ownerId, userId }, "what's next?", "Nothing today");
    const calls = fakeModel.doGenerateCalls.length;

    await writes(userId, "/feedback I said Friday\nask me next time", wrong);

    expect(sentTexts().at(-1)).toBe(feedbackSavedText);
    expect(fakeModel.doGenerateCalls).toHaveLength(calls);
    expect(await feedbackOf(ownerId)).toMatchObject([
      { words: "I said Friday\nask me next time" },
    ]);
    expect(await answersOfRuns(ownerId)).toEqual([
      "Moved to Monday",
      "Thursday",
    ]);
  });

  it("asks for the words, takes only the next message, and hides both from the model", async () => {
    const userId = 1_390_002;
    const ownerId = await addOwner(userId);
    await chats({ ownerId, userId }, "hi", "Hello!");

    await writes(userId, "/feedback");
    await writes(userId, "/feedback");
    expect(sentTexts().at(-1)).toBe(feedbackQuestionText);
    await writes(userId, "way too cheerful");
    expect(sentTexts().at(-1)).toBe(feedbackAnsweredText);
    await chats({ ownerId, userId }, "what's up?", "Not much");

    expect(await feedbackOf(ownerId)).toMatchObject([
      { words: "way too cheerful", runs: [{ outcome: "replied" }] },
      { words: null },
    ]);
    const lastPrompt = JSON.stringify(fakeModel.doGenerateCalls.at(-1)?.prompt);
    expect(lastPrompt).toContain("what's up?");
    expect(lastPrompt).not.toContain("cheerful");
    expect(lastPrompt).not.toContain("/feedback");
  });

  it("keeps both of two messages that answer the question at the same time", async () => {
    const userId = 1_390_006;
    const ownerId = await addOwner(userId);
    await writes(userId, "/feedback");

    await Promise.all([
      telegramWebhook(textUpdate({ fromUserId: userId, text: "too long" })),
      telegramWebhook(textUpdate({ fromUserId: userId, text: "too late" })),
    ]);
    await turnsEnd(ownerId);

    const [feedback] = await feedbackOf(ownerId);
    const unread = await rowsOf(
      ownerId,
      "SELECT text FROM inbox_events WHERE text LIKE 'too %'"
    );
    const kept = [
      ...(feedback?.words?.split("\n") ?? []),
      ...unread.map(({ text }) => text),
    ];
    expect(kept.toSorted()).toEqual(["too late", "too long"]);
  });

  it("is about the run that answered a Burst when it replies to a later message of the Burst", async () => {
    const userId = 1_390_007;
    const ownerId = await addOwner(userId);
    scriptModel([{ say: "Both noted" }]);
    fakeBurstWait.quietMillis = 400;
    fakeBurstWait.maxWaitMillis = 5000;
    await telegramWebhook(
      textUpdate({ fromUserId: userId, text: "buy milk", messageId: 501 })
    );
    await telegramWebhook(
      textUpdate({ fromUserId: userId, text: "and eggs", messageId: 502 })
    );
    await vi.waitFor(() => expect(sentTexts()).toContain("Both noted"), {
      timeout: 10_000,
    });
    await turnsEnd(ownerId);

    await writes(userId, "/feedback no need to say it", 502);

    expect(await answersOfRuns(ownerId)).toEqual(["Both noted"]);
  });

  it("is about the job when it replies to the result of the job after other work", async () => {
    const userId = 1_390_009;
    const ownerId = await addOwner(userId);
    scriptJobModel([
      { callTool: finishJobToolName, input: { result: "Nine trains" } },
    ]);
    scriptModel([
      { callTool: startBackgroundJobToolName, input: {} },
      { say: "On it" },
    ]);
    await writes(userId, "list the trains");
    await vi.waitFor(() => expect(sentTexts()).toContain("Nine trains"), {
      timeout: 20_000,
    });
    await jobMessagesSent(ownerId);
    const result = fakeTelegramMessageIdAt(sentTexts().indexOf("Nine trains"));
    await chats({ ownerId, userId }, "thanks", "Sure");

    await writes(userId, "/feedback one is missing", result);

    const [feedback] = await feedbackOf(ownerId);
    expect(feedback?.runs[0]?.kind).toContain("job");
  });

  it("takes no answer after another command", async () => {
    const userId = 1_390_010;
    const ownerId = await addOwner(userId);
    await writes(userId, "/feedback");
    await writes(userId, "/pause");

    await chats({ ownerId, userId }, "buy milk", "Noted");

    expect(sentTexts().at(-1)).toBe("Noted");
    expect(await feedbackOf(ownerId)).toMatchObject([{ words: null }]);
  });

  it("leaves the next message alone when the question did not reach the Owner", async () => {
    const userId = 1_390_008;
    const ownerId = await addOwner(userId);
    fakeTelegram.answerWith("refuse");
    await telegramWebhook(
      textUpdate({ fromUserId: userId, text: "/feedback" })
    );
    await turnsEnd(ownerId);
    fakeTelegram.answerWith("confirm");

    await chats({ ownerId, userId }, "buy milk", "Noted");

    expect(sentTexts().at(-1)).toBe("Noted");
    expect(await feedbackOf(ownerId)).toMatchObject([{ words: null }]);
  });

  it("leaves a message alone when the question is old", async () => {
    const userId = 1_390_003;
    const ownerId = await addOwner(userId);
    await writes(userId, "/feedback");
    await execute(ownerId, [`UPDATE feedback SET answer_until = '${longAgo}'`]);

    await chats({ ownerId, userId }, "buy milk", "Noted");

    expect(sentTexts().at(-1)).toBe("Noted");
    expect(await feedbackOf(ownerId)).toMatchObject([{ words: null }]);
  });

  it("opens only the attached runs of an invited Owner, until the feedback is closed", async () => {
    const userId = 1_390_004;
    const ownerId = await ownerWhoJoined(userId);
    await turnsEnd(ownerId);
    await chats({ ownerId, userId }, "hi", "Hello!");
    await writes(userId, "/feedback too loud");
    await chats({ ownerId, userId }, "a private thing", "Okay");

    const [feedback] = await feedbackOf(ownerId);
    const attached = feedback?.runs[0]?.id ?? "";
    const statusOfRun = async (run: string) => {
      const { status } = await labRequest("run", { ownerId, run });
      return status;
    };
    const opened = await labRequest("run", { ownerId, run: attached });
    const { ownerGot } = await opened.json<OpenedLabRun>();
    expect(ownerGot.text).toBe("Hello!");
    const [later] = await rowsOf<{ sequence: number }>(
      ownerId,
      "SELECT max(sequence) AS sequence FROM turn_traces"
    );
    expect(await statusOfRun(`trace-${later?.sequence}`)).toBe(403);
    await execute(ownerId, [
      `UPDATE feedback SET event_ids = json_insert(event_ids, '$[#]', (SELECT event_id FROM turn_traces WHERE sequence = ${later?.sequence}))`,
    ]);
    expect(await statusOfRun(`trace-${later?.sequence}`)).toBe(403);
    const list = await labRequest("runs", { ownerId });
    expect(list.status).toBe(403);

    const closed = await closes(ownerId, feedback?.feedbackId ?? "");
    expect(closed.status).toBe(200);
    expect(await statusOfRun(attached)).toBe(403);
  });

  it("refuses a read and a close with a wrong token", async () => {
    const statuses = await Promise.all(
      (
        [
          ["GET", "/operator/lab/feedback?ownerId=x"],
          ["POST", "/operator/lab/feedback/close?ownerId=x&feedback=y"],
        ] as const
      ).map(async ([method, path]) => {
        const { status } = await operatorRequest(path, {
          method,
          token: `${env.OPERATOR_TOKEN}-wrong`,
        });
        return status;
      })
    );

    expect(statuses).toEqual([401, 401]);
  });

  it("keeps its runs and their sent chat after the Trace retention, until it is closed", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(longAgo) });
    const userId = 1_390_005;
    const ownerId = await addOwner(userId);
    await chats({ ownerId, userId }, "first", "One");
    await chats({ ownerId, userId }, "second", "Two");
    await writes(userId, "/feedback wrong number");
    await chats({ ownerId, userId }, "third", "Three");
    await execute(ownerId, [
      `UPDATE conversation_messages SET compacted_at = '${longAgo}'`,
    ]);
    vi.useRealTimers();

    await runsRetention(ownerId);

    expect(await answersOfRuns(ownerId)).toEqual(["Two", "One"]);
    const [feedback] = await feedbackOf(ownerId);
    const about = feedback?.runs[0]?.id ?? "";
    const { request } = await openLabRun(ownerId, about);
    expect(request).toMatchObject({
      state: "kept",
      moment: {
        messages: expect.arrayContaining([
          expect.objectContaining({ section: "conversation_rows", marks: [] }),
        ]),
      },
    });
    expect(await onlyTheRetentionAlarm(ownerId)).toEqual([]);

    await closes(ownerId, await feedbackIdOf(ownerId));
    const alarm = await runInDurableObject(
      await agentOf(ownerId),
      (_, { storage }) => storage.getAlarm()
    );
    expect(alarm).not.toBeNull();
    await runsRetention(ownerId);
    expect(await labRunsOf(ownerId)).toEqual([]);
  });
});
