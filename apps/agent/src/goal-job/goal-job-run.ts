import type { ModelMessage } from "ai";

import type { JobTurnRun } from "../background-job/job-turn-target.ts";
import { finishGoalJobToolName } from "./goal-job-values.ts";

export const noteMessageOf = (
  notes: readonly string[]
): readonly ModelMessage[] =>
  notes.length === 0 ? [] : [{ role: "user", content: notes.join("\n\n") }];

export const usedTheWeb = (messages: readonly ModelMessage[]) =>
  messages.some(
    (message) =>
      message.role === "tool" &&
      message.content.some(
        (part) =>
          part.type === "tool-result" &&
          part.toolName !== finishGoalJobToolName &&
          part.output.type !== "error-text"
      )
  );

export const pendingCallsOf = (run: JobTurnRun) =>
  run._tag === "Replied" ? run.reply.endedWith : [];

export const stepsOf = (run: JobTurnRun) =>
  run._tag === "Replied" ? run.reply.steps : run.failure.steps;
