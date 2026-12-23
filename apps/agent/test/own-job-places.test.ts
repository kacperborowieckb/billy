import { runInDurableObject } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";

import { listBackgroundJobsToolName } from "../src/background-job/list-background-jobs-tool-name.ts";
import { captureNoteToolName } from "../src/notes/capture-note-tool.ts";
import { searchNotesToolName } from "../src/notes/search-notes-tool.ts";
import {
  fakeJobModel,
  holdJobModel,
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
import { rowsOf } from "./forget-test-agent.ts";
import {
  finishJob,
  firesTask,
  handsOver,
  jobsOf,
  keepWorking,
  ownerWhoWrote,
  sentTexts,
  waitFor,
} from "./job-start-flow.ts";
import { agentOf, say } from "./mcp-approval-flow.ts";
import { pauses, resumes, tapsLast } from "./own-work-flow.ts";
import { ringAlarm } from "./trigger-flow.ts";

const slow = { timeout: 60_000 };

const prompts = ["First task", "Second task", "Third task", "Fourth task"];

const placesOf = async (ownerId: string) => {
  const jobs = await jobsOf(ownerId);
  return jobs.map(({ status, waits_for_place }) => ({
    status,
    waits: waits_for_place === 1,
  }));
};

const runs = { status: "running", waits: false };

const queued = { status: "running", waits: true };

const done = { status: "done", waits: false };

const firesInOrder = async (
  ownerId: string,
  [next, ...later]: readonly string[]
): Promise<void> => {
  if (next !== undefined) {
    await firesTask(ownerId, next);
    await firesInOrder(ownerId, later);
  }
};

const fillsThePlaces = async (ownerId: string) => {
  scriptModel(prompts.map(() => handsOver));
  await firesInOrder(ownerId, prompts);
  await waitFor(async () =>
    expect(await placesOf(ownerId)).toEqual([runs, runs, runs, queued])
  );
};

const lastButtonsOf = () =>
  fakeTelegram.sent
    .at(-1)
    ?.body.reply_markup?.inline_keyboard.flat()
    .map(({ text }) => text) ?? [];

const tapsLastMessage = (userId: number, label: string) =>
  tapsLast(
    userId,
    label,
    fakeTelegramMessageIdAt(fakeTelegram.sent.length - 1)
  );

beforeEach(() => {
  resetFakes();
  resetJobModel();
});

describe("The places of own jobs", slow, () => {
  it("queue the fourth job, and leave the chat its own places", async () => {
    const userId = 1_111_101;
    const ownerId = await ownerWhoWrote(userId);
    const release = holdJobModel();
    scriptJobModel(
      ["one", "two", "three", "four", "five"].map((text) => finishJob(text))
    );
    await fillsThePlaces(ownerId);

    scriptModel([handsOver, { say: "I am on it." }]);
    await say(userId, "Sum up my Notes", 0);
    expect(sentTexts()).toEqual(["I am on it."]);
    expect(await placesOf(ownerId)).toEqual([runs, runs, runs, queued, runs]);

    release();
    await waitFor(async () =>
      expect(await placesOf(ownerId)).toEqual([done, done, done, done, done])
    );
    await waitFor(() =>
      expect(sentTexts().toSorted()).toEqual(
        ["I am on it.", "one", "two", "three", "four", "five"].toSorted()
      )
    );
  });

  it("go to the next job in the queue when the Owner stops one", async () => {
    const userId = 1_111_102;
    const ownerId = await ownerWhoWrote(userId);
    const release = holdJobModel();
    scriptJobModel(prompts.map((text) => finishJob(text)));
    await fillsThePlaces(ownerId);

    scriptModel([
      { callTool: listBackgroundJobsToolName, input: {} },
      { say: "Four jobs." },
    ]);
    await say(userId, "What do you do now?", 0);
    const listed = JSON.stringify(fakeModel.doGenerateCalls.at(-1)?.prompt);
    expect(listed).toContain("scheduled_task");
    expect(listed).toContain("waitsForOtherJobs");
    expect(lastButtonsOf().toSorted()).toEqual(
      prompts.map((prompt) => `Stop: ${prompt}`).toSorted()
    );

    await tapsLastMessage(userId, "Stop: First task");
    await waitFor(async () =>
      expect(await placesOf(ownerId)).toEqual([
        { status: "stopped", waits: false },
        runs,
        runs,
        runs,
      ])
    );
    release();
    await waitFor(async () =>
      expect(await placesOf(ownerId)).toEqual([
        { status: "stopped", waits: false },
        done,
        done,
        done,
      ])
    );
    await waitFor(() =>
      expect(prompts.filter((text) => sentTexts().includes(text))).toHaveLength(
        3
      )
    );
  });
});

describe("The Pause of own work", slow, () => {
  it("holds a running job between its tool calls, and the job goes on after the resume", async () => {
    const userId = 1_111_110;
    const ownerId = await ownerWhoWrote(userId);
    const release = holdJobModel();
    scriptModel([handsOver]);
    scriptJobModel([
      { callTool: searchNotesToolName, input: { query: "flat" } },
      finishJob("Found it."),
    ]);
    await firesTask(ownerId, "Look for a flat");
    await waitFor(() => expect(fakeJobModel.doGenerateCalls).toHaveLength(1));
    await pauses(userId);
    const sentInPause = sentTexts();
    release();

    await waitFor(async () =>
      expect(
        await rowsOf(
          ownerId,
          "SELECT event_id FROM turn_traces WHERE event_id LIKE '%:1' AND record LIKE '%The Owner paused the work%'"
        )
      ).toHaveLength(1)
    );
    expect(await placesOf(ownerId)).toEqual([runs]);
    expect(sentTexts()).toEqual(sentInPause);

    await resumes(userId);
    await waitFor(() => expect(sentTexts()).toContain("Found it."));
    expect(await placesOf(ownerId)).toEqual([done]);
  });

  it("holds the queue and the finished results, and starts no job", async () => {
    const userId = 1_111_111;
    const ownerId = await ownerWhoWrote(userId);
    const release = holdJobModel();
    scriptJobModel(prompts.map((text) => finishJob(text)));
    await fillsThePlaces(ownerId);
    await pauses(userId);
    const sentInPause = sentTexts();
    release();

    await waitFor(async () =>
      expect(await placesOf(ownerId)).toEqual([done, done, done, runs])
    );
    await firesTask(ownerId, "Fifth task");
    expect(await jobsOf(ownerId)).toHaveLength(4);
    await ringAlarm(ownerId);
    expect(sentTexts()).toEqual(sentInPause);

    await resumes(userId);
    await waitFor(() =>
      expect(sentTexts()).toEqual(expect.arrayContaining(prompts))
    );
  });
});

const spends = (ownerId: string, eventId: string, costUsd: number) =>
  rowsOf(
    ownerId,
    `INSERT INTO model_usage (owner_id, recorded_at, task, event_id, model_id, cost_usd) VALUES ('${ownerId}', '${new Date().toISOString()}', 'background_job', '${eventId}', 'model', ${costUsd})`
  );

describe("The Scheduled Task Budget", slow, () => {
  it("counts a job of a Scheduled Task, asks before the next Job Turn, and skips the next Scheduled Task", async () => {
    const userId = 1_111_120;
    const ownerId = await ownerWhoWrote(userId);
    const release = holdJobModel();
    scriptModel([handsOver]);
    scriptJobModel([keepWorking("half"), finishJob("All done.")]);
    await firesTask(ownerId, "Look for a flat");
    const [job] = await waitFor(async () => {
      const jobs = await jobsOf(ownerId);
      expect(jobs).toHaveLength(1);
      return jobs;
    });
    await spends(ownerId, `${job?.job_id}:1`, 1);
    release();

    await waitFor(() =>
      expect(sentTexts()).toEqual([
        'My work on "Look for a flat" stopped at the daily limit for Scheduled Tasks. Keep going?',
      ])
    );
    await firesTask(ownerId, "Another task");
    await waitFor(() => expect(sentTexts()).toHaveLength(2));
    expect(sentTexts()[1]).toContain("was skipped because of the daily limit");

    await tapsLast(userId, "Keep going", fakeTelegramMessageIdAt(0));
    await waitFor(() => expect(sentTexts()).toContain("All done."));
  });
});

describe("The start of a job by a fire", slow, () => {
  it("happens once when the fire is handled again after a crash", async () => {
    const userId = 1_111_130;
    const ownerId = await ownerWhoWrote(userId);
    const release = holdJobModel();
    scriptModel([handsOver]);
    scriptJobModel([finishJob("Once.")]);
    await firesTask(ownerId, "Look for a flat");
    const [job] = await waitFor(async () => {
      const jobs = await jobsOf(ownerId);
      expect(jobs).toHaveLength(1);
      return jobs;
    });
    await waitFor(async () =>
      expect(
        await rowsOf(
          ownerId,
          "SELECT event_id FROM inbox_events WHERE state = 'pending'"
        )
      ).toEqual([])
    );
    const calls = fakeModel.doGenerateCalls.length;
    await runInDurableObject(await agentOf(ownerId), (_, state) => {
      const { sql } = state.storage;
      const triggers = sql
        .exec<{ name: string }>(
          "SELECT name FROM sqlite_master WHERE type = 'trigger' AND tbl_name = 'journal_entries'"
        )
        .toArray();
      for (const { name } of triggers) {
        sql.exec(`DROP TRIGGER ${name}`);
      }
      sql.exec("DELETE FROM journal_entries WHERE kind = 'StayedSilent'");
      sql.exec(
        "UPDATE schedules SET state = 'active', next_due_at = (SELECT due_at FROM inbox_events WHERE event_id = ?)",
        job?.start_event_id ?? ""
      );
      sql.exec(
        "UPDATE inbox_events SET state = 'pending' WHERE event_id = ?",
        job?.start_event_id ?? ""
      );
    });
    await ringAlarm(ownerId);
    await waitFor(async () =>
      expect(await rowsOf(ownerId, "SELECT state FROM schedules")).toEqual([
        { state: "done" },
      ])
    );
    release();

    await waitFor(() => expect(sentTexts()).toEqual(["Once."]));
    expect(fakeModel.doGenerateCalls.length).toBe(calls);
    expect(await jobsOf(ownerId)).toHaveLength(1);
  });

  it("keeps the message in which the Owner asked as the source of a Note of the job", async () => {
    const ownerId = await ownerWhoWrote(1_111_131);
    const [asked] = await rowsOf<{ event_id: string }>(
      ownerId,
      "SELECT event_id FROM inbox_events"
    );
    scriptModel([handsOver]);
    scriptJobModel([
      { callTool: captureNoteToolName, input: { text: "The flat is taken" } },
      finishJob("Saved."),
    ]);
    await firesTask(ownerId, "Look for a flat", {
      sourceEventId: asked?.event_id ?? "",
    });

    await waitFor(() => expect(sentTexts()).toContain("Saved."));
    expect(
      await rowsOf(
        ownerId,
        "SELECT source_event_id FROM notes WHERE text = 'The flat is taken'"
      )
    ).toEqual([{ source_event_id: asked?.event_id }]);
  });
});
