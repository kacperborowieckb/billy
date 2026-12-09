import { env, introspectWorkflow, runInDurableObject } from "cloudflare:test";
import { DateTime, Effect } from "effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ownerWaitStepName } from "../src/background-job/background-job-workflow.ts";
import { jobCardsText } from "../src/background-job/job-turn-commit.ts";
import {
  finishJobToolName,
  keepWorkingToolName,
} from "../src/background-job/job-turn-tools.ts";
import { startBackgroundJobToolName } from "../src/background-job/start-background-job-tool-name.ts";
import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import { OwnerPreferences } from "../src/preferences/owner-preferences.ts";
import { setScheduleToolName } from "../src/schedule/set-schedule-tool.ts";
import {
  fakeJobModel,
  resetJobModel,
  scriptJobModel,
} from "./fake-job-model.ts";
import { fakeModel, fakeTelegram, resetFakes, scriptModel } from "./fakes.ts";
import { ownerInWarsaw } from "./owner-with-data.ts";
import {
  pressUpdate,
  telegramWebhook,
  textUpdate,
} from "./telegram-requests.ts";

interface JobRow extends Record<string, SqlStorageValue> {
  job_id: string;
  workflow_instance_id: string;
  status: string;
  trust_level: string;
  steps_done: number;
}

interface ApprovalRow extends Record<string, SqlStorageValue> {
  pending_approval_id: string;
  turn_event_id: string;
  kind: string;
  state: string;
  channel_message_id: string | null;
  proposal: string | null;
  summary: string | null;
  origin: string;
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
  rowsOf<JobRow>(ownerId, "SELECT * FROM background_jobs");

const approvalsOf = (ownerId: string) =>
  rowsOf<ApprovalRow>(
    ownerId,
    "SELECT * FROM pending_approvals ORDER BY position"
  );

const reminderTextsOf = async (ownerId: string) => {
  const rows = await rowsOf<{ text: string }>(
    ownerId,
    "SELECT text FROM schedules ORDER BY text"
  );
  return rows.map(({ text }) => text);
};

const isoAfter = (duration: Partial<DateTime.DateTime.PartsForMath>) =>
  DateTime.formatIso(DateTime.add(DateTime.nowUnsafe(), duration));

const twoDigits = (value: number) => String(value).padStart(2, "0");

const warsawTimeAfter = (minutes: number) => {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Warsaw",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(
    DateTime.toDateUtc(DateTime.add(DateTime.nowUnsafe(), { minutes }))
  );
  const valueOf = (type: string) =>
    Number(parts.find((part) => part.type === type)?.value ?? 0);
  return `${twoDigits(valueOf("hour"))}:${twoDigits(valueOf("minute"))}`;
};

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

const sentTexts = () => fakeTelegram.sent.map((sent) => sent.body.text);

const waitFor = <Value>(check: () => Promise<Value> | Value) =>
  vi.waitFor(check, { timeout: 20_000, interval: 50 });

const theOnlyJob = async (ownerId: string) => {
  const [job, ...others] = await jobsOf(ownerId);
  expect(others).toEqual([]);
  if (job === undefined) {
    throw new Error("No Background Job was started");
  }
  return job;
};

const instanceExists = async (instanceId: string) => {
  try {
    const instance = await env.BACKGROUND_JOBS.get(instanceId);
    await instance.status();
    return true;
  } catch {
    return false;
  }
};

const startReply = "I am on it. The result comes as a message.";

const startJobInChat = (telegramUserId: number, text: string) => {
  scriptModel([
    { callTool: startBackgroundJobToolName, input: {} },
    { say: startReply },
  ]);
  return telegramWebhook(textUpdate({ fromUserId: telegramUserId, text }));
};

const reminder = (text: string, day: number) =>
  ({
    callTool: setScheduleToolName,
    input: {
      action: { _tag: "SendText", text },
      localDueTime: `2031-03-${String(day).padStart(2, "0")}T09:00`,
    },
  }) as const;

const keepWorking = (notepad: string) =>
  ({ callTool: keepWorkingToolName, input: { notepad } }) as const;

const finishJob = (result: string) =>
  ({ callTool: finishJobToolName, input: { result } }) as const;

const openCard = (ownerId: string, kind: string) =>
  waitFor(async () => {
    const [card, ...others] = await approvalsOf(ownerId);
    expect(others).toEqual([]);
    expect(card).toMatchObject({ kind, state: "pending" });
    if (card === undefined) {
      throw new Error("No job card is open");
    }
    return card;
  });

const tap = (
  telegramUserId: number,
  answer: "approve" | "reject",
  card: ApprovalRow
) =>
  telegramWebhook(
    pressUpdate({
      fromUserId: telegramUserId,
      data: `${answer}:${card.pending_approval_id}`,
      messageId: Number(card.channel_message_id),
    })
  );

const lastJobPromptText = () =>
  JSON.stringify(fakeJobModel.doGenerateCalls.at(-1)?.prompt ?? []);

const actionItems = [1, 2, 3, 4, 5].map((item) => `Action item ${item}`);

beforeEach(() => {
  resetFakes();
  resetJobModel();
});

afterEach(() => {
  resetJobModel();
});

describe("A Background Job that proposes changes", { timeout: 60_000 }, () => {
  it("sends one Batch card for five Reminders, sets none before the tap and all five after it, also in a trusted job with the Owner's own words, and the next Job Turn sees the outcomes", async () => {
    const ownerId = await awakeOwnerInWarsaw(9201);
    scriptJobModel([
      ...actionItems.map((text, index) => reminder(text, index + 1)),
      keepWorking("Proposed five Reminders."),
      finishJob("The five action items are Reminders now."),
    ]);

    await startJobInChat(
      9201,
      `Tonight, set Reminders for: ${actionItems.join(", ")}`
    );

    const card = await openCard(ownerId, "batch");
    expect(JSON.parse(card.origin)).toMatchObject({
      _tag: "BackgroundJobRun",
      stepNumber: 1,
    });
    expect(sentTexts()).toEqual([
      startReply,
      jobCardsText,
      expect.stringContaining("These wait for your Approval:"),
    ]);
    expect(await reminderTextsOf(ownerId)).toEqual([]);
    const parked = await theOnlyJob(ownerId);
    expect(parked).toMatchObject({
      status: "running",
      trust_level: "owner",
      steps_done: 1,
    });
    const modelCallsBeforeTap = fakeModel.doGenerateCalls.length;

    await tap(9201, "approve", card);

    await waitFor(() =>
      expect(sentTexts()).toContain("The five action items are Reminders now.")
    );
    expect(await reminderTextsOf(ownerId)).toEqual(actionItems);
    expect(fakeModel.doGenerateCalls).toHaveLength(modelCallsBeforeTap);
    const prompt = lastJobPromptText();
    expect(prompt).toContain("Outcomes of the calls of earlier steps:");
    expect(prompt.match(/: done/gu)).toHaveLength(5);
    await waitFor(async () =>
      expect(await theOnlyJob(ownerId)).toMatchObject({
        status: "done",
        steps_done: 2,
      })
    );
  });

  it("stays parked while the Owner does not answer, and resumes after a tap that comes days later", async () => {
    await using workflows = await introspectWorkflow(env.BACKGROUND_JOBS);
    await workflows.modifyAll(async (modifier) => {
      await modifier.forceEventTimeout({ name: ownerWaitStepName(1, 1) });
    });
    const ownerId = await awakeOwnerInWarsaw(9202);
    scriptJobModel([
      reminder("Call the insurer", 2),
      keepWorking("Proposed one Reminder."),
      finishJob("The Reminder is set."),
    ]);

    await startJobInChat(9202, "Read my Notes and remind me what to do");
    const card = await openCard(ownerId, "approval");
    await rowsOf(
      ownerId,
      "UPDATE pending_approvals SET created_at = ?, expires_at = ?",
      isoAfter({ days: -6 }),
      isoAfter({ days: 1 })
    );
    await scheduler.wait(500);
    expect(await theOnlyJob(ownerId)).toMatchObject({
      status: "running",
      steps_done: 1,
    });
    expect(sentTexts()).toEqual([
      startReply,
      jobCardsText,
      expect.stringContaining("This waits for your Approval:"),
    ]);

    await tap(9202, "approve", card);

    await waitFor(() => expect(sentTexts()).toContain("The Reminder is set."));
    expect(await reminderTextsOf(ownerId)).toEqual(["Call the insurer"]);
  });

  it("finishes after its card expires, and its result names the call that did not run", async () => {
    const ownerId = await awakeOwnerInWarsaw(9203);
    scriptJobModel([
      reminder("Pay the rent", 3),
      keepWorking("Proposed the rent Reminder."),
      finishJob("I read your Notes. The rent Reminder is not set."),
    ]);

    await startJobInChat(9203, "Go through my Notes and set what I need");
    await openCard(ownerId, "approval");
    await rowsOf(
      ownerId,
      "UPDATE pending_approvals SET expires_at = ?",
      isoAfter({ seconds: -1 })
    );
    await runInDurableObject(await agentOf(ownerId), (instance) =>
      instance.fireDueSchedules()
    );

    const result = await waitFor(() => {
      const sent = sentTexts().find((text) => text?.startsWith("I read"));
      expect(sent).toBeDefined();
      return sent ?? "";
    });
    expect(result).toContain(
      "I read your Notes. The rent Reminder is not set."
    );
    expect(result).toContain(
      "Not done, because the card expired before you answered:"
    );
    expect(result).toContain("Pay the rent");
    expect(lastJobPromptText()).toContain(": expired");
    expect(await approvalsOf(ownerId)).toMatchObject([{ state: "expired" }]);
    expect(await reminderTextsOf(ownerId)).toEqual([]);
  });

  it("drafts the calls of a retried Job Turn again, so one card holds each call once and a tap sets one Reminder", async () => {
    await using workflows = await introspectWorkflow(env.BACKGROUND_JOBS);
    await workflows.modifyAll(async (modifier) => {
      await modifier.disableRetryDelays();
    });
    const ownerId = await awakeOwnerInWarsaw(9204);
    scriptJobModel([
      reminder("Call Ana", 4),
      { say: "The step crashes before its checkpoint." },
      reminder("Call Ana", 4),
      keepWorking("Proposed the Reminder for Ana."),
      finishJob("Ana is on your Reminders."),
    ]);

    await startJobInChat(9204, "Plan my calls for next week");

    const card = await openCard(ownerId, "approval");
    const job = await theOnlyJob(ownerId);
    expect(card.turn_event_id).toBe(`${job.job_id}:1`);
    await tap(9204, "approve", card);
    await tap(9204, "approve", card);

    await waitFor(() =>
      expect(sentTexts()).toContain("Ana is on your Reminders.")
    );
    expect(await reminderTextsOf(ownerId)).toEqual(["Call Ana"]);
    expect(await approvalsOf(ownerId)).toMatchObject([{ state: "executed" }]);
  });

  it("ends with its result and the card of the calls that still wait, and a later tap runs them with no reply Turn", async () => {
    const ownerId = await awakeOwnerInWarsaw(9205);
    scriptJobModel([
      reminder("Water the plants", 5),
      finishJob("I propose one Reminder for the plants."),
    ]);

    await startJobInChat(9205, "Make a plan for my plants");

    const card = await openCard(ownerId, "approval");
    expect(sentTexts()).toEqual([
      startReply,
      "I propose one Reminder for the plants.",
      expect.stringContaining("This waits for your Approval:"),
    ]);
    const job = await waitFor(async () => {
      const ended = await theOnlyJob(ownerId);
      expect(ended.status).toBe("done");
      return ended;
    });
    await waitFor(async () =>
      expect(await instanceExists(job.workflow_instance_id)).toBe(false)
    );
    const modelCallsBeforeTap = fakeModel.doGenerateCalls.length;

    await tap(9205, "approve", card);

    await waitFor(async () =>
      expect(await reminderTextsOf(ownerId)).toEqual(["Water the plants"])
    );
    await scheduler.wait(300);
    expect(fakeModel.doGenerateCalls).toHaveLength(modelCallsBeforeTap);
    expect(sentTexts()).toHaveLength(3);
  });
});
