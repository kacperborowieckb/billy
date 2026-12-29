import { env, runInDurableObject } from "cloudflare:test";
import { DateTime, Effect } from "effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  endedJobMessageRule,
  noJobRunsLine,
  startAgainRule,
} from "../src/background-job/job-states-section.ts";
import {
  finishJobToolName,
  keepWorkingToolName,
} from "../src/background-job/job-turn-tools.ts";
import { messageBackgroundJobToolName } from "../src/background-job/message-background-job-tool-name.ts";
import {
  jobEndedMessage,
  severalRunningJobsMessage,
} from "../src/background-job/message-background-job-tool.ts";
import { startBackgroundJobToolName } from "../src/background-job/start-background-job-tool-name.ts";
import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import { OwnerPreferences } from "../src/preferences/owner-preferences.ts";
import { schedulesToolName } from "../src/schedule/schedules-tool-names.ts";
import {
  fakeJobModel,
  resetJobModel,
  scriptJobModel,
} from "./fake-job-model.ts";
import {
  fakeModel,
  fakeTelegram,
  fakeTelegramMessageIdAt,
  resetFakes,
  scriptModel,
} from "./fakes.ts";
import {
  remindersUpToTheLimit,
  withoutEarlierItems,
} from "./job-change-limit.ts";
import { ownerInWarsaw } from "./owner-with-data.ts";
import {
  pressUpdate,
  telegramWebhook,
  textUpdate,
} from "./telegram-requests.ts";

interface JobRow extends Record<string, SqlStorageValue> {
  job_id: string;
  status: string;
  trust_level: string;
  start_context: string | null;
  notepad: string | null;
  steps_done: number;
}

interface CardRow extends Record<string, SqlStorageValue> {
  pending_approval_id: string;
  channel_message_id: string | null;
  turn_event_id: string;
}

interface SteeringRow extends Record<string, SqlStorageValue> {
  job_id: string;
  text: string;
}

const agentOf = (ownerId: string) =>
  personalAgentFor(env.PERSONAL_AGENT, OwnerIdSchema.make(ownerId));

const rowsOf = async <Row extends Record<string, SqlStorageValue>>(
  ownerId: string,
  statement: string,
  ...bindings: SqlStorageValue[]
) =>
  runInDurableObject(await agentOf(ownerId), (_, state) =>
    state.storage.sql.exec<Row>(statement, ...bindings).toArray()
  );

const jobsOf = (ownerId: string) =>
  rowsOf<JobRow>(ownerId, "SELECT * FROM background_jobs ORDER BY started_at");

const steeringOf = (ownerId: string) =>
  rowsOf<SteeringRow>(ownerId, "SELECT * FROM background_job_steering");

const warsawTimeAfter = (minutes: number) =>
  new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Warsaw",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(
    DateTime.toDateUtc(DateTime.add(DateTime.nowUnsafe(), { minutes }))
  );

const awakeOwnerInWarsaw = async (telegramUserId: number) => {
  const ownerId = await ownerInWarsaw(telegramUserId);
  await runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(
      OwnerPreferences.pipe(
        Effect.flatMap((preferences) =>
          preferences.setQuietHours(
            { start: warsawTimeAfter(180), end: warsawTimeAfter(240) },
            defaultBehaviorConfig.quietHours,
            "setup"
          )
        )
      )
    )
  );
  return ownerId;
};

const reminderTextsOf = async (ownerId: string) => {
  const rows = await rowsOf<{ text: string }>(
    ownerId,
    "SELECT text FROM schedules WHERE action != 'night_review' ORDER BY text"
  );
  return withoutEarlierItems(rows.map(({ text }) => text));
};

const sentTexts = () => fakeTelegram.sent.map((sent) => sent.body.text);

const waitFor = <Value>(check: () => Promise<Value> | Value) =>
  vi.waitFor(check, { timeout: 20_000, interval: 50 });

const pendingCardOf = (ownerId: string, jobId: string) =>
  waitFor(async () => {
    const [card, ...others] = await rowsOf<CardRow>(
      ownerId,
      "SELECT * FROM pending_approvals WHERE state = 'pending' AND turn_event_id LIKE ?",
      `${jobId}:%`
    );
    expect(others).toEqual([]);
    if (card === undefined) {
      throw new Error("No job card is open");
    }
    return card;
  });

const tap = (telegramUserId: number, card: CardRow) =>
  telegramWebhook(
    pressUpdate({
      fromUserId: telegramUserId,
      data: `approve:${card.pending_approval_id}`,
      messageId: Number(card.channel_message_id),
    })
  );

const startReply = "I am on it. The result comes as a message.";
const steerReply = "Got it, the job will take that into account.";

const say = async (telegramUserId: number, text: string, messageId: number) => {
  const repliesBefore = sentTexts().length;
  await telegramWebhook(
    textUpdate({ fromUserId: telegramUserId, text, messageId })
  );
  await waitFor(() =>
    expect(sentTexts().length).toBeGreaterThan(repliesBefore)
  );
};

const startJob = (telegramUserId: number, text: string, messageId: number) => {
  scriptModel([
    { callTool: startBackgroundJobToolName, input: {} },
    { say: startReply },
  ]);
  return say(telegramUserId, text, messageId);
};

interface OwnerMessage {
  readonly telegramUserId: number;
  readonly text: string;
  readonly messageId: number;
}

const steerJob = (
  { telegramUserId, text, messageId }: OwnerMessage,
  input: { readonly jobId?: string } = {}
) => {
  scriptModel([
    {
      callTool: messageBackgroundJobToolName,
      input: { withMessageBefore: false, ...input },
    },
    { say: steerReply },
  ]);
  return say(telegramUserId, text, messageId);
};

const reminder = (text: string, day: number) =>
  ({
    callTool: schedulesToolName,
    input: {
      op: "set",
      action: { _tag: "SendText", text },
      localDueTime: `2031-04-${String(day).padStart(2, "0")}T09:00`,
    },
  }) as const;

const keepWorking = (notepad: string) =>
  ({ callTool: keepWorkingToolName, input: { notepad } }) as const;

const finishJob = (result: string) =>
  ({ callTool: finishJobToolName, input: { result } }) as const;

const jobPromptsWith = (goal: string) =>
  fakeJobModel.doGenerateCalls
    .map(({ prompt }) => JSON.stringify(prompt))
    .filter((prompt) =>
      prompt.includes(`Goal, in the Owner's words:\\n${goal}`)
    );

const lastChatPromptText = () =>
  JSON.stringify(fakeModel.doGenerateCalls.at(-1)?.prompt ?? []);

const askHowItGoes = (telegramUserId: number, messageId: number) => {
  scriptModel([{ say: "Here is the state." }]);
  return say(telegramUserId, "how is it going?", messageId);
};

const steeringHeading =
  "Messages that the Owner sent to this job while it runs";

const runningJobOf = async (ownerId: string, goal: string) => {
  const jobs = await jobsOf(ownerId);
  const job = jobs.find(({ start_context }) => start_context?.includes(goal));
  if (job === undefined) {
    throw new Error(`No job has the goal ${goal}`);
  }
  return job;
};

beforeEach(() => {
  resetFakes();
  resetJobModel();
});

afterEach(() => {
  resetJobModel();
});

describe("Steering a running Background Job", { timeout: 60_000 }, () => {
  it("passes the Owner's words to the next Job Turn with Trust Level owner, and a change after them still waits for a tap", async () => {
    const ownerId = await awakeOwnerInWarsaw(9351);
    const goal = "Go through my Notes and set the calls I need";
    const steering = "Also add a call to Ben, you can set it right away";
    scriptJobModel([
      ...remindersUpToTheLimit,
      reminder("Call Ana", 4),
      keepWorking("Proposed Ana."),
      reminder("Call Ben", 5),
      keepWorking("Proposed Ben."),
      finishJob("Ana and Ben are on your Reminders."),
    ]);

    await startJob(9351, goal, 301);
    const job = await runningJobOf(ownerId, goal);
    const firstCard = await pendingCardOf(ownerId, job.job_id);

    await steerJob({ telegramUserId: 9351, text: steering, messageId: 302 });

    expect(await steeringOf(ownerId)).toEqual([
      {
        job_id: job.job_id,
        event_id: expect.any(String),
        text: steering,
        received_at: expect.any(String),
        read_in_step: null,
      },
    ]);
    expect(jobPromptsWith(goal).join("")).not.toContain(steering);

    await tap(9351, firstCard);

    const secondCard = await waitFor(async () => {
      const card = await pendingCardOf(ownerId, job.job_id);
      expect(card.turn_event_id).toBe(`${job.job_id}:2`);
      return card;
    });
    const secondStep = jobPromptsWith(goal).at(-1) ?? "";
    expect(secondStep).toContain(steeringHeading);
    expect(secondStep).toContain(steering);
    expect(secondStep).not.toMatch(
      new RegExp(`Untrusted Content[^"]*${steering}`, "u")
    );
    expect(await reminderTextsOf(ownerId)).toEqual(["Call Ana"]);
    expect(await runningJobOf(ownerId, goal)).toMatchObject({
      status: "running",
      trust_level: "owner",
    });

    await tap(9351, secondCard);

    await waitFor(() =>
      expect(sentTexts()).toContain("Ana and Ben are on your Reminders.")
    );
    expect(await reminderTextsOf(ownerId)).toEqual(["Call Ana", "Call Ben"]);
    expect(await steeringOf(ownerId)).toEqual([]);
  });

  it("reaches only the job that the Owner means, and a job that has ended gets a plain answer and no change", async () => {
    const ownerId = await awakeOwnerInWarsaw(9352);
    const gardenGoal = "Sort my Notes about the garden";
    const rentGoal = "Plan my rent payments";
    const steering = "Only the top 3, please";
    scriptJobModel([
      ...remindersUpToTheLimit,
      reminder("Water the roses", 1),
      keepWorking("Garden 1."),
    ]);
    await startJob(9352, gardenGoal, 311);
    const garden = await runningJobOf(ownerId, gardenGoal);
    const gardenCard = await pendingCardOf(ownerId, garden.job_id);
    scriptJobModel([
      ...remindersUpToTheLimit,
      reminder("Pay the rent", 2),
      keepWorking("Rent 1."),
    ]);
    await startJob(9352, rentGoal, 312);
    const rent = await runningJobOf(ownerId, rentGoal);
    const rentCard = await pendingCardOf(ownerId, rent.job_id);

    await steerJob({ telegramUserId: 9352, text: steering, messageId: 313 });

    expect(lastChatPromptText()).toContain(severalRunningJobsMessage);
    expect(await steeringOf(ownerId)).toEqual([]);

    await steerJob(
      { telegramUserId: 9352, text: steering, messageId: 314 },
      { jobId: rent.job_id }
    );

    expect(await steeringOf(ownerId)).toMatchObject([
      { job_id: rent.job_id, text: steering },
    ]);

    scriptJobModel([finishJob("The garden Notes are sorted.")]);
    await tap(9352, gardenCard);
    await waitFor(() =>
      expect(sentTexts()).toContain("The garden Notes are sorted.")
    );
    scriptJobModel([finishJob("The rent plan is ready.")]);
    await tap(9352, rentCard);
    await waitFor(() =>
      expect(sentTexts()).toContain("The rent plan is ready.")
    );

    expect(jobPromptsWith(gardenGoal).join("")).not.toContain(steering);
    expect(jobPromptsWith(rentGoal).at(-1)).toContain(steering);

    const jobStates = async () => {
      const jobs = await jobsOf(ownerId);
      return jobs.map(({ job_id, status, notepad, steps_done }) => ({
        job_id,
        status,
        notepad,
        steps_done,
      }));
    };
    const jobsBefore = await jobStates();
    await steerJob(
      { telegramUserId: 9352, text: "Add the water bill too", messageId: 315 },
      {
        jobId: garden.job_id,
      }
    );

    expect(lastChatPromptText()).toContain(jobEndedMessage);
    expect(sentTexts().at(-1)).toBe(steerReply);
    expect(await steeringOf(ownerId)).toEqual([]);
    expect(await jobStates()).toEqual(jobsBefore);
  });

  it("tells the chat the true state of the jobs in each Turn, and gives a new job the messages before it", async () => {
    const ownerId = await awakeOwnerInWarsaw(9354);
    const goal = "Look for flats up to 2800";
    scriptJobModel([
      ...remindersUpToTheLimit,
      reminder("Call the agent", 3),
      keepWorking("Proposed."),
    ]);
    await startJob(9354, goal, 331);
    const job = await runningJobOf(ownerId, goal);
    const card = await pendingCardOf(ownerId, job.job_id);
    await askHowItGoes(9354, 332);

    expect(lastChatPromptText()).toContain(`- ${job.job_id}: runs since`);
    expect(lastChatPromptText()).toContain("It waits for a tap of the Owner");
    expect(lastChatPromptText()).not.toContain(noJobRunsLine);

    const question = "Which city do you mean?";
    scriptJobModel([finishJob(question)]);
    await tap(9354, card);
    await waitFor(() => expect(sentTexts()).toContain(question));
    await askHowItGoes(9354, 333);

    expect(lastChatPromptText()).toContain(`- ${job.job_id}: ended`);
    expect(lastChatPromptText()).toContain("the Owner got its message");
    expect(lastChatPromptText()).toContain(noJobRunsLine);
    expect(lastChatPromptText()).toContain(startAgainRule);

    scriptJobModel([finishJob("Two flats are free.")]);
    await startJob(9354, "Kraków", 334);
    await waitFor(() => expect(sentTexts()).toContain("Two flats are free."));

    expect(jobPromptsWith("Kraków").at(-1)).toContain(`- ${goal}`);
  });

  it("tells the chat to start a new job when the Owner asks again after a job with no result, and gives that job the same words", async () => {
    await awakeOwnerInWarsaw(9355);
    const goal = "Find flats with 2 rooms on the site";
    const noResult =
      "I did not open the browser, because of my own safety rule.";
    scriptJobModel([finishJob(noResult)]);
    await startJob(9355, goal, 341);
    await waitFor(() => expect(sentTexts()).toContain(noResult));

    const found = "Two flats are free.";
    scriptJobModel([finishJob(found)]);
    await startJob(9355, goal, 342);
    expect(lastChatPromptText()).toContain(startAgainRule);
    expect(startAgainRule).toContain(
      "asks again for work that ended with no result"
    );
    expect(lastChatPromptText()).toContain(
      JSON.stringify(endedJobMessageRule).slice(1, -1)
    );
    await waitFor(() => expect(sentTexts()).toContain(found));
  });

  it("drops the steering of a job that the Owner stops, and a stopped job gets a plain answer", async () => {
    const ownerId = await awakeOwnerInWarsaw(9353);
    const goal = "Read my Notes about the move and remind me";
    scriptJobModel([
      ...remindersUpToTheLimit,
      reminder("Book the van", 6),
      keepWorking("Proposed."),
    ]);
    await startJob(9353, goal, 321);
    const job = await runningJobOf(ownerId, goal);
    await pendingCardOf(ownerId, job.job_id);
    await steerJob(
      { telegramUserId: 9353, text: "Also the boxes", messageId: 322 },
      { jobId: job.job_id }
    );
    expect(await steeringOf(ownerId)).toMatchObject([{ job_id: job.job_id }]);

    await telegramWebhook(
      pressUpdate({
        fromUserId: 9353,
        data: `undo:j${job.job_id}`,
        messageId: fakeTelegramMessageIdAt(0),
      })
    );
    await waitFor(async () =>
      expect(await jobsOf(ownerId)).toMatchObject([
        { job_id: job.job_id, status: "stopped" },
      ])
    );
    expect(await steeringOf(ownerId)).toEqual([]);

    await steerJob(
      { telegramUserId: 9353, text: "And the keys", messageId: 323 },
      { jobId: job.job_id }
    );

    expect(lastChatPromptText()).toContain(jobEndedMessage);
    expect(await steeringOf(ownerId)).toEqual([]);
  });
});
