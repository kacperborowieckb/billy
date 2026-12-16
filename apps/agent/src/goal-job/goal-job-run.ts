import type { ModelMessage } from "ai";

import type { JobTurnRun } from "../background-job/job-turn-target.ts";

export const noteMessageOf = (
  notes: readonly string[]
): readonly ModelMessage[] =>
  notes.length === 0 ? [] : [{ role: "user", content: notes.join("\n\n") }];

export const pendingCallsOf = (run: JobTurnRun) =>
  run._tag === "Replied" ? run.reply.endedWith : [];

export const stepsOf = (run: JobTurnRun) =>
  run._tag === "Replied" ? run.reply.steps : run.failure.steps;
