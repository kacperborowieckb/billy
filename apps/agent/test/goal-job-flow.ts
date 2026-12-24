import { expect } from "vitest";

import { finishJobToolName } from "../src/background-job/job-turn-tools.ts";
import type { GoalJobKind } from "../src/goal-lesson/goal-lesson-values.ts";
import { readPageToolName } from "../src/page-read/page-read-names.ts";
import { searchWebToolName } from "../src/web-search/web-search-names.ts";
import { advanceUntil } from "./fake-clock.ts";
import { scriptJobModel } from "./fake-job-model.ts";
import type { ScriptedJobStep } from "./fake-job-model.ts";
import { scriptGoalChoice } from "./fake-look-model.ts";
import { rowsOf } from "./forget-test-agent.ts";
import { look, otherTopic } from "./goal-looks.ts";

export const foundUrl = "https://found.example/1";

export const answerText = "the first city run with free places is on 2 may";

export const searches = (query = "city run free places"): ScriptedJobStep => ({
  callTool: searchWebToolName,
  input: { query },
});

export const reads = (url = foundUrl): ScriptedJobStep => ({
  callTool: readPageToolName,
  input: { url },
});

export const finishes = (
  extra: Record<string, unknown> = {},
  text = answerText
): ScriptedJobStep => ({
  callTool: finishJobToolName,
  input: {
    outcome: "result",
    text,
    result: `All that i found: ${text}`,
    sources: [foundUrl],
    ...extra,
  },
});

export const drafts = (text = answerText) => finishes({ sources: [] }, text);

export const findsNothing: ScriptedJobStep = {
  callTool: finishJobToolName,
  input: { outcome: "nothing_useful" },
};

export const researches = (
  privateWords: readonly string[] = [],
  goal = "g1",
  help: GoalJobKind = "research"
) => ({
  answer: { jobs: [{ goal, help, privateWords }] },
});

interface JobRow extends Record<string, SqlStorageValue> {
  job_id: string;
  origin: string;
  status: string;
  steps_done: number;
  notepad: string | null;
  start_context: string | null;
}

export const jobsOf = (ownerId: string) =>
  rowsOf<JobRow>(ownerId, "SELECT * FROM background_jobs ORDER BY rowid");

export const statusesOf = async (ownerId: string) => {
  const jobs = await jobsOf(ownerId);
  return jobs.map(({ status }) => status);
};

export const jobsEnd = (ownerId: string) =>
  advanceUntil(async () =>
    expect(await statusesOf(ownerId)).not.toContain("running")
  );

export const startsJob = async (
  ownerId: string,
  jobSteps: readonly ScriptedJobStep[],
  {
    privateWords = [],
    firstOfGoal = true,
    slot = "first",
    help = "research",
  }: {
    privateWords?: readonly string[];
    firstOfGoal?: boolean;
    slot?: "first" | "second" | "third";
    help?: GoalJobKind;
  } = {}
) => {
  scriptGoalChoice([researches(privateWords, "g1", help)]);
  scriptJobModel(jobSteps);
  await look(ownerId, slot, firstOfGoal ? [otherTopic] : []);
};

export const runsJob = async (...start: Parameters<typeof startsJob>) => {
  await startsJob(...start);
  await jobsEnd(start[0]);
};
