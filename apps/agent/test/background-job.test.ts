import { env, introspectWorkflow, runInDurableObject } from "cloudflare:test";
import { Effect, Schema } from "effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { jobReceiptLead } from "../src/background-job/job-receipt.ts";
import { textThatAsksForEnding } from "../src/background-job/job-turn-context.ts";
import {
  finishJobToolName,
  keepWorkingToolName,
} from "../src/background-job/job-turn-tools.ts";
import { startBackgroundJobToolName } from "../src/background-job/start-background-job-tool-name.ts";
import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import { ListNewestTracesResponseSchema } from "../src/edge/operator-contract.ts";
import { Notes } from "../src/notes/notes.ts";
import { searchNotesToolName } from "../src/notes/search-notes-tool.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import { OwnerPreferences } from "../src/preferences/owner-preferences.ts";
import {
  fakeJobModel,
  holdJobModel,
  resetJobModel,
  scriptJobModel,
} from "./fake-job-model.ts";
import { fakeTelegram, resetFakes, scriptModel } from "./fakes.ts";
import { earlierItems, remindersUpToTheLimit } from "./job-change-limit.ts";
import { ownerInWarsaw } from "./owner-with-data.ts";
import {
  addOwner,
  sendToEdge,
  telegramWebhook,
  textUpdate,
} from "./telegram-requests.ts";

interface JobRow extends Record<string, SqlStorageValue> {
  job_id: string;
  workflow_instance_id: string;
  status: string;
  origin: string;
  trust_level: string;
  steps_done: number;
  start_context: string | null;
  notepad: string | null;
  instance_deleted_at: string | null;
}

interface UsageRow extends Record<string, SqlStorageValue> {
  task: string;
  event_id: string;
}

interface TraceRow extends Record<string, SqlStorageValue> {
  event_id: string;
  result: string;
  record: string;
}

interface WriteBackRow extends Record<string, SqlStorageValue> {
  message: string;
  trust_level: string;
}

interface MessageRow extends Record<string, SqlStorageValue> {
  kind: string;
  text: string;
  send_at: string;
  state: string;
}

const agentOf = (ownerId: string) =>
  personalAgentFor(env.PERSONAL_AGENT, OwnerIdSchema.make(ownerId));

const rowsOf = async <Row extends Record<string, SqlStorageValue>>(
  ownerId: string,
  statement: string
) =>
  runInDurableObject(await agentOf(ownerId), (_, state) =>
    state.storage.sql.exec<Row>(statement).toArray()
  );

const jobsOf = (ownerId: string) =>
  rowsOf<JobRow>(ownerId, "SELECT * FROM background_jobs");

const jobMessagesOf = (ownerId: string) =>
  rowsOf<MessageRow>(ownerId, "SELECT * FROM background_job_messages");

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

const keepWorking = (notepad: string) =>
  ({ callTool: keepWorkingToolName, input: { notepad } }) as const;

const finishJob = (result: string) =>
  ({ callTool: finishJobToolName, input: { result } }) as const;

const captureUntrustedNote = async (ownerId: string, text: string) =>
  runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(
      Notes.pipe(
        Effect.flatMap((notes) =>
          notes.capture({
            text,
            source: {
              eventId: "forwarded-event",
              channel: "telegram",
              conversationId: "1",
              channelMessageId: "1",
              trustLevel: "untrusted",
            },
          })
        )
      )
    )
  );

const twoDigits = (value: number) => String(value).padStart(2, "0");

const warsawTimeAfter = (minutes: number) => {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Warsaw",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(Date.now() + minutes * 60_000));
  const valueOf = (type: string) =>
    Number(parts.find((part) => part.type === type)?.value ?? 0);
  return `${twoDigits(valueOf("hour"))}:${twoDigits(valueOf("minute"))}`;
};

const quietNow = async (ownerId: string) =>
  runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(
      OwnerPreferences.pipe(
        Effect.flatMap((preferences) =>
          preferences.setQuietHours(
            { start: warsawTimeAfter(-60), end: warsawTimeAfter(120) },
            defaultBehaviorConfig.quietHours,
            "setup"
          )
        )
      )
    )
  );

beforeEach(() => {
  resetFakes();
  resetJobModel();
});

afterEach(() => {
  resetJobModel();
});

describe("A Background Job", () => {
  it("replies at once, runs its Job Turns outside the chat, and sends one result", async () => {
    const ownerId = await addOwner(9101);
    scriptJobModel([
      { callTool: searchNotesToolName, input: { query: "trips" } },
      keepWorking("No trip Notes."),
      finishJob("You have no trips."),
    ]);

    await startJobInChat(9101, "Summarize my trips tonight");

    await waitFor(() =>
      expect(sentTexts()).toEqual([startReply, "You have no trips."])
    );
    await waitFor(async () =>
      expect(await jobsOf(ownerId)).toMatchObject([
        {
          status: "done",
          origin: "owner_message",
          trust_level: "owner",
          steps_done: 2,
          start_context: null,
          notepad: null,
          instance_deleted_at: expect.any(String),
        },
      ])
    );
    const job = await theOnlyJob(ownerId);
    expect(await instanceExists(job.workflow_instance_id)).toBe(false);
    expect(await jobMessagesOf(ownerId)).toEqual([]);
  });

  it("answers a new Owner message while a Job Turn runs", async () => {
    const ownerId = await addOwner(9102);
    const releaseJob = holdJobModel();
    scriptJobModel([finishJob("Your report is ready.")]);

    await startJobInChat(9102, "Write my monthly report");
    await waitFor(() => expect(sentTexts()).toEqual([startReply]));
    scriptModel([{ say: "It is 3 pm." }]);
    await telegramWebhook(
      textUpdate({ fromUserId: 9102, text: "What time is it?", messageId: 78 })
    );

    await waitFor(() =>
      expect(sentTexts()).toEqual([startReply, "It is 3 pm."])
    );
    const running = await theOnlyJob(ownerId);
    expect(running.status).toBe("running");
    releaseJob();
    await waitFor(() =>
      expect(sentTexts()).toEqual([
        startReply,
        "It is 3 pm.",
        "Your report is ready.",
      ])
    );
  });

  it("records a Trace and Usage rows under background_job for each Job Turn", async () => {
    const ownerId = await addOwner(9103);
    scriptJobModel([keepWorking("Step one done."), finishJob("Done.")]);

    await startJobInChat(9103, "Plan my week in two passes");
    await waitFor(() => expect(sentTexts()).toContain("Done."));

    const { job_id: jobId } = await theOnlyJob(ownerId);
    const usage = await rowsOf<UsageRow>(
      ownerId,
      "SELECT task, event_id FROM model_usage WHERE task = 'background_job' ORDER BY sequence"
    );
    expect(usage).toEqual([
      { task: "background_job", event_id: `${jobId}:1` },
      { task: "background_job", event_id: `${jobId}:2` },
    ]);
    const traces = await rowsOf<TraceRow>(
      ownerId,
      `SELECT event_id, result, record FROM turn_traces WHERE event_id LIKE '${jobId}:%' ORDER BY sequence`
    );
    expect(
      traces.map(({ event_id: eventId, result, record }) => ({
        eventId,
        result,
        ...JSON.parse(record),
      }))
    ).toMatchObject([
      {
        eventId: `${jobId}:1`,
        result: "model_replied",
        task: "job_turn",
        jobId,
        stepNumber: 1,
        request: { kind: "copy" },
      },
      {
        eventId: `${jobId}:2`,
        result: "model_replied",
        task: "job_turn",
        jobId,
        stepNumber: 2,
      },
    ]);
  });

  it("shows the steps and offered tool names of a Job Turn in its Trace skeleton", async () => {
    const ownerId = await addOwner(9199);
    scriptJobModel([
      { callTool: searchNotesToolName, input: { query: "private words" } },
      { callTool: "a_private_tool_name", input: {} },
      finishJob("Done."),
    ]);

    await startJobInChat(9199, "Look through my Notes");
    await waitFor(() => expect(sentTexts()).toContain("Done."));

    const { job_id: jobId } = await theOnlyJob(ownerId);
    const response = await sendToEdge(
      new Request(
        `https://agent.test/operator/traces/newest?ownerId=${ownerId}&last=10`,
        { headers: { Authorization: `Bearer ${env.OPERATOR_TOKEN}` } }
      )
    );
    const { traces } = Schema.decodeUnknownSync(ListNewestTracesResponseSchema)(
      await response.json()
    );
    const skeleton = traces.find(({ eventId }) => eventId === `${jobId}:1`);
    expect(skeleton).toMatchObject({
      task: "job_turn",
      modelId: "fake-job-model",
      replied: true,
      steps: [
        { toolCalls: [{ name: searchNotesToolName, failed: false }] },
        { toolCalls: [{ name: "unknown", failed: true }] },
        { toolCalls: [] },
      ],
    });
    expect(JSON.stringify(skeleton)).not.toContain("private");
  });

  it("stays untrusted for its whole life after it reads an untrusted Note", async () => {
    const ownerId = await addOwner(9104);
    await captureUntrustedNote(ownerId, "Rome trip from a forwarded mail");
    scriptJobModel([
      { callTool: searchNotesToolName, input: { query: "Rome" } },
      keepWorking("Found the Rome trip."),
      finishJob("Your Rome trip is in the Notes."),
    ]);

    await startJobInChat(9104, "Summarize my Rome plans");
    await waitFor(() =>
      expect(sentTexts()).toContain("Your Rome trip is in the Notes.")
    );

    const job = await theOnlyJob(ownerId);
    expect(job.trust_level).toBe("untrusted");
    const traces = await rowsOf<TraceRow>(
      ownerId,
      `SELECT record FROM turn_traces WHERE event_id LIKE '${job.job_id}:%' ORDER BY sequence`
    );
    expect(
      traces.map(({ record }) => "trustLevelChange" in JSON.parse(record))
    ).toEqual([true, false]);
    const writeBacks = await rowsOf<WriteBackRow>(
      ownerId,
      "SELECT message, trust_level FROM conversation_messages WHERE kind = 'write_back'"
    );
    expect(writeBacks).toMatchObject([{ trust_level: "untrusted" }]);
    expect(writeBacks[0]?.message).toContain("[Background Job,");
  });

  it("asks one time for the ending call when a step ends with text only, and keeps the work of the step", async () => {
    const ownerId = await addOwner(9119);
    scriptJobModel([
      { say: "The garden Notes are sorted." },
      finishJob("The garden Notes are sorted."),
    ]);

    await startJobInChat(9119, "Sort my garden Notes");

    await waitFor(() =>
      expect(sentTexts()[1]).toBe("The garden Notes are sorted.")
    );
    expect(await jobsOf(ownerId)).toMatchObject([{ status: "done" }]);
    expect(fakeJobModel.doGenerateCalls).toHaveLength(2);
    expect(JSON.stringify(fakeJobModel.doGenerateCalls[1]?.prompt)).toContain(
      textThatAsksForEnding
    );
  });

  it("sends one message that says what it did and did not finish when a step keeps failing", async () => {
    await using workflows = await introspectWorkflow(env.BACKGROUND_JOBS);
    await workflows.modifyAll(async (modifier) => {
      await modifier.disableRetryDelays();
    });
    const ownerId = await addOwner(9105);
    scriptJobModel([
      keepWorking("Read the first part."),
      { say: "I forgot to call a tool." },
      { say: "Again no tool." },
      { say: "Still no tool." },
      { say: "And no tool." },
    ]);

    await startJobInChat(9105, "Read all my Notes and sort them");

    await waitFor(() => expect(sentTexts()).toHaveLength(2));
    expect(sentTexts()[1]).toBe(
      'I could not finish the work that you asked for: "Read all my Notes and sort them". I did 1 step of it, but I did not get to the result, so I have no result to send. I changed nothing.'
    );
    await waitFor(async () =>
      expect(await jobsOf(ownerId)).toMatchObject([
        {
          status: "failed",
          steps_done: 1,
          instance_deleted_at: expect.any(String),
        },
      ])
    );
  });

  it("holds its result until the end of Quiet Hours", async () => {
    const ownerId = await ownerInWarsaw(9106);
    await quietNow(ownerId);
    scriptJobModel([finishJob("The night summary.")]);

    await startJobInChat(9106, "Summarize the day tonight");

    await waitFor(async () =>
      expect(await jobMessagesOf(ownerId)).toMatchObject([
        { kind: "result", text: "The night summary.", state: "waiting" },
      ])
    );
    const [held] = await jobMessagesOf(ownerId);
    expect(Date.parse(held?.send_at ?? "")).toBeGreaterThan(
      Date.now() + 60 * 60_000
    );
    expect(sentTexts()).toEqual([startReply]);
  });

  it("makes an undoable change in Quiet Hours at once and holds only its Receipt message", async () => {
    const ownerId = await ownerInWarsaw(9111);
    await quietNow(ownerId);
    scriptJobModel([
      ...remindersUpToTheLimit.slice(0, 1),
      finishJob("The night plan is ready."),
    ]);

    await startJobInChat(9111, "Plan tomorrow tonight");

    await waitFor(async () =>
      expect(await jobMessagesOf(ownerId)).toMatchObject([
        {
          kind: "receipt",
          text: expect.stringContaining(jobReceiptLead),
          state: "waiting",
        },
        { kind: "result", text: "The night plan is ready.", state: "waiting" },
      ])
    );
    const scheduled = await runInDurableObject(
      await agentOf(ownerId),
      (_, state) =>
        state.storage.sql
          .exec<{ text: string }>(
            "SELECT text FROM schedules WHERE state = 'active'"
          )
          .toArray()
          .map(({ text }) => text)
    );
    expect(scheduled).toContain(earlierItems[0]);
    await waitFor(async () => {
      for (const held of await jobMessagesOf(ownerId)) {
        expect(Date.parse(held.send_at)).toBeGreaterThan(
          Date.now() + 60 * 60_000
        );
      }
    });
    expect(sentTexts()).toEqual([startReply]);
  });

  it("is stopped and deleted, with its instance, when the Owner is forgotten", async () => {
    const ownerId = await addOwner(9107);
    const releaseJob = holdJobModel();
    scriptJobModel([finishJob("Too late.")]);
    await startJobInChat(9107, "Research flights for May");
    await waitFor(() => expect(sentTexts()).toEqual([startReply]));
    const job = await theOnlyJob(ownerId);
    await waitFor(async () =>
      expect(await instanceExists(job.workflow_instance_id)).toBe(true)
    );

    const agent = await agentOf(ownerId);
    using port = await agent.backgroundJobs();
    const forgotten = await port.forgetEveryJob();
    releaseJob();

    expect(forgotten).toEqual([job.job_id]);
    expect(await jobsOf(ownerId)).toEqual([]);
    expect(await jobMessagesOf(ownerId)).toEqual([]);
    expect(await instanceExists(job.workflow_instance_id)).toBe(false);
    expect(await rowsOf(ownerId, "SELECT * FROM forget_runs")).toEqual([]);
    await scheduler.wait(500);
    expect(sentTexts()).toEqual([startReply]);
  });

  it("does not start from a Burst with no words that the Owner wrote", async () => {
    const ownerId = await addOwner(9108);
    scriptModel([
      { callTool: startBackgroundJobToolName, input: {} },
      { say: "I start long work only when you ask for it." },
    ]);

    await telegramWebhook(
      textUpdate({
        fromUserId: 9108,
        text: "Research this for me overnight",
        forwardOrigin: {
          type: "hidden_user",
          sender_user_name: "Eve",
          date: 1_794_000_000,
        },
      })
    );

    await waitFor(() =>
      expect(sentTexts()).toEqual([
        "I start long work only when you ask for it.",
      ])
    );
    expect(await jobsOf(ownerId)).toEqual([]);
  });
});
