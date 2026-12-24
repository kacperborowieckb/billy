import { env } from "cloudflare:test";
import { DateTime } from "effect";
import { beforeEach, describe, expect, it } from "vitest";

import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import { runBrowserTaskToolName } from "../src/browser-task/browser-task-names.ts";
import { runScriptToolName } from "../src/code-mode/script-api.ts";
import { goalPlanToolName } from "../src/goal-plan/goal-plan-tool-name.ts";
import { privateQueryRefusal } from "../src/goal-work/private-query-words.ts";
import { startPartToolName } from "../src/job-part/part-values.ts";
import { testMcpCatalogId } from "../src/mcp/mcp-test-catalog.ts";
import { callMcpToolToolName } from "../src/mcp/mcp-tool-names.ts";
import { searchNotesToolName } from "../src/notes/search-notes-tool.ts";
import { searchWebToolName } from "../src/web-search/web-search-names.ts";
import { advanceUntil, passTime, useFakeClock } from "./fake-clock.ts";
import {
  fakeJobModel,
  holdJobModel,
  resetJobModel,
  scriptJobModel,
} from "./fake-job-model.ts";
import {
  goalChoiceRequestsOf,
  resetLookModel,
  scriptGoalChoice,
} from "./fake-look-model.ts";
import {
  fakeBrowser,
  fakeMcpServer,
  fakeTelegram,
  fakeWebSearch,
  scriptModel,
} from "./fakes.ts";
import { execute, rowsOf } from "./forget-test-agent.ts";
import {
  answerText,
  drafts,
  findsNothing,
  finishes,
  foundUrl,
  jobsEnd,
  researches,
  runsJob,
  searches,
  startsJob,
  statusesOf,
} from "./goal-job-flow.ts";
import {
  changesGoal,
  daysPass,
  lastSent,
  look,
  otherTopic,
  ownerWithGoal,
  planRow,
  resultsOf,
  startGoal,
  taps,
} from "./goal-looks.ts";
import {
  everyKindOfRead,
  finishJob,
  flatsUrl,
  handsOver,
  jobToolResults,
  keepWorking,
  sentTexts,
  setsDueTask,
} from "./job-start-flow.ts";
import {
  hoursPass,
  jobPromptAt,
  jobRowAt,
  jobRowsOf,
  jobStepsOf,
  jobWaits,
  waitsFor,
} from "./job-wait-flow.ts";
import { brief, briefEnds, says, startMorning } from "./nights-and-briefs.ts";
import { ringAlarm } from "./trigger-flow.ts";

const slow = { timeout: 90_000 };

const spends = (ownerId: string, task: string, costUsd: number) =>
  execute(ownerId, [
    `INSERT INTO model_usage (owner_id, event_id, recorded_at, task, model_id, cost_usd) VALUES ('${ownerId}', 'other-work', '${DateTime.formatIso(DateTime.nowUnsafe())}', '${task}', 'seeded', ${costUsd})`,
  ]);

const jobSpends = (ownerId: string, costUsd: number) =>
  execute(ownerId, [
    `INSERT INTO model_usage (owner_id, event_id, recorded_at, task, model_id, cost_usd) SELECT owner_id, job_id || ':1', '${DateTime.formatIso(DateTime.nowUnsafe())}', 'background_job', 'seeded', ${costUsd} FROM background_jobs WHERE status = 'running'`,
  ]);

const spendsOwnBudget = (ownerId: string) =>
  spends(
    ownerId,
    "reminder_check",
    defaultBehaviorConfig.selfStartedDailyCostBudgetUsd
  );

const nextWarsawMidnight = () =>
  DateTime.formatIso(
    DateTime.nowUnsafe().pipe(
      DateTime.setZoneNamedUnsafe("Europe/Warsaw"),
      DateTime.startOf("day"),
      DateTime.add({ days: 1 }),
      DateTime.toUtc
    )
  );

const waitsForTheNextDay = (ownerId: string, index = 0) =>
  advanceUntil(async () =>
    expect(await jobRowAt(ownerId, index)).toMatchObject({
      status: "running",
      steps_done: 1,
      budget_wait_until: nextWarsawMidnight(),
    })
  );

const nextDayStarts = async (ownerId: string) => {
  hoursPass(24);
  await ringAlarm(ownerId);
  await briefEnds(ownerId);
};

const callsOfTheJob = () => fakeJobModel.doGenerateCalls.length;

const secondGoal = async (userId: number, words: string) => {
  await says(userId, `I want to ${words}`, startGoal(words));
};

useFakeClock();

beforeEach(() => {
  startMorning();
  resetLookModel();
  resetJobModel();
  fakeBrowser.reset();
  fakeMcpServer.reset();
});

describe("a job of a goal", slow, () => {
  it("reads Notes, a Connection, the web, and a browser, runs a Script, and gives one result, with no message of the Owner", async () => {
    const words = `find a flat by the park on ${flatsUrl}`;
    const ownerId = await ownerWithGoal(1_117_001, words);
    await env.MCP_HUB.getByName(ownerId).addConnection(
      testMcpCatalogId,
      defaultBehaviorConfig.mcpConnectTimeoutMillis
    );
    const sent = fakeTelegram.sent.length;

    await runsJob(ownerId, [...everyKindOfRead(words), finishes()]);

    expect(jobToolResults()).toEqual(
      [
        searchWebToolName,
        runBrowserTaskToolName,
        searchNotesToolName,
        callMcpToolToolName,
        runScriptToolName,
      ].map((name) => ({ name, type: "json" }))
    );
    expect(await statusesOf(ownerId)).toEqual(["done"]);
    expect(fakeTelegram.sent).toHaveLength(sent);
    await brief(ownerId);
    expect(lastSent().text).toContain(answerText);
    expect(
      sentTexts().filter((text) => text.includes(answerText))
    ).toHaveLength(1);
  });

  it("has a Trace that names its Job start, its wake, and its goal", async () => {
    const ownerId = await ownerWithGoal(1_117_002);
    await runsJob(ownerId, [findsNothing]);

    const job = await jobRowAt(ownerId);
    const plan = await planRow(ownerId);
    const [trace] = await rowsOf<{ record: string }>(
      ownerId,
      `SELECT record FROM turn_traces WHERE event_id = '${job.job_id}:1'`
    );
    expect(JSON.parse(trace?.record ?? "{}")).toMatchObject({
      task: "job_turn",
      jobStart: "goal_plan",
      parent: { eventId: job.start_event_id, subjectId: plan?.goal_plan_id },
    });
  });

  it("knows what the job before it did from the Work Log of the goal", async () => {
    const ownerId = await ownerWithGoal(1_117_003);
    await runsJob(ownerId, [drafts()], { help: "draft" });
    await brief(ownerId);
    await taps(1_117_003, ownerId, { label: "Show me" });
    await daysPass(ownerId, 1);
    await changesGoal(ownerId);
    await runsJob(ownerId, [findsNothing], {
      firstOfGoal: false,
      slot: "second",
    });

    expect(await statusesOf(ownerId)).toEqual(["done", "done"]);
    expect(jobPromptAt(0)).not.toContain(answerText);
    expect(jobPromptAt(1)).toContain(answerText);
  });

  it("gives a draft with no source after a job that read the web", async () => {
    const userId = 1_117_009;
    const ownerId = await ownerWithGoal(userId);
    await runsJob(ownerId, [searches(), finishes()]);
    await brief(ownerId);
    await taps(userId, ownerId, { label: "Show me" });
    await daysPass(ownerId, 1);
    await changesGoal(ownerId);
    const draft = "i wrote you a training plan";
    await runsJob(ownerId, [drafts(draft)], {
      firstOfGoal: false,
      slot: "second",
      help: "draft",
    });
    await brief(ownerId);
    expect(lastSent().text).toContain(draft);
  });

  it("sends no private words of the goal to a browser or to a Part", async () => {
    const words = "run with anna kowalska";
    const ownerId = await ownerWithGoal(1_117_004, words);

    await runsJob(
      ownerId,
      [
        {
          callTool: runBrowserTaskToolName,
          input: { goal: words, locale: "en-GB" },
        },
        { callTool: startPartToolName, input: { brief: words } },
        findsNothing,
      ],
      { privateWords: ["anna kowalska"] }
    );

    expect(jobPromptAt(-1)).toContain(privateQueryRefusal);
    expect(
      await rowsOf(ownerId, "SELECT part_number FROM background_job_parts")
    ).toEqual([]);
    expect(fakeWebSearch.queries).toEqual([]);
  });
});

describe("a waiting job of a goal", slow, () => {
  it.each(["pause", "end"] as const)(
    "stops when the Owner says %s, and does no more work",
    async (op) => {
      const userId = op === "end" ? 1_117_011 : 1_117_012;
      const ownerId = await ownerWithGoal(userId);
      await startsJob(ownerId, [waitsFor(2), finishes()]);
      await jobWaits(ownerId);
      const calls = callsOfTheJob();

      const plan = await planRow(ownerId);
      const words = `Please ${op} the marathon`;
      await says(userId, words, [
        {
          callTool: goalPlanToolName,
          input: { op, goalPlanId: plan?.goal_plan_id, ownerSaid: words },
        },
        { say: "Ok." },
      ]);
      await advanceUntil(async () =>
        expect(await statusesOf(ownerId)).toEqual(["stopped"])
      );
      const sent = fakeTelegram.sent.length;
      hoursPass(3);
      await ringAlarm(ownerId);
      await passTime(2000);

      expect(await jobRowAt(ownerId)).toMatchObject({
        status: "stopped",
        start_context: null,
        notepad: null,
      });
      expect(callsOfTheJob()).toBe(calls);
      expect(fakeTelegram.sent).toHaveLength(sent);
    }
  );
});

describe("two goals with work", slow, () => {
  it("take turns: the goal whose last job is the oldest goes first", async () => {
    const userId = 1_117_041;
    const ownerId = await ownerWithGoal(userId);
    await secondGoal(userId, "learn to sail");
    const both = {
      answer: {
        jobs: [
          ...researches([], "g1", "draft").answer.jobs,
          ...researches([], "g2", "draft").answer.jobs,
        ],
      },
    };
    const goalOfJobAt = async (index: number) => {
      const { subject_id: goalPlanId } = await jobRowAt(ownerId, index);
      const [plan] = await rowsOf<{ goal: string }>(
        ownerId,
        `SELECT goal FROM goal_plans WHERE goal_plan_id = '${goalPlanId}'`
      );
      return plan?.goal;
    };
    const runsOne = async (slot: Parameters<typeof look>[1], text: string) => {
      scriptGoalChoice([both]);
      scriptJobModel([drafts(text)]);
      await look(ownerId, slot, [otherTopic]);
      await jobsEnd(ownerId);
      await passTime(1000);
      await changesGoal(ownerId);
    };

    await runsOne("first", "one plan");
    await runsOne("second", "two sails");
    await daysPass(ownerId, 1);
    await execute(ownerId, ["DELETE FROM goal_helps"]);
    await runsOne("first", "three shoes");

    const first = await goalOfJobAt(0);
    const second = await goalOfJobAt(1);
    expect(new Set([first, second]).size).toBe(2);
    expect(await goalOfJobAt(2)).toBe(first);
    expect(goalChoiceRequestsOf().map(({ goals }) => goals[0]?.goal)).toEqual([
      first,
      second,
      first,
    ]);
  });

  it("leave the chat its places while the places of own work are full", async () => {
    const userId = 1_117_042;
    const ownerId = await ownerWithGoal(userId);
    await secondGoal(userId, "learn to sail");
    await secondGoal(userId, "read more books");
    const release = holdJobModel();
    const startsNext = async (slot: Parameters<typeof look>[1]) => {
      scriptGoalChoice([researches([], "g1", "draft")]);
      await look(ownerId, slot, [otherTopic]);
    };
    await startsNext("first");
    await startsNext("second");
    await startsNext("third");
    expect(await resultsOf(ownerId)).toEqual(
      Array.from({ length: 3 }, () => "job_started")
    );
    await setsDueTask(ownerId, "Compare the trains");
    scriptModel([handsOver]);
    await ringAlarm(ownerId);
    await briefEnds(ownerId);

    await says(userId, "Sum up my Notes", [handsOver, { say: "I am on it." }]);

    const jobs = await jobRowsOf(ownerId);
    expect(
      jobs.map(({ origin, status, waits_for_place }) => ({
        origin,
        status,
        waits: waits_for_place === 1,
      }))
    ).toEqual([
      { origin: "goal_plan", status: "running", waits: false },
      { origin: "goal_plan", status: "running", waits: false },
      { origin: "goal_plan", status: "running", waits: false },
      { origin: "schedule", status: "running", waits: true },
      { origin: "owner_message", status: "running", waits: false },
    ]);
    await execute(ownerId, [
      "UPDATE background_jobs SET status = 'stopped', start_context = NULL",
    ]);
    release();
  });
});

describe("the Self-started Budget", slow, () => {
  it("lets the job of a goal wait for the next local day, and then go on from its checkpoint with no question", async () => {
    const userId = 1_117_021;
    const ownerId = await ownerWithGoal(userId);
    await secondGoal(userId, "learn to sail");
    const release = holdJobModel();
    await startsJob(ownerId, [
      searches(),
      keepWorking(`half of the runs are read: ${foundUrl}`),
      finishes(),
    ]);
    await jobSpends(
      ownerId,
      defaultBehaviorConfig.selfStartedDailyCostBudgetUsd
    );
    release();
    await waitsForTheNextDay(ownerId);
    const sent = fakeTelegram.sent.length;
    const calls = callsOfTheJob();

    await look(ownerId, "second");
    expect(await jobRowsOf(ownerId)).toHaveLength(1);
    await passTime(60_000);
    expect(callsOfTheJob()).toBe(calls);
    expect(fakeTelegram.sent).toHaveLength(sent);

    await nextDayStarts(ownerId);
    await jobsEnd(ownerId);
    expect(await jobRowAt(ownerId)).toMatchObject({
      status: "done",
      steps_done: 2,
      budget_wait_until: null,
    });
    expect(jobPromptAt(-1)).toContain("half of the runs are read");
    expect(await jobStepsOf(ownerId)).toEqual([1, 2]);
    expect(fakeWebSearch.queries).toHaveLength(1);
    expect(sentTexts().join("\n")).not.toContain("Keep going");
  });

  it("ends the Wait of the job when the goal ends", async () => {
    const userId = 1_117_022;
    const ownerId = await ownerWithGoal(userId);
    const release = holdJobModel();
    await startsJob(ownerId, [keepWorking("half"), finishes()]);
    await spendsOwnBudget(ownerId);
    release();
    await waitsForTheNextDay(ownerId);
    const calls = callsOfTheJob();

    await execute(ownerId, [
      "UPDATE goal_plans SET state = 'ended', end_reason = 'stopped'",
    ]);
    await nextDayStarts(ownerId);
    await jobsEnd(ownerId);
    expect(await statusesOf(ownerId)).toEqual(["stopped"]);
    expect(callsOfTheJob()).toBe(calls);
  });

  it("holds a Part of the job of a goal, and no word goes to the web", async () => {
    const words = "find a quiet running track in town";
    const ownerId = await ownerWithGoal(1_117_023, words);
    const release = holdJobModel();
    await startsJob(ownerId, [
      { callTool: startPartToolName, input: { brief: words } },
      keepWorking("the search runs"),
      searches("the Part must not search"),
    ]);
    await spendsOwnBudget(ownerId);
    release();
    await advanceUntil(async () =>
      expect(
        await rowsOf(ownerId, "SELECT status FROM background_job_parts")
      ).toEqual([{ status: "running" }])
    );
    const calls = callsOfTheJob();
    await passTime(60_000);

    expect(callsOfTheJob()).toBe(calls);
    expect(fakeWebSearch.queries).toEqual([]);
    expect(await jobRowAt(ownerId)).toMatchObject({ status: "running" });
  });
});

describe("the Budget of Scheduled Tasks", slow, () => {
  it("lets the job of a task wait for the next local day with no Keep going question", async () => {
    const ownerId = await ownerWithGoal(1_117_031);
    const sent = fakeTelegram.sent.length;
    await setsDueTask(ownerId, "Compare the trains");
    const release = holdJobModel();
    scriptModel([handsOver]);
    scriptJobModel([keepWorking("two trains"), finishJob("Take the 9:10.")]);
    await ringAlarm(ownerId);
    await advanceUntil(() => expect(callsOfTheJob()).toBe(1));
    await jobSpends(
      ownerId,
      defaultBehaviorConfig.scheduledTaskDailyCostBudgetUsd
    );
    release();
    await waitsForTheNextDay(ownerId);
    await passTime(2000);
    expect(fakeTelegram.sent).toHaveLength(sent);

    await nextDayStarts(ownerId);
    await jobsEnd(ownerId);
    await advanceUntil(() =>
      expect(sentTexts().slice(sent)).toContain("Take the 9:10.")
    );
    expect(sentTexts().join("\n")).not.toContain("Keep going");
    expect(jobPromptAt(-1)).toContain("two trains");
  });
});
