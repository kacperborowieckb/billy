import { env, introspectWorkflow, runInDurableObject } from "cloudflare:test";
import { sql } from "drizzle-orm";
import { Effect, Layer } from "effect";
import { beforeEach, describe, expect, it } from "vitest";

import { decodeStartContext } from "../src/background-job/job-start-context.ts";
import { GoalPlans } from "../src/goal-plan/goal-plans.ts";
import {
  failedRunToTryAgain,
  runsInALook,
  runsSinceChange,
} from "../src/goal-work/goal-runs.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { AgentStorage } from "../src/personal-agent/agent-storage.ts";
import personalAgentMigrations from "../src/personal-agent/migrations/migrations.js";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import { WorkLog } from "../src/work-log/work-log.ts";
import { useFakeClock } from "./fake-clock.ts";
import { holdJobModel, resetJobModel } from "./fake-job-model.ts";
import { resetLookModel } from "./fake-look-model.ts";
import { fakeTelegram } from "./fakes.ts";
import { execute } from "./forget-test-agent.ts";
import {
  answerText,
  drafts,
  jobsEnd,
  startsJob,
  statusesOf,
} from "./goal-job-flow.ts";
import { lastSent, ownerWithGoal, planRow } from "./goal-looks.ts";
import { jobRowAt } from "./job-wait-flow.ts";
import { agentOf } from "./mcp-approval-flow.ts";
import { brief, startMorning } from "./nights-and-briefs.ts";
import { addOwner } from "./telegram-requests.ts";

const lastMigrationOfLiveVersion = "20261223113815_may_hold_private_text";

const migrationsOfLiveVersion = Object.fromEntries(
  Object.entries(personalAgentMigrations.migrations).filter(
    ([name]) => name <= lastMigrationOfLiveVersion
  )
);

const inStorage = <Value, Failure>(
  storage: DurableObjectStorage,
  work: Effect.Effect<Value, Failure, AgentStorage>,
  options?: Parameters<typeof AgentStorage.layer>[1]
) =>
  Effect.runPromise(
    work.pipe(
      Effect.provide(AgentStorage.layer(storage, options).pipe(Layer.orDie))
    )
  );

type Row = Readonly<Record<string, string | number | null>>;

const valueOf = (value: string | number | null) =>
  typeof value === "string"
    ? `'${value.replaceAll("'", "''")}'`
    : String(value);

const insertOf = (table: string, row: Row) =>
  `INSERT INTO ${table} (${Object.keys(row).join(", ")}) VALUES (${Object.values(row).map(valueOf).join(", ")})`;

const changedAt = "2026-12-20T10:00:00.000Z";
const notedAt = "2026-12-22T10:00:00.000Z";

const planOf = (goalPlanId: string, extra: Row = {}): Row => ({
  goal_plan_id: goalPlanId,
  owner_id: "owner",
  goal: `goal ${goalPlanId}`,
  why: "why",
  done_when: "it's done",
  next_step: "next",
  billy_can: "can",
  notes_trust_level: "owner",
  routine_ids: "[]",
  profile_entry_ids: "[]",
  source_event_id: "message",
  state: "active",
  version: 3,
  created_at: changedAt,
  changed_at: changedAt,
  web_search: "open",
  help_rules: "[]",
  ...extra,
});

const lesson = `[{"kind":"research","rule":"stopped","at":"${changedAt}"}]`;

const plans = [
  planOf("plain"),
  planOf("no-use", {
    research_note: "nothing_useful",
    research_noted_at: notedAt,
  }),
  planOf("retry", { research_note: "retry", research_noted_at: notedAt }),
  planOf("failed", { research_note: "failed", research_noted_at: notedAt }),
  planOf("ended", {
    state: "ended",
    end_reason: "stopped",
    help_rules: lesson,
  }),
];

const oldStartContextOf = (goalWork: Record<string, unknown>) =>
  JSON.stringify({
    goal: "goal plain",
    forwards: [],
    fileIds: [],
    goalWork: {
      request: '{"now":"Monday","goal":{}}',
      privateWords: ["Anna"],
      hiddenHelp: ["a hidden text"],
      timeZone: "Europe/Warsaw",
      ...goalWork,
    },
  });

const oldJobOf = (jobId: string, extra: Row): Row => ({
  job_id: jobId,
  owner_id: "owner",
  origin: "goal_plan",
  status: "running",
  workflow_instance_id: jobId,
  start_event_id: `look-${jobId}`,
  goal_plan_id: "plain",
  start_context: oldStartContextOf({ kind: "draft" }),
  trust_level: "untrusted",
  source_connections: '["web-search"]',
  got_untrusted_file_text: 0,
  notepad: '[{"role":"assistant","content":"old messages"}]',
  steps_done: 2,
  started_at: notedAt,
  ...extra,
});

const jobs = [
  oldJobOf("running-draft", {}),
  oldJobOf("running-of-first-version", {
    goal_plan_id: "retry",
    start_context: oldStartContextOf({}),
  }),
  oldJobOf("done", {
    status: "done",
    start_context: null,
    notepad: null,
    ended_at: notedAt,
  }),
  oldJobOf("chat", {
    origin: "owner_message",
    goal_plan_id: null,
    start_context: '{"goal":"Look for a flat","forwards":[],"fileIds":[]}',
    notepad: "half",
  }),
];

const help: Row = {
  help_id: "help",
  goal_plan_id: "plain",
  look_event_id: "look-done",
  kind: "result",
  self_started_kind: "research",
  text: "a first run",
  result: "the whole answer",
  trust_level: "untrusted",
  source_ids: '["plain"]',
  urgent: 0,
  created_at: notedAt,
  label: "useful",
  labelled_at: notedAt,
};

const watch: Row = {
  trigger_id: "watch",
  owner_id: "owner",
  state: "proposed",
  version: 1,
  trust_level: "untrusted",
  source_event_id: "message",
  created_at: notedAt,
  watched_tracker_ids: "[]",
  watches_notes: 0,
  watches_file_extracts: 0,
  goal_plan_id: "plain",
};

const usageOf = (task: string, eventId: string): Row => ({
  owner_id: "owner",
  recorded_at: notedAt,
  task,
  event_id: eventId,
  cost_usd: 0.05,
});

const rowsOfLiveVersion = [
  ...plans.map((row) => insertOf("goal_plans", row)),
  ...jobs.map((row) => insertOf("background_jobs", row)),
  insertOf("goal_helps", help),
  insertOf("triggers", watch),
  insertOf("model_usage", usageOf("goal_job", "done:1")),
  insertOf("model_usage", usageOf("quiet_look", "look-done")),
];

const seedsLiveVersion = (ownerId: string) =>
  AgentStorage.pipe(
    Effect.flatMap(({ database }) =>
      Effect.forEach(
        [...rowsOfLiveVersion, `UPDATE goal_plans SET owner_id = '${ownerId}'`],
        (statement) => database.run(sql.raw(statement))
      )
    )
  );

const nextOfGoal = (goalPlanId: string) =>
  Effect.gen(function* nextOfGoalEffect() {
    const runs = runsSinceChange(
      { goalPlanId, changedAt },
      yield* (yield* WorkLog).newestEndsOf(goalPlanId, runsInALook)
    );
    return {
      ends: runs.map(({ outcome }) => outcome),
      triesAgain: failedRunToTryAgain(runs) !== undefined,
    };
  });

useFakeClock();

beforeEach(() => {
  startMorning();
  resetLookModel();
  resetJobModel();
});

const workOf = (kind: string) => ({
  kind,
  doneWhen: "it's done",
  privateWords: ["Anna"],
});

describe("the migration of Goal Jobs", { timeout: 60_000 }, () => {
  it("keeps the goals, plans, helps, lessons, suggested watches, and money of the live version", async () => {
    const ownerId = await addOwner(1_117_201);
    const agent = await personalAgentFor(
      env.PERSONAL_AGENT,
      OwnerIdSchema.make(ownerId)
    );

    await runInDurableObject(agent, async (instance, state) => {
      const read = (query: string) => state.storage.sql.exec(query).toArray();
      await inStorage(state.storage, seedsLiveVersion(ownerId), {
        migrations: migrationsOfLiveVersion,
      });
      const helpsBefore = read("SELECT * FROM goal_helps");
      const watchesBefore = read(
        "SELECT trigger_id, state, goal_plan_id FROM triggers"
      );

      await inStorage(state.storage, AgentStorage);

      expect(read("SELECT * FROM goal_helps")).toEqual(helpsBefore);
      expect(
        read("SELECT trigger_id, state, goal_plan_id FROM triggers")
      ).toEqual(watchesBefore);
      expect(
        read(
          "SELECT goal_plan_id, state, version, web_search, help_rules FROM goal_plans ORDER BY rowid"
        )
      ).toEqual(
        plans.map(
          ({
            goal_plan_id,
            state: planState,
            version,
            web_search,
            help_rules,
          }) => ({
            goal_plan_id,
            state: planState,
            version,
            web_search,
            help_rules,
          })
        )
      );
      expect(
        read("SELECT task, event_id, cost_usd FROM model_usage ORDER BY rowid")
      ).toEqual([
        { task: "background_job", event_id: "done:1", cost_usd: 0.05 },
        { task: "quiet_look", event_id: "look-done", cost_usd: 0.05 },
      ]);

      const { listed, next } = await instance.runtime.runPromise(
        Effect.gen(function* readsNewCode() {
          return {
            listed: yield* (yield* GoalPlans).list,
            next: yield* Effect.forEach(
              ["plain", "no-use", "retry", "failed"],
              nextOfGoal
            ),
          };
        })
      );
      expect(listed.map(({ goalPlanId }) => goalPlanId)).toEqual(
        expect.arrayContaining(["plain", "no-use", "retry", "failed"])
      );
      expect(next).toEqual([
        { ends: [], triesAgain: false },
        { ends: ["nothing_to_say"], triesAgain: false },
        { ends: ["failed"], triesAgain: true },
        { ends: ["failed", "failed"], triesAgain: false },
      ]);
    });
  });

  it("gives a running Goal Job the start context of a normal job, and leaves the job of a chat as it was", async () => {
    const ownerId = await addOwner(1_117_202);
    const agent = await personalAgentFor(
      env.PERSONAL_AGENT,
      OwnerIdSchema.make(ownerId)
    );

    await runInDurableObject(agent, async (_instance, state) => {
      await inStorage(state.storage, seedsLiveVersion(ownerId), {
        migrations: migrationsOfLiveVersion,
      });
      await inStorage(state.storage, AgentStorage);

      const rows = state.storage.sql
        .exec<{
          job_id: string;
          subject_id: string | null;
          status: string;
          steps_done: number;
          notepad: string | null;
          start_context: string | null;
        }>(
          "SELECT job_id, subject_id, status, steps_done, notepad, start_context FROM background_jobs ORDER BY rowid"
        )
        .toArray()
        .map(({ start_context, ...row }) => ({
          ...row,
          context:
            start_context === null ? null : decodeStartContext(start_context),
        }));
      const running = { status: "running", steps_done: 2, notepad: null };
      expect(rows).toEqual([
        {
          ...running,
          job_id: "running-draft",
          subject_id: "plain",
          context: {
            goal: "goal plain",
            forwards: [],
            fileIds: [],
            goalWork: workOf("draft"),
          },
        },
        {
          ...running,
          job_id: "running-of-first-version",
          subject_id: "retry",
          context: {
            goal: "goal plain",
            forwards: [],
            fileIds: [],
            goalWork: workOf("research"),
          },
        },
        {
          job_id: "done",
          subject_id: "plain",
          status: "done",
          steps_done: 2,
          notepad: null,
          context: null,
        },
        {
          ...running,
          job_id: "chat",
          subject_id: null,
          notepad: "half",
          context: { goal: "Look for a flat", forwards: [], fileIds: [] },
        },
      ]);
    });
  });

  it("lets a running Goal Job of the live version go on to its one answer", async () => {
    const ownerId = await ownerWithGoal(1_117_203);
    await using workflows = await introspectWorkflow(env.BACKGROUND_JOBS);
    await workflows.modifyAll(async (modifier) => {
      await modifier.disableRetryDelays();
    });
    const release = holdJobModel();
    await startsJob(ownerId, [drafts(), drafts()], { help: "draft" });
    const plan = await planRow(ownerId);
    const { job_id } = await jobRowAt(ownerId);
    const migrated = JSON.stringify({
      goal: "run a marathon",
      forwards: [],
      fileIds: [],
      goalWork: {
        kind: "draft",
        doneWhen: "You did it once.",
        privateWords: [],
      },
    });
    await execute(ownerId, [
      `UPDATE background_jobs SET start_context = '${migrated}', steps_done = 1, notepad = NULL WHERE job_id = '${job_id}' AND subject_id = '${plan?.goal_plan_id}'`,
    ]);
    const sent = fakeTelegram.sent.length;
    await runInDurableObject(await agentOf(ownerId), (_, state) =>
      state.abort("deploy")
    ).catch(() => "restarted");
    release();
    await jobsEnd(ownerId);

    expect(await statusesOf(ownerId)).toEqual(["done"]);
    expect(fakeTelegram.sent).toHaveLength(sent);
    await brief(ownerId);
    expect(lastSent().text).toContain(answerText);
  });
});
