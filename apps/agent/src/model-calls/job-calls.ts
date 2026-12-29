import { Effect, Option } from "effect";

import { jobTurnSystemOf } from "../background-job/job-turn-context.ts";
import {
  browserMoveTools,
  formMoveTools,
} from "../browser-task/browser-moves.ts";
import {
  browserTaskSystemText,
  formTaskSystemText,
} from "../browser-task/browser-task-prompt.ts";
import type { GoalJobFinish } from "../goal-work/finish-goal-job-tool.ts";
import { partSystemOf } from "../job-part/part-context.ts";
import { factsOfPart } from "../run-tools/facts-of-run.ts";
import { runFacts } from "../run-tools/run-facts.ts";
import type { RunKind } from "../run-tools/run-facts.ts";
import type { ModelCallKind } from "./model-call-kind.ts";

const jobTurn = (
  name: string,
  startedBy: string,
  {
    kind,
    goalFinish,
  }: { kind: RunKind; goalFinish?: Omit<GoalJobFinish, "refusalOf"> }
): ModelCallKind => {
  const facts = runFacts[kind];
  return {
    name,
    startedBy,
    run: {
      kind,
      facts,
      ...(goalFinish === undefined
        ? {}
        : {
            goalFinish: {
              ...goalFinish,
              refusalOf: () => Effect.succeed(Option.none()),
            },
          }),
    },
    systemOf: (_state, tools) => jobTurnSystemOf(facts, tools),
  };
};

export const jobCalls = [
  jobTurn(
    "Job Turn",
    "A step of a Background Job that the Owner asked for in the chat.",
    { kind: "job" }
  ),
  jobTurn(
    "Job Turn of a Schedule or a Trigger",
    "A step of a Background Job that a Scheduled Task or a Trigger Turn started.",
    { kind: "ownJob" }
  ),
  jobTurn(
    "Job Turn of goal research",
    "A step of a Planned Job that looks something up for a goal.",
    {
      kind: "goalResearch",
      goalFinish: { kind: "research", offersWatch: false },
    }
  ),
  jobTurn(
    "Job Turn of goal research that can suggest a watch",
    "A step of a Planned Job that looks something up, when code lets it suggest a watch.",
    {
      kind: "goalResearch",
      goalFinish: { kind: "research", offersWatch: true },
    }
  ),
  jobTurn(
    "Job Turn of a goal draft",
    "A step of a Planned Job that writes a draft for a goal.",
    { kind: "goalDraft", goalFinish: { kind: "draft", offersWatch: false } }
  ),
  jobTurn(
    "Job Turn of a form for a goal",
    "A step of a Planned Job whose form the Owner saw or wrote about.",
    {
      kind: "goalFormErrand",
      goalFinish: { kind: "research", offersWatch: false },
    }
  ),
  {
    name: "Part",
    startedBy: "A Job Turn started a search on the web with one short text.",
    run: { kind: "part", facts: factsOfPart("owner_message") },
    systemOf: (_state, tools) => partSystemOf(tools),
  },
  {
    name: "Part of a job for a goal",
    startedBy: "A Job Turn of a Planned Job started a search on the web.",
    run: { kind: "part", facts: factsOfPart("goal_plan") },
    systemOf: (_state, tools) => partSystemOf(tools),
  },
  {
    name: "Browser Task",
    startedBy:
      "A Job Turn or a Part called run_browser_task, and this call picks the next move on the page.",
    toolsOf: () => browserMoveTools,
    systemOf: () => browserTaskSystemText,
  },
  {
    name: "Browser Task that prepares a form",
    startedBy:
      "A Job Turn called run_browser_task for a form, and this call picks the next move on the page.",
    toolsOf: () => formMoveTools,
    systemOf: () => formTaskSystemText,
  },
] as const satisfies readonly ModelCallKind[];
